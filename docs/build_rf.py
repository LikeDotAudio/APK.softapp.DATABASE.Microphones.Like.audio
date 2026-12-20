#!/usr/bin/env python3
"""Normalise the RF (Radio Frequency) wireless dataset into records the browser can file.

The source is nested Manufacturer -> Model -> Range, with every value a string.
This flattens it to one record per model, keeping the ranges as an ordered list:
a tuning range is a variant of a system, not a product of its own, so "Shure AD"
is one entry carrying eight ranges rather than eight entries called AD.

RF records keep their own shape (Research/rf_component.schema.json) — they share
no fields with a microphone beyond manufacturer and model. What lets them
intermix in the browser is the compact index row, not a shared record schema.

Imported by build_data.py; run that, not this.
"""

import json
import os
import re
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SOURCE = os.path.join(ROOT, "Research", "Wireless Microphone_RF_Components.json")

# Manufacturer keys in the RF source that are the same company as a microphone
# brand already in the index. Anything not listed here becomes a new brand, so
# a vendor who only makes wireless still gets a place in the tree.
BRAND_ALIASES = {
    "Audio Technica": "Audio-Technica",
    "EV": "Electro-Voice",
}


def slug_part(value):
    """URL (Uniform Resource Locator) and filesystem safe fragment, collapsing runs of separators."""
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", str(value)).strip("-")
    return slug or "x"


def to_float(value):
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return None


def to_integer(value):
    number = to_float(value)
    return int(number) if number is not None and number == int(number) else None


def setting(raw):
    """A coordination field: either a spacing in megahertz or one of the source tokens."""
    text = "" if raw is None else str(raw).strip()
    low = text.lower()
    if low == "default":
        return {"mode": "default", "mhz": None, "raw": text}
    if low == "disabled":
        return {"mode": "disabled", "mhz": None, "raw": text}
    megahertz = to_float(text)
    if megahertz is None:
        return {"mode": "default", "mhz": None, "raw": text}
    return {"mode": "value", "mhz": megahertz, "raw": text}


def rounded_megahertz(value):
    """Trim float noise so 541.5 doesn't print as 541.5000000001."""
    return None if value is None else round(value, 4)


def build_ranges(model_ranges, warn, where):
    rows = []
    for key, range_entry in model_ranges.items():
        if not isinstance(range_entry, dict):
            warn("%s range %r is not an object" % (where, key))
            continue
        start = to_float(range_entry.get("start_freq"))
        end = to_float(range_entry.get("end_freq"))
        if start is None or end is None:
            warn("%s range %r has no usable start/end frequency" % (where, key))
        if start is not None and end is not None and end < start:
            warn("%s range %r ends below where it starts (%s–%s)" % (where, key, start, end))
            start, end = end, start
        band = (range_entry.get("vhf_uhf") or "").strip().upper() or None
        if band not in ("UHF", "VHF", None):
            warn("%s range %r has an unknown band %r" % (where, key, band))
            band = None

        # The source carries a nameless 0 hertz row as its "nothing selected"
        # placeholder. Filing that as a product would put a radio that tunes
        # nowhere in the catalogue and drag the spectrum axis down to zero.
        if not str(key).strip() and not start and not end:
            warn("%s has an empty placeholder range; dropped" % where)
            continue
        rows.append({
            "key": str(key),
            "name": str(range_entry.get("range") or key),
            "start_mhz": rounded_megahertz(start),
            "end_mhz": rounded_megahertz(end),
            "width_mhz": rounded_megahertz(end - start) if start is not None and end is not None else None,
            "presets": to_integer(range_entry.get("num_presets")),
            "prebuilt": str(range_entry.get("prebuilt")).strip().lower() == "true",
            "band": band,
            "bandwidth": setting(range_entry.get("bandwidth")),
            "imd_3": setting(range_entry.get("imd_3")),
            "imd_3_tx_3rd": setting(range_entry.get("imd_3_tx_3rd")),
            "imd_5": setting(range_entry.get("imd_5")),
        })
    rows.sort(key=lambda row: (row["start_mhz"] is None, row["start_mhz"] or 0, row["key"]))
    return rows


def describe(bands, ranges, start, end):
    band = "/".join(bands) if bands else "Wireless"
    bits = ["%s wireless system" % band,
            "%d tuning range%s" % (len(ranges), "" if len(ranges) == 1 else "s")]
    if start is not None and end is not None:
        bits.append("%g–%g MHz" % (start, end))
    return " · ".join(bits)


