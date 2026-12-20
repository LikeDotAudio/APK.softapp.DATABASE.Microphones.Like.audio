#!/usr/bin/env python3
"""Ship the AES (Audio Engineering Society) X230 profile to the browser, after checking it holds together.

The profile itself is Research/aes_x230_profile.json — a transcription of the
X230 object-list workbook, described by Research/aes_x230_profile.schema.json.
Nothing is computed here: this copies it into docs/data/x230.json so the page
can fetch it, and validates it on the way through.

Validation is in two parts. If the `jsonschema` package is installed the file is
checked against its schema; CI (continuous integration) has no such dependency, so the structural checks
below run either way. They catch the things a schema cannot: a parameter naming
a block that does not exist, a crosswalk pointing at a switch position the
profile never defines, two rows claiming the same workbook row.

Imported by build_data.py; run that, not this.
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SOURCE = os.path.join(ROOT, "Research", "aes_x230_profile.json")
SCHEMA = os.path.join(ROOT, "Research", "aes_x230_profile.schema.json")

# Shown in full on the X230 tab. Shipped as parsed objects rather than as
# escaped strings: the browser pretty-prints them, and a page that renders the
# schema it actually validates against cannot show a stale copy.
SCHEMAS = [
    {
        "key": "profile",
        "title": "The profile",
        "filename": "Research/aes_x230_profile.schema.json",
        "blurb": "The X230 data model itself: blocks, parameters, and the four-part AES70 "
                 "binding each parameter carries. Research/aes_x230_profile.json is an instance.",
    },
    {
        "key": "device",
        "title": "A device read against it",
        "filename": "Research/aes_x230_device.schema.json",
        "blurb": "One catalogue record scored against the profile — the object every device "
                 "page renders, and where the five states and the score are defined.",
    },
]


def _check(profile, warn):
    """Cross-references a schema can't express, checked against the profile."""
    blocks = {block["key"] for block in profile["blocks"]}
    enumerations = profile.get("enumerations") or {}

    seen_keys, seen_rows = set(), {}
    for parameter in profile["parameters"]:
        where = "parameter %r" % parameter["key"]
        if parameter["key"] in seen_keys:
            warn("%s is defined twice" % where)
        seen_keys.add(parameter["key"])

        row = parameter.get("source_row")
        if row in seen_rows:
            warn("%s and %r both claim Classes row %s" % (where, seen_rows[row], row))
        seen_rows[row] = parameter["key"]

        if parameter.get("block") and parameter["block"] not in blocks:
            warn("%s sits in unknown block %r" % (where, parameter["block"]))
        for key in (parameter.get("applicability") or {}):
            if key not in blocks:
                warn("%s is marked against unknown block %r" % (where, key))
        if parameter.get("enumeration") and parameter["enumeration"] not in enumerations:
            warn("%s refers to unknown enumeration %r" % (where, parameter["enumeration"]))

        # A parameter whose class is a placeholder must say so, or the device
        # view will report it as a real binding the catalogue merely failed.
        control_binding = parameter["oca"]
        if control_binding["resolved"] != (control_binding["class"] is not None):
            warn("%s marks resolved=%s but class=%r" % (where, control_binding["resolved"], control_binding["class"]))

        # The audio half names a block per row; the RF (Radio Frequency) half names a grid. A row
        # carrying neither would silently vanish from every device report.
        if parameter["section"] == "rf" and not parameter.get("applicability"):
            warn("%s is in the RF section with no applicability grid" % where)
        if parameter["section"] == "audio" and not parameter.get("block") and control_binding["resolved"]:
            warn("%s is bound to %s but sits in no block" % (where, control_binding["class"]))

    cross = profile.get("crosswalk") or {}
    positions = {position_entry["position"] for position_entry in enumerations.get("polar_pattern_position", {}).get("positions", [])}
    for row in cross.get("pattern_positions") or []:
        if row["position"] is not None and row["position"] not in positions:
            warn("crosswalk maps %r to pattern position %s, which the profile does not define"
                 % (row["corpus"], row["position"]))

    if not profile.get("narrative"):
        warn("the profile carries no narrative — the X230 tab would render empty")


def load(warn):
    """The profile, validated. Returns None when the source file is absent."""
    if not os.path.exists(SOURCE):
        warn("X230 profile not found at %s" % os.path.relpath(SOURCE, ROOT))
        return None

    with open(SOURCE, encoding="utf-8") as file_handle:
        profile = json.load(file_handle)

    try:
        import jsonschema
    except ImportError:
        pass                                    # structural checks below still run
    else:
        with open(SCHEMA, encoding="utf-8") as file_handle:
            schema = json.load(file_handle)
        for validation_error in sorted(jsonschema.Draft202012Validator(schema).iter_errors(profile),
                          key=lambda validation_error: list(validation_error.absolute_path)):
            warn("aes_x230_profile.json: %s at /%s"
                 % (validation_error.message, "/".join(str(path_part) for path_part in validation_error.absolute_path)))

    _check(profile, warn)
    return profile


def write(output_folder, profile, wordbook=None):
    """Emit data/x230.json: the profile, plus the wordbook the per-record reports
    index into. The two ship together because the browser needs both to expand a
    report, and one fetch is cheaper than two."""
    payload = dict(profile)
    payload["wordbook"] = list(wordbook.words) if wordbook else []
    path = os.path.join(output_folder, "x230.json")
    with open(path, "w", encoding="utf-8") as file_handle:
        json.dump(payload, file_handle, ensure_ascii=False, separators=(",", ":"))
    return profile


def write_report(output_folder, statistics, warn):
    """Emit data/x230_report.json: the schemas in full, and how completely the
    catalogue answers the profile. Its own file because only the X230 tab wants
    it — every device page fetches x230.json, and should not pay for this."""
    schemas = []
    for schema_entry in SCHEMAS:
        path = os.path.join(ROOT, schema_entry["filename"])
        if not os.path.exists(path):
            warn("schema not found: %s" % schema_entry["filename"])
            continue
        with open(path, encoding="utf-8") as file_handle:
            schemas.append(dict(schema_entry, schema=json.load(file_handle)))

    path = os.path.join(output_folder, "x230_report.json")
    with open(path, "w", encoding="utf-8") as file_handle:
        json.dump({"schemas": schemas, "statistics": statistics}, file_handle,
                  ensure_ascii=False, separators=(",", ":"))
    return path


if __name__ == "__main__":
    warnings = []
    profile = load(warnings.append)
    if profile:
        write(os.path.join(HERE, "data"), profile)
        print("x230.json   %d parameters / %d blocks / %d diagrams"
              % (len(profile["parameters"]), len(profile["blocks"]), len(profile["diagrams"])))
    for warning in warnings:
        print("  warning: %s" % warning)
