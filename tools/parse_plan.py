#!/usr/bin/env python3
"""Parse `pdftotext -layout` output of the Bible in a Year reading plan into data/plan.json.

Usage: pdftotext -layout plan.pdf plan.txt && python3 tools/parse_plan.py plan.txt data/plan.json

In the PDF, each period's label sits on the line right after the first day of its block.
"""
import json, re, sys

src, out = sys.argv[1], sys.argv[2]
lines = open(src, encoding="utf-8").read().splitlines()

PERIODS = ["Early World", "Patriarchs", "Egypt and Exodus", "Desert Wanderings",
           "Conquest and Judges", "Messianic Checkpoint", "Royal Kingdom", "Divided Kingdom",
           "Exile", "Return", "Maccabean Revolt", "Messianic Fulfillment", "The Church"]

days, last_day = [], None
for line in lines:
    m = re.match(r"^Day (\d+)\s{2,}(.*)$", line)
    if m:
        cols = [c.strip() for c in re.split(r"\s{2,}", m.group(2).strip()) if c.strip()]
        d = {"day": int(m.group(1)), "period": None, "readings": cols}
        days.append(d)
        last_day = d
        continue
    label = line.strip()
    if label in PERIODS and last_day:
        last_day["period"] = label

# carry period forward to following days
cur = None
for d in days:
    cur = d["period"] or cur
    d["period"] = cur

assert [d["day"] for d in days] == list(range(1, 366)), "expected days 1..365"
json.dump(days, open(out, "w", encoding="utf-8"), indent=0, ensure_ascii=False)
print(f"wrote {len(days)} days")
