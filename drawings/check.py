#!/usr/bin/env python3
"""Check that every catalogue record reaches a drawing.

Runs every record of Research/microphones.json through drawings/drawings.json (the same rules render.js
evaluates; this is a Python port of bodyOf / patternsOf) and reports how many records land on each body
and each pattern, plus anything that maps to nothing: a record with no body, a pattern_icons string missing
from patterns.names, or a body / pattern name with no SVG file in drawings/body or drawings/pattern.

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


def field(rec, key):
    if "." in key:
        v = rec
        for part in key.split("."):
            v = v.get(part) if isinstance(v, dict) else None
        return v
    return (rec.get("classification") or {}).get(key)


def eq(value, want):
    if isinstance(want, list):
        return any(eq(value, w) for w in want)
    if isinstance(value, list):
        return want in value
    return value == want


def matches(rec, when):
    for key, want in when.items():
        if key == "not":
            if matches(rec, want):
                return False
            continue
        if key.endswith("~"):
            value = field(rec, key[:-1])
            texts = value if isinstance(value, list) else [value]
            if not any(t is not None and re.search(want, str(t), re.I) for t in texts):
                return False
            continue
        if not eq(field(rec, key), want):
            return False
    return True


def body_of(rec, m):
    for rule in m["bodies"]:
        if matches(rec, rule.get("when", {})):
            return rule["body"]
    return None


def patterns_of(rec, m, body=None, unknown=None):
    p = m["patterns"]
    body = body or body_of(rec, m)
    out = []

    def add(name):
        if name not in out:
            out.append(name)

    for icon in field(rec, "pattern_icons") or []:
        names = p["names"].get(icon)
        if names is None:
            if unknown is not None:
                unknown[icon] += 1
            continue
        if isinstance(names, dict):
            names = names.get(body, names.get("*", []))
        for n in names:
            add(n)
    rules = p.get("byBody", {}).get(body, {})
    rep = rules.get("replace", {})
    if rep:
        replaced = []
        for n in out:
            n = rep.get(n, n)
            if n not in replaced:
                replaced.append(n)
        out = replaced
    for flag in p.get("flags", []):
        if not matches(rec, flag.get("when", {})):
            continue
        if any(n in out for n in flag.get("ifNone", [])):
            continue
        if "ifFewer" in flag and len(out) >= flag["ifFewer"]:
            continue
        add(flag["add"])
    if not out:
        out = list(rules.get("empty") or p.get("empty") or [])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--examples", type=int, default=0, help="example records per body")
    ap.add_argument("--files", action="store_true", help="fail when an SVG is missing")
    args = ap.parse_args()

    m = json.loads(MAP.read_text())
    records = json.loads(CATALOGUE.read_text())
    bodies, patterns, unknown = Counter(), Counter(), Counter()
    no_body, examples = [], defaultdict(list)
    for rec in records:
        name = (rec.get("identity") or {}).get("full_name") or "?"
        b = body_of(rec, m)
        if not b:
            no_body.append(name)
            continue
        bodies[b] += 1
        examples[b].append(name)
        for pat in patterns_of(rec, m, b, unknown):
            patterns[pat] += 1

    print(f"{len(records)} records\n\nbodies")
    for b, n in bodies.most_common():
        print(f"  {n:5d}  {b}")
        for ex in examples[b][: args.examples]:
            print(f"           {ex}")
    print("\npatterns (records showing each)")
    for pat, n in patterns.most_common():
        print(f"  {n:5d}  {pat}")

    bad = False
    if no_body:
        bad = True
        print(f"\nNO BODY ({len(no_body)}):")
        for n in no_body:
            print("  ", n)
    if unknown:
        bad = True
        print("\nUNMAPPED pattern_icons:")
        for icon, n in unknown.most_common():
            print(f"  {n:5d}  {icon!r}")
    # every value the rules may name must have a drawing
    named_bodies = {r["body"] for r in m["bodies"]}
    named_patterns = set()
    for v in m["patterns"]["names"].values():
        for lst in (v.values() if isinstance(v, dict) else [v]):
            named_patterns.update(lst)
    for r in m["patterns"].get("byBody", {}).values():
        named_patterns.update(r.get("replace", {}).values())
        named_patterns.update(r.get("empty", []))
    named_patterns.update(f["add"] for f in m["patterns"].get("flags", []))
    named_patterns.update(m["patterns"].get("empty", []))
    missing = [f"body/{b}.svg" for b in sorted(named_bodies) if not (HERE / "body" / f"{b}.svg").exists()]
    missing += [f"pattern/{p}.svg" for p in sorted(named_patterns) if not (HERE / "pattern" / f"{p}.svg").exists()]
    if missing:
        print("\nno SVG yet:", ", ".join(missing))
        bad = bad or args.files
    print("\nOK" if not bad else "\nFAIL")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
