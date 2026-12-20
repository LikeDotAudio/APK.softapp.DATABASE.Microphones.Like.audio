#!/usr/bin/env python3
"""Split Research/microphones.json into a light index + per-brand detail files.

Outputs (relative to this script):
    data/config.json         the vocabularies of the UI (User Interface): facets, columns, counted against the corpus
    data/index.json          brands + a compact row for every model (fast boot, global search)
    data/brands/<slug>.json  full records for one brand, loaded on demand
    data/tags.json           every site tag with the microphones carrying it, loaded on demand

The page ships no vocabulary of its own — every chip, option and column comes
from config.json, which is built from docs/vocabulary.py.

Run:  python3 docs/build_data.py
"""

import datetime
import hashlib
import json
import os
import re
import sys
from collections import Counter, defaultdict

import build_rf as rf
import build_x230 as x230
import kits
import vocabulary
import x230_read

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SOURCE = os.path.join(ROOT, "Research", "microphones.json")
OUT = os.path.join(HERE, "data")


def safe_slug(value):
    """Filesystem/URL-safe filename for a brand slug."""
    return re.sub(r"[^A-Za-z0-9._-]", "_", value)


def patterns_of(microphone):
    found = []
    classification = microphone.get("classification") or {}
    specifications = microphone.get("specifications") or {}
    for name in classification.get("pattern_icons") or []:
        if name not in found:
            found.append(name)
    for row in specifications.get("pickup_patterns") or specifications.get("patterns") or []:
        name = row.get("pattern_base") or row.get("pattern")
        if name and name != "None" and name not in found:
            found.append(name)
    return found


def types_of(microphone):
    """Every transducer type a record answers to.

    One for a microphone; for a kit, each type in the box plus "mixed" when
    there is more than one — a drum pack has to reach both the Condenser chip
    and the Dynamic one, because it genuinely contains both. The chip counts in
    config.json are totalled the same way (see build_config), so the number on a
    chip and the length of the list it produces agree.
    """
    kit = microphone.get("kit")
    base = microphone["classification"].get("transducer_type") or "unknown"
    if not kit or len(kit["types"]) < 2:
        return [base]
    return [base] + list(kit["types"])


def model_row(microphone):
    """The compact record the index carries for every microphone."""
    identity = microphone.get("identity") or {}
    classification = microphone.get("classification") or {}
    price = microphone.get("pricing") or {}
    media = microphone.get("media") or {}
    photo = media.get("primary_photo") or {}
    content = microphone.get("content") or {}
    source = microphone.get("source") or {}
    kit = microphone.get("kit")
    row = {
        "slug": source.get("model_slug", "unknown"),
        "model": identity.get("model"),
        "subtitle": classification.get("subtitle"),
        "type": classification.get("transducer_type"),
        "form": classification.get("form_factor"),
        "tube": bool(classification.get("is_tube")),
        "multi": bool(classification.get("is_multipattern")),
        "stereo": bool(classification.get("is_stereo")),
        "set": classification.get("product_type") == "set",
        "avail": price.get("availability"),
        "msrp": price.get("msrp_amount"),
        "year": content.get("release_year"),
        "patterns": patterns_of(microphone),
        "thumb": photo.get("thumb_url") if isinstance(photo, dict) else None,
    }
    if kit:
        # Enough for a card and the type filter; the contents themselves live in
        # the brand file, which is what a click opens anyway.
        row["kit"] = {"n": kit["mic_count"], "models": kit["model_count"],
                      "types": kit["types"]}
        if len(kit["types"]) > 1:
            row["types"] = types_of(microphone)
    return row


