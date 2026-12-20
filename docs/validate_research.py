#!/usr/bin/env python3
# Part of the APK.audio project — http://APK.audio — made by Anthony Kuzub
# MIT Licence. Full text in LICENSE at the root.
"""Validate Research/*.json against the tracked JSON (JavaScript Object Notation) Schemas — the pre-deploy gate.

    pip install 'jsonschema>=4.10'      (the build itself stays standard-library only)
    python3 docs/validate_research.py   exit 0 = valid, 1 = a record breaks its schema

What is checked, and against which schema:
  Research/microphones.json            every record: an RF (Radio Frequency) record (classification.kind
                                       "rf") against rf_component.schema.json, every other
                                       against microphone.schema.json
  Wireless Microphone_RF_Components    as build_rf.load() normalises it, against
                                       rf_component.schema.json (the raw file is a nested
                                       string tree the schema does not describe)
  aes_x230_profile.json                against aes_x230_profile.schema.json
  every record's AES-X230 reading      x230_read.Reader.read(), against
                                       aes_x230_device.schema.json
and every *.schema.json is itself checked as a valid 2020-12 schema.

Warnings (printed, never fatal): derived blocks the build recomputes (x230, kit) that
are also committed in the source file, and RF records sitting inside microphones.json.
"""
import glob
import json
import os
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RESEARCH = os.path.join(ROOT, "Research")
sys.path.insert(0, HERE)

try:
    import jsonschema
except ImportError:
    sys.exit("validate_research.py needs jsonschema: pip install 'jsonschema>=4.10'")

import build_rf as rf          # noqa: E402  (the build's own normaliser)
import build_x230 as x230      # noqa: E402
import x230_read               # noqa: E402

MAXIMUM_SHOWN = 25


def load(name):
    with open(os.path.join(RESEARCH, name), encoding="utf-8") as file_handle:
        return json.load(file_handle)


def validator(name):
    schema = load(name)
    jsonschema.Draft202012Validator.check_schema(schema)
    return jsonschema.Draft202012Validator(schema)


def main():
    errors, warnings = [], []
    for path in sorted(glob.glob(os.path.join(RESEARCH, "*.schema.json"))):
        try:
            validator(os.path.basename(path))
        except jsonschema.SchemaError as schema_error:
            errors.append(f"{os.path.basename(path)}: not a valid schema: {schema_error.message}")
    if errors:
        return report(errors, warnings)

    microphone_validator, rf_validator = validator("microphone.schema.json"), validator("rf_component.schema.json")
    profile_validator, device_validator = validator("aes_x230_profile.schema.json"), validator("aes_x230_device.schema.json")

    microphones = load("microphones.json")
    derived, rf_inside = Counter(), 0
    for record_index, record in enumerate(microphones):
        is_rf = (record.get("classification") or {}).get("kind") == "rf"
        rf_inside += is_rf
        for key in ("x230", "kit"):
            derived[key] += key in record
        name = (record.get("identity") or {}).get("full_name") or f"#{record_index}"
        for validation_error in (rf_validator if is_rf else microphone_validator).iter_errors(record):
            where = "/".join(str(path_part) for path_part in validation_error.absolute_path)
            errors.append(f"microphones.json {name}: {where}: {validation_error.message[:200]}")
    for key, record_count in derived.items():
        if record_count:
            warnings.append(f"microphones.json: {record_count} records carry the derived `{key}` block; "
                            "the build recomputes it, so the committed copy is stale by construction")
    keys = Counter(((record.get("source") or {}).get("brand_slug"), (record.get("source") or {}).get("model_slug"))
                   for record in microphones if (record.get("classification") or {}).get("kind") != "rf")
    for (brand, model), record_count in sorted(keys.items(), key=lambda key_item: str(key_item[0])):
        if record_count > 1:
            warnings.append(f"microphones.json: {brand}/{model} is listed {record_count} times with different content; "
                            "the build keeps the last — decide which is right")
    if rf_inside:
        warnings.append(f"microphones.json: {rf_inside} RF records are committed inside the microphone "
                        "dataset; build_rf.py also loads RF from its own source")

    build_warnings = []
    rf_records = rf.load(build_warnings.append)
    for record in rf_records:
        for validation_error in rf_validator.iter_errors(record):
            errors.append(f"RF (normalised) {record['identity'].get('full_name')}: "
                          f"{'/'.join(map(str, validation_error.absolute_path))}: {validation_error.message[:200]}")

    profile_document = load("aes_x230_profile.json")
    for validation_error in profile_validator.iter_errors(profile_document):
        errors.append(f"aes_x230_profile.json: {'/'.join(map(str, validation_error.absolute_path))}: {validation_error.message[:200]}")

    profile = x230.load(build_warnings.append)
    readings = 0
    if profile:
        reader = x230_read.Reader(profile)
        for record in microphones + rf_records:
            readings += 1
            for validation_error in device_validator.iter_errors(reader.read(record)):
                errors.append(f"X230 reading of {(record.get('identity') or {}).get('full_name')}: "
                              f"{'/'.join(map(str, validation_error.absolute_path))}: {validation_error.message[:200]}")
    else:
        errors.append("aes_x230_profile.json could not be loaded by build_x230.load()")
    warnings.extend(f"build: {warning}" for warning in build_warnings)

    print(f"checked {len(microphones)} microphone-dataset records, {len(rf_records)} normalised RF records, "
          f"the X230 profile and {readings} X230 readings")
    return report(errors, warnings)


def report(errors, warnings):
    for warning in warnings:
        print("WARN", warning)
    for error in errors[:MAXIMUM_SHOWN]:
        print("FAIL", error)
    if len(errors) > MAXIMUM_SHOWN:
        print(f"FAIL … and {len(errors) - MAXIMUM_SHOWN} more")
    if errors:
        print(f"{len(errors)} schema error(s)")
        return 1
    print("OK every Research record conforms to its schema")
    return 0


if __name__ == "__main__":
    sys.exit(main())
