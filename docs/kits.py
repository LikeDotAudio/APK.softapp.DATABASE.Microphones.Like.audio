#!/usr/bin/env python3
"""Kits: records that are a box of microphones rather than a microphone.

105 of the 1,761 source records are sets — a drum pack, a matched stereo pair, a
"5-Mic Set". The scrape gives them a price, a photo and a list of what is in the
box, but no capsule, no pattern and no connector, because a kit has none of its
own. Every one of them therefore arrived classified "unknown", which is both the
whole of that bucket and a lie: an AKG C 414 XL II/ST is two C 414 XL IIs, and
the corpus already holds the C 414 XL II.

This pass resolves `set.included_microphones[].url` back to the records it names
and lets the kit inherit from them, under one rule:

    a kit inherits a fact only when every microphone in it agrees on that fact.

So a kit of two of the same microphone inherits essentially the whole specification, while
a mixed drum kit inherits only what its microphones have in common — an XLR output,
say — and stays silent about diaphragm size. Traits and vocabulary (patterns,
tags, tube, multipattern) are unioned instead of intersected, because those ask
"is any of this in the box?", which is how the filters read them.

The transducer type is the one field that always resolves: unanimous among the
members, or "mixed" when they disagree. Nothing is guessed and nothing is
averaged; `kit.inherited` lists exactly which fields were filled in, and
`kit.members` carries the records they came from so the page can show its work.
"""

import json
import re
from collections import Counter

# recordinghacks permalinks: /microphones/<brand-slug>/<model-slug>
MICROPHONE_PERMALINK = re.compile(r"/microphones/([^/]+)/([^/?#]+)")

# Facts that answer "is any of this in the box?" — unioned across the members
# rather than required unanimous, because that is the question the chips, the
# pattern buttons and the tag view are asking of a kit.
UNION_TRAITS = ["is_tube", "is_multipattern"]

# specifications.raw_tables is the scraped HTML (HyperText Markup Language) of one product page; a kit's own
# is empty and the members' are theirs, so it is never inherited.
NEVER_INHERIT = {"raw_tables"}


def _reference_of(url):
    match = MICROPHONE_PERMALINK.search(url or "")
    return (match.group(1), match.group(2)) if match else None


