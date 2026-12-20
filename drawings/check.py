#!/usr/bin/env python3
"""Check that every catalogue record reaches a drawing.

Runs every record of Research/microphones.json through drawings/drawings.json (the same rules render.js
evaluates; this is a Python port of bodyOf / patternsOf) and reports how many records land on each body
and each pattern, plus anything that maps to nothing: a record with no body, a pattern_icons string missing
from patterns.names, or a body / pattern name with no SVG (Scalable Vector Graphics) file in drawings/body or drawings/pattern.

Reads:   Research/microphones.json, drawings/drawings.json, drawings/body/*.svg, drawings/pattern/*.svg
Writes:  nothing (report on stdout)
Exit:    0 when everything maps, 1 when anything is unmapped
Usage:   python3 drawings/check.py [--examples N] [--files]
         --examples N   show N example records per body (default 0)
         --files        also fail when a mapped body/pattern has no SVG yet
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
CATALOGUE = HERE.parent / "Research" / "microphones.json"
MAP = HERE / "drawings.json"


def field(record, key):
    if "." in key:
        value = record
        for part in key.split("."):
            value = value.get(part) if isinstance(value, dict) else None
        return value
    return (record.get("classification") or {}).get(key)


def equals(value, want):
    if isinstance(want, list):
        return any(equals(value, wanted) for wanted in want)
    if isinstance(value, list):
        return want in value
    return value == want


def matches(record, when):
    for key, want in when.items():
        if key == "not":
            if matches(record, want):
                return False
            continue
        if key.endswith("~"):
            value = field(record, key[:-1])
            texts = value if isinstance(value, list) else [value]
            if not any(text is not None and re.search(want, str(text), re.I) for text in texts):
                return False
            continue
        if not equals(field(record, key), want):
            return False
    return True


def body_of(record, drawing_map):
    for rule in drawing_map["bodies"]:
        if matches(record, rule.get("when", {})):
            return rule["body"]
    return None


def patterns_of(record, drawing_map, body=None, unknown=None):
    pattern_rules = drawing_map["patterns"]
    body = body or body_of(record, drawing_map)
    names_found = []

    def add(name):
        if name not in names_found:
            names_found.append(name)

    for icon in field(record, "pattern_icons") or []:
        names = pattern_rules["names"].get(icon)
        if names is None:
            if unknown is not None:
                unknown[icon] += 1
            continue
        if isinstance(names, dict):
            names = names.get(body, names.get("*", []))
        for pattern_name in names:
            add(pattern_name)
    rules = pattern_rules.get("byBody", {}).get(body, {})
    replacements = rules.get("replace", {})
    if replacements:
        replaced = []
        for pattern_name in names_found:
            pattern_name = replacements.get(pattern_name, pattern_name)
            if pattern_name not in replaced:
                replaced.append(pattern_name)
        names_found = replaced
    for flag in pattern_rules.get("flags", []):
        if not matches(record, flag.get("when", {})):
            continue
        if any(pattern_name in names_found for pattern_name in flag.get("ifNone", [])):
            continue
        if "ifFewer" in flag and len(names_found) >= flag["ifFewer"]:
            continue
        add(flag["add"])
    if not names_found:
        names_found = list(rules.get("empty") or pattern_rules.get("empty") or [])
    return names_found


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--examples", type=int, default=0, help="example records per body")
    parser.add_argument("--files", action="store_true", help="fail when an SVG is missing")
    arguments = parser.parse_args()

    drawing_map = json.loads(MAP.read_text())
    records = json.loads(CATALOGUE.read_text())
    bodies, patterns, unknown = Counter(), Counter(), Counter()
    no_body, examples = [], defaultdict(list)
    for record in records:
        name = (record.get("identity") or {}).get("full_name") or "?"
        body = body_of(record, drawing_map)
        if not body:
            no_body.append(name)
            continue
        bodies[body] += 1
        examples[body].append(name)
        for pattern in patterns_of(record, drawing_map, body, unknown):
            patterns[pattern] += 1

    print(f"{len(records)} records\n\nbodies")
    for body, count in bodies.most_common():
        print(f"  {count:5d}  {body}")
        for example in examples[body][: arguments.examples]:
            print(f"           {example}")
    print("\npatterns (records showing each)")
    for pattern, count in patterns.most_common():
        print(f"  {count:5d}  {pattern}")

    bad = False
    if no_body:
        bad = True
        print(f"\nNO BODY ({len(no_body)}):")
        for record_name in no_body:
            print("  ", record_name)
    if unknown:
        bad = True
        print("\nUNMAPPED pattern_icons:")
        for icon, count in unknown.most_common():
            print(f"  {count:5d}  {icon!r}")
    # every value the rules may name must have a drawing
    named_bodies = {rule["body"] for rule in drawing_map["bodies"]}
    named_patterns = set()
    for names in drawing_map["patterns"]["names"].values():
        for name_list in (names.values() if isinstance(names, dict) else [names]):
            named_patterns.update(name_list)
    for body_rules in drawing_map["patterns"].get("byBody", {}).values():
        named_patterns.update(body_rules.get("replace", {}).values())
        named_patterns.update(body_rules.get("empty", []))
    named_patterns.update(flag["add"] for flag in drawing_map["patterns"].get("flags", []))
    named_patterns.update(drawing_map["patterns"].get("empty", []))
    missing = [f"body/{body}.svg" for body in sorted(named_bodies) if not (HERE / "body" / f"{body}.svg").exists()]
    missing += [f"pattern/{pattern}.svg" for pattern in sorted(named_patterns) if not (HERE / "pattern" / f"{pattern}.svg").exists()]
    if missing:
        print("\nno SVG yet:", ", ".join(missing))
        bad = bad or arguments.files
    print("\nOK" if not bad else "\nFAIL")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
