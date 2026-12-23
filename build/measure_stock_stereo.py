#!/usr/bin/env python3
"""Measure what Zoom's own effects do with left and right; write build/stock_stereo.json.

Zoom's .ZDL files run in an emulator of the pedal's processor, with the pedal's own firmware answering their
calls. Neither is in this repository: docs/EMULATOR-TESTING.md, section 6, says how to get them.

    python3 build/measure_stock_stereo.py RIG FILES          # about 40 minutes; each run is saved, so it can be stopped
    python3 build/measure_stock_stereo.py RIG FILES table    # only write the table from the saved runs

RIG is the built zdlstereo program, FILES the folder its "extract" command filled. build/measure_stereo.py puts
the table into tools/stereo.json.
"""
from __future__ import annotations

import json
import os
import random
import re
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract_effect_db import parse_zdl  # noqa: E402

OUT = Path(__file__).resolve().parent / "stock_stereo.json"
MIX = re.compile(r"(?i)mix|blend|bal")
KEEP = re.compile(r"(?i)time|level|^vol|output|sync")


def settings(params: list) -> dict:
    """The knobs to try: default with Mix all the way up, each position of every small switch, three random ones."""
    base = [p["max"] if MIX.search(p["name"]) else p["default"] for p in params]
    out = {"base": base}
    for i, p in enumerate(params):
        if 1 <= p["max"] <= 4 and not re.search("(?i)tail|sync", p["name"]):
            for v in range(p["max"] + 1):
                if v != base[i]:
                    out[f"{p['name']}={v}"] = [*base[:i], v, *base[i + 1 :]]
    rolls = random.Random(1)
    for k in range(3):
        out[f"roll{k + 1}"] = [
            b if MIX.search(p["name"]) or KEEP.search(p["name"]) else rolls.randint(0, p["max"])
            for p, b in zip(params, base)
        ]
    return out


def figures(rig: Path, files: Path, name: str, raws: list, seconds: int, kinds: str) -> dict:
    env = {**os.environ, "FW": str(files / "program.bin"), "ZEROS": "1", "KINDS": kinds}
    done = subprocess.run([str(rig), str(files / name), str(seconds), "0", ",".join(map(str, raws))],
                          capture_output=True, text=True, env=env)
    if done.returncode:
        return {"error": done.stderr.strip()[:300]}
    n = list(map(float, done.stdout.split()))
    both, left, right = (n[i : i + 8] for i in range(0, 24, 8))
    part = lambda a, b: round(a / b, 4) if b > 1e-9 else 0.0
    # what is left of a side once its own dry signal is taken out
    rest = lambda own, with_dry, dry: max(0.0, own - with_dry * with_dry / dry) if dry else own
    wet = rest(both[0], both[6], both[5] / 2) + rest(both[1], both[7], both[5] / 2)
    return {
        "wideOfEffect": part(both[3], wet), "wideFromMono": part(both[3], both[2] + both[3]),
        "effL": part(rest(left[0], left[6], left[5]), left[5]), "crossL": part(left[1], left[5]),
        "effR": part(rest(right[1], right[7], right[5]), right[5]), "crossR": part(right[0], right[5]),
    }


def say(run: dict) -> str:
    """One run: stereo, mono, apart, unclear; or "same" for a random setting, which only hears both sides at once."""
    if "error" in run or run.get("skipped"):
        return "unclear"
    if run["wideOfEffect"] > 0.001 and run["wideFromMono"] > 1e-5:
        return "stereo"
    if run["set"].startswith("roll"):
        return "same"
    if max(run["crossL"], run["crossR"]) > 0.001:
        return "mono"
    return "apart" if min(run["effL"], run["effR"]) > 0.01 else "unclear"


def verdict(runs: list) -> dict | None:
    """What the badge says; no "in" where it is neither clearly mixed nor clearly apart. None: it did nothing."""
    near = lambda a, b: abs(a - b) <= 0.03 * max(a, b)
    share = lambda cross, own: cross / (cross + own) if cross + own else 0.0
    # mixed together first: each output is the same whichever side the sound came in on
    summed = lambda r: near(r["effL"], r["crossR"]) and near(r["effR"], r["crossL"])
    said = [say(r) for r in runs]
    full = [r for r in runs if say(r) in ("stereo", "mono", "apart") and not r["set"].startswith("roll")]
    if "stereo" in said or ("apart" in said and "mono" not in said):
        out = {"out": "stereo"}
        if all(max(share(r["crossL"], r["effL"]), share(r["crossR"], r["effR"])) < 0.05 for r in full):
            out["in"] = "apart"
        elif all(map(summed, full)):
            out["in"] = "summed"
        return out
    mono = [r for r in full if say(r) == "mono"]
    if not mono:
        return None
    if all(r["crossL"] > 0.001 > r["crossR"] for r in mono):
        return {"out": "mono", "in": "left"}
    return {"out": "mono", **({"in": "summed"} if all(near(r["crossL"], r["crossR"]) for r in mono) else {})}


def main() -> None:
    rig, files = Path(sys.argv[1]), Path(sys.argv[2])
    saved = files / "stereo_runs.jsonl"
    read = lambda: [json.loads(x) for x in saved.read_text().splitlines()] if saved.exists() else []
    effects = {f.name: e for f in sorted(files.glob("*.ZDL")) if (e := parse_zdl(f))}

    def measure(jobs: list) -> None:
        done = {(r["file"], r["set"], r["seconds"]) for r in read()}

        def one(job):
            name, label, raws, seconds = job
            r = {"file": name, "name": effects[name]["name"], "id": effects[name]["id"], "set": label,
                 "seconds": seconds, "raws": raws,
                 **figures(rig, files, name, raws, seconds, "0" if label.startswith("roll") else "012")}
            with open(saved, "a") as f:
                f.write(json.dumps(r) + "\n")

        with ThreadPoolExecutor(max(2, (os.cpu_count() or 4) // 2)) as pool:
            list(pool.map(one, [j for j in jobs if (j[0], j[1], j[3]) not in done]))

    if "table" not in sys.argv[3:]:
        measure([(n, label, v, 1) for n, e in effects.items() for label, v in settings(e["params"]).items()])
        # An echo may come later than one second: listen longer where nothing was stereo yet
        base = {r["file"]: say(r) for r in read() if r["set"] == "base" and r["seconds"] == 1}
        measure([(n, label, v, 3) for n, e in effects.items() for label, v in settings(e["params"]).items()
                 if not label.startswith("roll") and base[n] != "stereo"
                 and (base[n] != "mono" or e["category"] in ("Delay", "Reverb"))])
    runs = defaultdict(list)
    for r in read():
        runs[r["file"]].append(r)
    table = {str(rs[0]["id"]): {"name": rs[0]["name"], **v} for rs in runs.values() if (v := verdict(rs))}
    note = "Written by build/measure_stock_stereo.py from the MS-70CDR 2.10 factory effects, run in an emulator."
    lines = ",\n".join(f"  {json.dumps(k)}: {json.dumps(table[k])}" for k in sorted(table, key=int))
    OUT.write_text('{\n "note": ' + json.dumps(note) + ',\n "effects": {\n' + lines + "\n }\n}\n")
    print(len(table), "effects;", ", ".join(rs[0]["name"] for rs in runs.values() if not verdict(rs)), "did nothing")


if __name__ == "__main__":
    main()