def _meaningful(value):
    """Whether a value says anything — "n/a" and all-null blocks do not."""
    if value is None or value is False:
        return False
    if isinstance(value, str):
        return value.strip().lower() not in ("", "n/a")
    if isinstance(value, dict):
        return any(_meaningful(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(_meaningful(item) for item in value)
    return True


def _canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def _unanimous(values):
    """The one value every member gave, or None if they disagree or gave none."""
    if not values:
        return None
    first = _canonical(values[0])
    if any(_canonical(value) != first for value in values[1:]):
        return None
    return values[0] if _meaningful(values[0]) else None


def _union(lists):
    """Every distinct entry across the members, in the order first seen."""
    distinct, seen = [], set()
    for member_list in lists:
        for item in member_list or []:
            key = _canonical(item)
            if key not in seen:
                seen.add(key)
                distinct.append(item)
    return distinct


def _quantity(entry):
    quantity = entry.get("quantity_in_set")
    return quantity if isinstance(quantity, int) and quantity > 0 else 1


def _member_row(entry, part, quantity):
    """What the page needs to show one line of the kit's contents."""
    if not isinstance(part, dict):
        part = {}
    photo = (part.get("media") or {}).get("primary_photo") or {}
    identity = part.get("identity") or {}
    classification = part.get("classification") or {}
    pricing = part.get("pricing") or {}
    return {
        "brand": part["source"]["brand_slug"],
        "slug": part["source"]["model_slug"],
        "name": identity.get("full_name") or entry.get("name"),
        "model": identity.get("model"),
        "subtitle": classification.get("subtitle") or entry.get("subtitle"),
        "quantity": quantity,
        "type": classification.get("transducer_type") or "unknown",
        "form": classification.get("form_factor"),
        "patterns": list(classification.get("pattern_icons") or []),
        "msrp": part["pricing"].get("msrp_amount"),
        "thumb": (photo.get("thumb_url")
                  or ((entry.get("image") or {}).get("thumb_url"))),
        "url": part["source"].get("permalink") or entry.get("url"),
        "mounts": {
            "hard": entry.get("includes_hard_mounts"),
            "shock": entry.get("includes_shockmounts"),
            "windscreen": entry.get("includes_foam_windscreens"),
        },
    }


def _inherit(record, members):
    """Fill a kit record in from the microphones it contains."""
    classification = record["classification"]
    parts = [part for _, part in members]
    inherited = []

    # ---- transducer type: unanimous, or "mixed" ----------------------------
    weight = Counter()
    for entry, part in members:
        weight[part["classification"].get("transducer_type") or "unknown"] += _quantity(entry)
    types = [transducer_type for transducer_type, _ in sorted(weight.items(), key=lambda weight_item: (-weight_item[1], weight_item[0]))]
    classification["transducer_type"] = types[0] if len(types) == 1 else "mixed"
    classification["transducer_types"] = types
    inherited.append("classification.transducer_type")

    # ---- vocabulary and traits: union --------------------------------------
    icons = _union([part["classification"].get("pattern_icons") for part in parts])
    if icons:
        classification["pattern_icons"] = icons
        inherited.append("classification.pattern_icons")
    tags = _union([part["classification"].get("tags") for part in parts])
    if tags:
        classification["tags"] = tags
        inherited.append("classification.tags")
    for flag in UNION_TRAITS:
        if any(part["classification"].get(flag) for part in parts):
            classification[flag] = True
            inherited.append("classification." + flag)

    # ---- form factor: only if they agree -----------------------------------
    form = _unanimous([part["classification"].get("form_factor") for part in parts])
    if form:
        classification["form_factor"] = form
        inherited.append("classification.form_factor")

    # ---- specifications: only the blocks every member agrees on ------------
    specifications = record.setdefault("specifications", {})
    keys = []
    for part in parts:
        for block_key in part.get("specifications") or {}:
            if block_key not in NEVER_INHERIT and block_key not in keys:
                keys.append(block_key)
    for block_key in keys:
        agreed = _unanimous([(part.get("specifications") or {}).get(block_key) for part in parts])
        if agreed is not None:
            specifications[block_key] = agreed
            inherited.append("specifications." + block_key)

    # ---- the kit block: what it is made of, and what that cost --------------
    rows = [_member_row(entry, part, _quantity(entry)) for entry, part in members]
    prices = [row["msrp"] for row in rows]
    record["kit"] = {
        "mic_count": sum(row["quantity"] for row in rows),
        "model_count": len(rows),
        "types": types,
        "members": rows,
        # What the same microphones cost bought separately — only when every one
        # of them has a price, otherwise the comparison would be a partial sum.
        "parts_msrp": (round(sum(row["msrp"] * row["quantity"] for row in rows), 2)
                       if all(price is not None for price in prices) and prices else None),
        "inherited": inherited,
    }
    classification["is_kit"] = True
    return record["kit"]


def apply(microphones, warn):
    """Resolve every set record against the corpus and let it inherit. In place."""
    by_reference = {(microphone["source"]["brand_slug"], microphone["source"]["model_slug"]): microphone for microphone in microphones}
    kits = 0
    unresolved = 0
    mixed = 0

    for record in microphones:
        if record["classification"].get("product_type") != "set":
            continue
        entries = (record.get("set") or {}).get("included_microphones") or []
        members = []
        for entry in entries:
            reference = _reference_of(entry.get("url"))
            part = by_reference.get(reference) if reference else None
            if part is None:
                unresolved += 1
                warn("kit %r lists %r, which is not a record in the corpus"
                     % (record["identity"].get("full_name"), entry.get("url")))
                continue
            if part is record:                       # a set citing itself has no parts
                continue
            members.append((entry, part))
        if not members:
            warn("kit %r lists no microphones this corpus holds — nothing to inherit"
                 % record["identity"].get("full_name"))
            continue
        kits += 1
        if len(_inherit(record, members)["types"]) > 1:
            mixed += 1

    return {"kits": kits, "mixed": mixed, "unresolved": unresolved}