def load(warn):
    """Every RF model as a normalised record, or [] when the source is absent."""
    if not os.path.exists(SOURCE):
        return []

    with open(SOURCE, encoding="utf-8") as file_handle:
        raw = json.load(file_handle)

    records = []
    for manufacturer_key, models in raw.items():
        if not isinstance(models, dict):
            warn("manufacturer %r is not an object" % manufacturer_key)
            continue
        brand_slug = BRAND_ALIASES.get(manufacturer_key, slug_part(manufacturer_key))
        used = set()

        for model_key, model_ranges in models.items():
            where = "%s / %s" % (manufacturer_key, model_key)
            if not isinstance(model_ranges, dict) or not model_ranges:
                warn("%s has no ranges" % where)
                continue

            ranges = build_ranges(model_ranges, warn, where)
            if not ranges:
                warn("%s has no usable ranges; dropped" % where)
                continue

            # 'rf-' keeps these clear of any microphone model slug in the same
            # brand; the counter only fires if two model names slug alike.
            base = "rf-" + slug_part(model_key)
            model_slug = base
            suffix_number = 2
            while model_slug in used:
                model_slug = "%s-%d" % (base, suffix_number)
                suffix_number += 1
            used.add(model_slug)

            starts = [range_row["start_mhz"] for range_row in ranges if range_row["start_mhz"] is not None]
            ends = [range_row["end_mhz"] for range_row in ranges if range_row["end_mhz"] is not None]
            widths = [range_row["width_mhz"] for range_row in ranges if range_row["width_mhz"] is not None]
            presets = [range_row["presets"] for range_row in ranges if range_row["presets"] is not None]
            bands = []
            for range_row in ranges:
                if range_row["band"] and range_row["band"] not in bands:
                    bands.append(range_row["band"])

            start = min(starts) if starts else None
            end = max(ends) if ends else None

            records.append({
                "source": {
                    "dataset": os.path.basename(SOURCE),
                    "manufacturer_key": manufacturer_key,
                    "model_key": str(model_key),
                    "brand_slug": brand_slug,
                    "model_slug": model_slug,
                },
                "identity": {
                    "manufacturer": manufacturer_key,
                    "model": str(model_key),
                    "full_name": "%s %s" % (manufacturer_key, model_key),
                },
                "classification": {
                    "kind": "rf",
                    "component_type": "wireless-system",
                    "bands": bands,
                    "subtitle": describe(bands, ranges, start, end),
                },
                "rf": {
                    "range_count": len(ranges),
                    "coverage": {
                        "start_mhz": start,
                        "end_mhz": end,
                        "span_mhz": rounded_megahertz(end - start) if start is not None and end is not None else None,
                        "tunable_mhz": rounded_megahertz(sum(widths)) if widths else None,
                    },
                    "presets": {
                        "min": min(presets) if presets else None,
                        "max": max(presets) if presets else None,
                    },
                    "ranges": ranges,
                },
            })

    records.sort(key=lambda record: (record["source"]["brand_slug"].lower(), record["identity"]["model"].lower()))
    return records


def model_row(record):
    """The compact index row, shaped so RF systems sit in the same lists as microphones.

    `kind` is what the Wireless tab and the badges key off; `type` is set to
    "wireless" so the main tab's transducer facet has somewhere to put them.
    """
    coverage = record["rf"]["coverage"]
    return {
        "slug": record["source"]["model_slug"],
        "kind": "rf",
        "model": record["identity"]["model"],
        "subtitle": record["classification"]["subtitle"],
        "type": "wireless",
        "form": None,
        "tube": False,
        "multi": False,
        "stereo": False,
        "set": False,
        "avail": None,
        "msrp": None,
        "year": None,
        "patterns": [],
        "thumb": None,
        "bands": record["classification"]["bands"],
        "ranges": record["rf"]["range_count"],
        "mhzLow": coverage["start_mhz"],
        "mhzHigh": coverage["end_mhz"],
        "presetMax": record["rf"]["presets"]["max"],
    }


def by_brand(records):
    """Records grouped by the brand slug they file under."""
    groups = defaultdict(list)
    for record in records:
        groups[record["source"]["brand_slug"]].append(record)
    return groups