def build_configuration(microphones, rf_records, warn):
    """The UI vocabulary, counted against the corpus it will be filtering.

    Counting here is what keeps the page honest: a facet the data can't satisfy
    ships with count 0 and the browser drops it, and any pattern name in the
    corpus that no button claims is reported rather than silently unreachable.
    """
    # A kit counts against every type in the box, exactly as js/filters.js
    # matches it — a chip whose count disagreed with its own result list would
    # be worse than no count at all.
    types = Counter()
    for microphone in microphones:
        for transducer_type in types_of(microphone):
            types[transducer_type] += 1
    if rf_records:
        types["wireless"] = len(rf_records)
    forms = Counter(microphone["classification"].get("form_factor") for microphone in microphones if microphone["classification"].get("form_factor"))
    availability = Counter(microphone["pricing"].get("availability") for microphone in microphones)
    traits = Counter()
    for microphone in microphones:
        classification = microphone["classification"]
        if classification.get("is_tube"):
            traits["tube"] += 1
        if classification.get("is_multipattern"):
            traits["multi"] += 1
        if classification.get("is_stereo"):
            traits["stereo"] += 1

    pattern_names = Counter()
    for microphone in microphones:
        for name in patterns_of(microphone):
            pattern_names[name] += 1

    patterns = []
    claimed = set()
    for pattern_button in vocabulary.PATTERNS:
        entry = dict(pattern_button)
        claimed.update(pattern_button["match"])
        if pattern_button.get("kind") == "rf":
            # Not a pattern: this button asks what the record is, so it counts
            # against the RF (Radio Frequency) catalogue rather than against any pattern name.
            entry["count"] = len(rf_records)
        elif pattern_button.get("multi"):
            entry["count"] = sum(1 for microphone in microphones if microphone["classification"].get("is_multipattern"))
        elif pattern_button.get("tube"):
            entry["count"] = sum(1 for microphone in microphones if microphone["classification"].get("is_tube"))
        else:
            entry["count"] = sum(1 for microphone in microphones if any(pattern_name in pattern_button["match"] for pattern_name in patterns_of(microphone)))
        patterns.append(entry)

    for name, record_count in pattern_names.most_common():
        if name not in claimed:
            warn("pattern %r (%d mics) has no button in vocabulary.PATTERNS" % (name, record_count))

    prices = [microphone["pricing"].get("msrp_amount") for microphone in microphones]
    bands = []
    for band in vocabulary.PRICE_BANDS:
        entry = dict(band)
        if band.get("none"):
            entry["count"] = sum(1 for price in prices if price is None)
        elif "min" in band:
            upper_bound = band.get("max")
            entry["count"] = sum(1 for price in prices
                                 if price is not None and price >= band["min"] and (upper_bound is None or price < upper_bound))
        else:
            entry["count"] = len(microphones)
        bands.append(entry)

    # X230 score bands, counted across both record kinds — a wireless system is
    # read against the profile too, just against its radio half.
    scores = [(record.get("x230") or {}).get("p") for record in microphones + rf_records]
    x230_bands = []
    for band in vocabulary.X230_BANDS:
        entry = dict(band)
        if band.get("none"):
            entry["count"] = sum(1 for score in scores if score is None)
        elif "min" in band:
            upper_bound = band.get("max")
            entry["count"] = sum(1 for score in scores
                                 if score is not None and score >= band["min"] and (upper_bound is None or score < upper_bound))
        else:
            entry["count"] = len(scores)
        x230_bands.append(entry)

    type_entries = []
    total = len(microphones) + len(rf_records)
    for type_chip in vocabulary.TYPES:
        entry = dict(type_chip)
        entry["count"] = total if type_chip["key"] == "all" else types.get(type_chip["key"], 0)
        if not entry["count"]:
            warn("transducer type %r has no microphones" % type_chip["key"])
        type_entries.append(entry)

    for key in sorted(types):
        if key not in {type_chip["key"] for type_chip in vocabulary.TYPES}:
            warn("transducer type %r (%d mics) has no chip in vocabulary.TYPES" % (key, types[key]))

    form_entries = [
        {"key": form_key, "label": vocabulary.FORM_LABELS.get(form_key, form_key), "count": form_count}
        for form_key, form_count in sorted(forms.items(), key=lambda form_item: (-form_item[1], form_item[0]))
    ]
    for form_key in forms:
        if form_key not in vocabulary.FORM_LABELS:
            warn("form factor %r has no label in vocabulary.FORM_LABELS" % form_key)

    # A CSV (Comma-Separated Values) column pointing at a path no record has would export a silent blank.
    for column in vocabulary.CSV_COLUMNS:
        path = column.get("path")
        if path and not any(dig(microphone, path) not in (None, [], "") for microphone in microphones):
            warn("CSV column %r (%s) is empty for every microphone" % (column["label"], path))

    # ---- wireless facets, counted off the RF records ----
    band_counts = Counter()
    for record in rf_records:
        for band in record["classification"]["bands"]:
            band_counts[band] += 1
    rf_bands = [{"key": "all", "label": "Any band", "count": len(rf_records)}] + [
        {"key": band["key"], "label": band["label"], "count": band_counts.get(band["key"], 0)}
        for band in vocabulary.RF_BANDS
    ]
    for key in band_counts:
        if key not in {band["key"] for band in vocabulary.RF_BANDS}:
            warn("RF band %r has no entry in vocabulary.RF_BANDS" % key)

    rf_spectrum = []
    for segment in vocabulary.RF_SPECTRUM:
        entry = dict(segment)
        upper_bound = segment.get("max")
        entry["count"] = sum(
            1 for rf_record in rf_records
            if rf_record["rf"]["coverage"]["start_mhz"] is not None
            and rf_record["rf"]["coverage"]["end_mhz"] is not None
            # a system counts if any part of its coverage overlaps the segment
            and rf_record["rf"]["coverage"]["end_mhz"] >= segment["min"]
            and (upper_bound is None or rf_record["rf"]["coverage"]["start_mhz"] < upper_bound)
        )
        rf_spectrum.append(entry)

    return {
        "types": type_entries,
        "forms": form_entries,
        "kinds": [dict(kind, count=(len(microphones) if kind["key"] == "mic" else
                                 len(rf_records) if kind["key"] == "rf" else total))
                  for kind in vocabulary.KINDS],
        "rfBands": rf_bands,
        "rfSpectrum": rf_spectrum,
        "rfSorts": vocabulary.RF_SORTS,
        "rfRangeColumns": vocabulary.RF_RANGE_COLUMNS,
        "micChain": vocabulary.MICROPHONE_CHAIN,
        "rfChain": vocabulary.RF_CHAIN,
        "chainFeeds": vocabulary.CHAIN_FEEDS,
        "chainSplits": vocabulary.CHAIN_SPLITS,
        "chainFlows": vocabulary.CHAIN_FLOWS,
        "traits": [dict(trait, count=traits.get(trait["key"], 0)) for trait in vocabulary.TRAITS],
        "priceBands": bands,
        "availability": [dict(availability_chip, count=len(microphones) if availability_chip["key"] == "all" else availability.get(availability_chip["key"], 0))
                         for availability_chip in vocabulary.AVAILABILITY],
        "x230Bands": x230_bands,
        "sorts": vocabulary.SORTS,
        "tagSorts": vocabulary.TAG_SORTS,
        "patterns": patterns,
        "patternDisplay": vocabulary.PATTERN_DISPLAY,
        "typeSeries": vocabulary.TYPE_SERIES,
        "typeSeriesKeys": vocabulary.TYPE_SERIES_KEYS,
        "typeColors": vocabulary.TYPE_COLORS,
        "priceHistogram": vocabulary.PRICE_HISTOGRAM,
        "statAttributes": vocabulary.STATISTIC_ATTRIBUTES,
        "brandChartTops": vocabulary.BRAND_CHART_TOPS,
        "brandChartOrders": vocabulary.BRAND_CHART_ORDERS,
        "explorerColumns": vocabulary.EXPLORER_COLUMNS,
        "csvColumns": vocabulary.CSV_COLUMNS,
        "page": 120,
    }


def dig(value, path):
    """Follow a dotted path into a record, returning None if it runs out."""
    for part in path.split("."):
        if not isinstance(value, dict):
            return None
        value = value.get(part)
    return value


def main():
    if not os.path.exists(SOURCE):
        sys.exit("source not found: %s" % SOURCE)

    with open(SOURCE, encoding="utf-8") as file_handle:
        microphones = json.load(file_handle)

    warnings = []

    # RF systems come from their own source through build_rf.py. Copies of them that
    # sit in the microphone dataset (classification.kind "rf") were counted twice — once
    # here, once from build_rf — so every wireless brand's index count ran high and its
    # brand file (keyed by model slug) held fewer records than the index promised.
    # docs/check_data.py catches that; the copies are dropped here, never trusted.
    rf_copies = [microphone for microphone in microphones if (microphone.get("classification") or {}).get("kind") == "rf"]
    if rf_copies:
        microphones = [microphone for microphone in microphones if (microphone.get("classification") or {}).get("kind") != "rf"]
        warnings.append("%d RF records in Research/microphones.json ignored: RF is read from %s"
                        % (len(rf_copies), "Research/Wireless Microphone_RF_Components.json"))

    # One record per brand/model. A brand file is keyed by model slug, so a model listed
    # twice already showed only its LAST record on the detail panel while the index
    # carried two rows. The last one wins here too, so the index matches what is served;
    # the duplicate is reported (and by validate_research.py) for the dataset to settle.
    seen = {}
    for microphone in microphones:
        seen[(microphone["source"]["brand_slug"], microphone["source"]["model_slug"])] = microphone
    if len(seen) != len(microphones):
        duplicate_count = len(microphones) - len(seen)
        warnings.append("%d duplicate brand/model record(s) in Research/microphones.json; the last of each is used"
                        % duplicate_count)
        microphones = list(seen.values())

    # Before anything reads a record: a set has no specification of its own, so
    # it borrows one from the microphones it contains. Done here rather than in
    # the source dataset because it is derived — Research/microphones.json keeps
    # saying only what the product page said. Everything downstream (the X230
    # reading, the facet counts, the CSV) then sees a kit that knows what it is.
    kit_statistics = kits.apply(microphones, warnings.append)

    rf_records = rf.load(warnings.append)
    rf_by_brand = rf.by_brand(rf_records)

    # Read every record against AES-X230 before anything is written: the score
    # is a facet the model list filters and sorts on, so it has to exist on the
    # index row, and the detail panel then renders the same report rather than
    # deriving a second one in the browser. The compact report rides along on
    # the shipped copy of each record — it is a derived view of that record, not
    # part of the source dataset Research/microphone.schema.json describes.
    profile = x230.load(warnings.append)
    wordbook = x230_read.Wordbook()
    x230_statistics = None
    if profile:
        reader = x230_read.Reader(profile)
        summary = x230_read.Summary(profile)
        for record in microphones + rf_records:
            report = reader.read(record)
            summary.add(report)
            record["x230"] = x230_read.compact(report, wordbook)
        x230_statistics = summary.result()

    by_brand = defaultdict(list)
    for microphone in microphones:
        by_brand[microphone["source"]["brand_slug"]].append(microphone)

    os.makedirs(os.path.join(OUT, "brands"), exist_ok=True)

    # A vendor who only makes wireless still earns a place in the tree.
    all_slugs = set(by_brand) | set(rf_by_brand)

    brands = []
    for slug in all_slugs:
        group = by_brand.get(slug, [])
        rf_group = rf_by_brand.get(slug, [])
        group.sort(key=lambda microphone: (microphone["identity"].get("model") or "").lower())
        file_slug = safe_slug(slug)

        # One file per brand carries both kinds, keyed by model slug — RF slugs
        # are 'rf-' prefixed, so the two can never overwrite each other.
        detail = {microphone["source"]["model_slug"]: microphone for microphone in group}
        detail.update({rf_record["source"]["model_slug"]: rf_record for rf_record in rf_group})
        with open(os.path.join(OUT, "brands", file_slug + ".json"), "w", encoding="utf-8") as file_handle:
            json.dump(detail, file_handle, ensure_ascii=False, separators=(",", ":"))

        types = defaultdict(int)
        for microphone in group:
            types[microphone["classification"].get("transducer_type") or "unknown"] += 1
        if rf_group:
            types["wireless"] = len(rf_group)

        name = (group[0]["identity"].get("manufacturer") if group
                else rf_group[0]["identity"]["manufacturer"])
        rows = [model_row(microphone) for microphone in group] + [rf.model_row(rf_record) for rf_record in rf_group]
        for row, record in zip(rows, group + rf_group):
            row["x230"] = (record.get("x230") or {}).get("p")
        brands.append({
            "slug": slug,
            "file": file_slug,
            "name": name or slug,
            "url": group[0]["identity"].get("manufacturer_url") if group else None,
            "count": len(group) + len(rf_group),
            "mics": len(group),
            "rf": len(rf_group),
            "types": dict(types),
            "models": rows,
        })

    brands.sort(key=lambda brand: brand["name"].lower())

    index = {
        "source": "Research/microphones.json",
        "rf_source": os.path.basename(rf.SOURCE) if rf_records else None,
        "total_models": len(microphones) + len(rf_records),
        "total_microphones": len(microphones),
        "total_rf": len(rf_records),
        "total_brands": len(brands),
        "brands": brands,
    }
    index_path = os.path.join(OUT, "index.json")
    with open(index_path, "w", encoding="utf-8") as file_handle:
        json.dump(index, file_handle, ensure_ascii=False, separators=(",", ":"))

    # The tag vocabulary is only needed once the tag view opens, so it ships as
    # its own file keyed "<brand_slug>/<model_slug>" — the same id the browser
    # builds from an index row.
    members = defaultdict(list)
    for microphone in microphones:
        key = microphone["source"]["brand_slug"] + "/" + microphone["source"]["model_slug"]
        for tag in microphone["classification"].get("tags") or []:
            name = tag["name"] if isinstance(tag, dict) else tag
            if name:
                members[name].append(key)

    tags = [{"name": tag_name, "count": len(member_keys), "mics": member_keys} for tag_name, member_keys in members.items()]
    tags.sort(key=lambda tag: (-tag["count"], tag["name"].lower()))
    tags_path = os.path.join(OUT, "tags.json")
    with open(tags_path, "w", encoding="utf-8") as file_handle:
        json.dump({"total_tags": len(tags), "tags": tags}, file_handle,
                  ensure_ascii=False, separators=(",", ":"))

    # The Wireless tab lists every RF system at once, so it gets one file rather
    # than reaching into 16 brand files. Small enough to fetch on demand.
    # The X230 reading is dropped here: the tab lists coverage bars, and a system
    # opened from it loads the brand file, which carries the report. Leaving it in
    # would near-double a file every visit to the tab fetches.
    rf_path = os.path.join(OUT, "rf.json")
    with open(rf_path, "w", encoding="utf-8") as file_handle:
        json.dump({
            "source": os.path.basename(rf.SOURCE),
            "total_systems": len(rf_records),
            "total_ranges": sum(rf_record["rf"]["range_count"] for rf_record in rf_records),
            "systems": [{field: field_value for field, field_value in rf_record.items() if field != "x230"} for rf_record in rf_records],
        }, file_handle, ensure_ascii=False, separators=(",", ":"))

    # The AES-X230 profile: shipped whole, because both the X230 tab and the
    # per-device conformance panel read it rather than carrying their own copy.
    # It goes out last, carrying the wordbook the reports above index into.
    if profile:
        x230.write(OUT, profile, wordbook)
        x230.write_report(OUT, x230_statistics, warnings.append)

    configuration = build_configuration(microphones, rf_records, warnings.append)
    # Which corpus this deploy carries: the day it was built, the source file's hash and
    # the counts, so a page on the site can be traced to the dataset that made it.
    with open(SOURCE, "rb") as file_handle:
        source_sha = hashlib.sha256(file_handle.read()).hexdigest()[:12]
    configuration["corpus"] = {
        "built": datetime.date.today().isoformat(),
        "source_sha256": source_sha,
        "microphones": len(microphones),
        "rf": len(rf_records),
        "brands": len(brands),
    }
    configuration_path = os.path.join(OUT, "config.json")
    with open(configuration_path, "w", encoding="utf-8") as file_handle:
        json.dump(configuration, file_handle, ensure_ascii=False, separators=(",", ":"))

    print("%d brands / %d microphones + %d RF systems" % (len(brands), len(microphones), len(rf_records)))
    print("kits        %d resolved (%d mixed-type), %d members unresolved"
          % (kit_statistics["kits"], kit_statistics["mixed"], kit_statistics["unresolved"]))
    print("config.json %.0f KB" % (os.path.getsize(configuration_path) / 1024))
    print("index.json  %.0f KB" % (os.path.getsize(index_path) / 1024))
    print("tags.json   %.0f KB / %d tags" % (os.path.getsize(tags_path) / 1024, len(tags)))
    print("rf.json     %.0f KB / %d ranges" %
          (os.path.getsize(rf_path) / 1024, sum(rf_record["rf"]["range_count"] for rf_record in rf_records)))
    if profile:
        print("x230.json   %.0f KB / %d parameters" %
              (os.path.getsize(os.path.join(OUT, "x230.json")) / 1024, len(profile["parameters"])))
        answered = sum(1 for parameter in x230_statistics["parameters"] if parameter["mapped"])
        print("x230_report %.0f KB / %d of %d parameters ever answered, median score %s%%" %
              (os.path.getsize(os.path.join(OUT, "x230_report.json")) / 1024,
               answered, len(x230_statistics["parameters"]), x230_statistics["score"]["median"]))
    print("brands/     %d files" % len(brands))
    for warning in warnings:
        print("  warning: %s" % warning)


if __name__ == "__main__":
    main()
