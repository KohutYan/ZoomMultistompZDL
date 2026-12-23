#!/usr/bin/env python3
"""Measure what each of this project's effects does with left and right; write tools/stereo.json.

Every effect's C is compiled for this computer and run through a stand-in for the firmware's audio
callback, at its default knobs and with its Mix knob all the way up. Four inputs tell it apart:
the same signal on both sides, on the left only, on the right only, and turned over on the right.

    python3 build/measure_stereo.py            # measure, print, write tools/stereo.json
    python3 build/measure_stereo.py gyre       # measure and print only these

Needs macOS with clang and Rosetta: the effects keep pointers in 32-bit words, so they are built as
x86_64 with their memory below 4 GB. What Zoom says about its own effects is in ZOOM below.
"""
from __future__ import annotations

import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "build"), str(ROOT / "src/airwindows/common")]
from manifest_params import write_param_header  # noqa: E402

SECONDS = 3
HOST = r"""
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#define ARENA 705536u                 /* the firmware's ctx[3] arena */
void AUDIO(unsigned int *ctx);
unsigned int INFO[64] = { 0, 0, 0, 128, 64 };
static void *at(uintptr_t a, size_t n) {
    void *p = mmap((void *)a, n, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON | MAP_FIXED, -1, 0);
    if (p == MAP_FAILED) { perror("mmap"); exit(3); }
    return p;
}
/* One run: the sums the verdict needs. kind 0 same on both sides, 1 left only, 2 right only, 3 right turned over */
static void go(int kind, int nk, char **knob, char *low, double *e) {
    float *params = (float *)low, *buf = (float *)(low + 4096), *dry = (float *)(low + 8192), *out = (float *)(low + 12288);
    unsigned *ctx = (unsigned *)(low + 16384), *desc = ctx + 64, *magic = ctx + 128;
    char *arena = low + 65536;
    memset(low, 0, 0x200000);
    params[0] = 1.0f;
    for (int k = 0; k < nk; k++) params[5 + k] = (float)atof(knob[k]);
#define W(p) ((unsigned)(uintptr_t)(p))
    desc[0] = W(arena); desc[1] = W(arena + ARENA); desc[2] = ARENA;
    magic[0] = 0x1234; magic[2] = W(&magic[1]);
    ctx[1] = W(params); ctx[3] = W(desc); ctx[4] = W(dry); ctx[5] = W(buf); ctx[6] = W(out);
    ctx[11] = W(&magic[2]); ctx[12] = W(&magic[0]);
    unsigned rnd = 1; float lp = 0;
    memset(e, 0, 6 * sizeof *e);
    for (int n = 0; n < (OFF + SECONDS) * 44100; n += 8) {
        for (int f = 0; f < 8; f++) {
            rnd = rnd * 1664525u + 1013904223u;
            float w = (float)(int)rnd / 2147483648.0f;
            int t = (n + f) % 22050;                          /* a filtered burst twice a second */
            float env = t < 9000 ? 1.0f - t / 9000.0f : 0.0f;
            lp += 0.2f * (w - lp);
            float x = 0.6f * lp * env;
            dry[f] = buf[f] = kind == 2 ? 0 : x;
            dry[f + 8] = buf[f + 8] = kind == 1 ? 0 : kind == 3 ? -x : x;
        }
        params[0] = n >= OFF * 44100;
        AUDIO(ctx);
        if (n >= OFF * 44100) for (int f = 0; f < 8; f++) {
            double l = buf[f], r = buf[f + 8], dl = l - dry[f], dr = r - dry[f + 8];
            e[0] += l * l; e[1] += r * r; e[2] += (l + r) * (l + r) / 2; e[3] += (l - r) * (l - r) / 2;
            e[4] += dl * dl + dr * dr;                        /* what the effect changed */
            e[5] += dry[f] * dry[f] + dry[f + 8] * dry[f + 8];
        }
    }
}
int main(int argc, char **argv) {     /* argv: the knobs, 0..1 */
    char *low = at(0x20000000u, 0x200000u);
    at(0xC0000000u, 0x400000u);       /* the firmware's own memory: zeros, so no effect knows it and none draws */
    at(0x11800000u, 0x40000u);
    for (int kind = 0; kind < 4; kind++) {
        double e[6];
        go(kind, argc - 1, argv + 1, low, e);
        for (int i = 0; i < 6; i++) printf("%.9g ", e[i]);
    }
    return 0;
}
"""
TI = "#include <stdint.h>\n#define uintptr_t uint32_t\nstatic inline float _rcpsp(float x){return 1.0f/x;}\nstatic inline float _rsqrsp(float x){return 1.0f/__builtin_sqrtf(x);}\n"


# These play only what a foot told them to record, which the bench cannot do: read in the source instead.
# Both keep one mono recording ((left + right) / 2) and add it to the two sides alike.
READ = {
    "Loop": {"out": "mono", "in": "summed"},
    "Stasis": {"out": "mono", "in": "summed"},
}

# Matujuice's pack comes as .ZDL files without source. Its README says "All twelve are mono"; the files, run
# in an emulator of the pedal's processor (Ziddle, see docs/EMULATOR-TESTING.md), agree, and show that the
# effects listen to the left side only. Choral (wants a sung or played note) and DubSiren (sounds by itself)
# did not show clearly what they listen to: no "in" for them.
MATUJUICE = {
    **{n: {"out": "mono", "in": "left"} for n in (
        "Breather", "DirtBox", "DualShft", "EuGate", "GridDly", "S.GN_L", "Scrub", "Sweep", "SyncEQ", "WaveFold")},
    "Choral": {"out": "mono"},
    "DubSiren": {"out": "mono"},
}

# Zoom's own effects, only where Zoom's effect list says so (E_MS-70CDR_FX-list_v2.pdf, zoomcorp.com).
# It speaks of the output; whether left and right stay apart on the way in, it does not say.
# (knob, from, to): the output is stereo while the knob's raw value is in that range, mono otherwise.
ZOOM = {
    "StereoCho": "stereo", "StereoDly": "stereo", "A-Pan DLY": "stereo", "AutoPan": "stereo",
    "St Gt GEQ": "stereo", "St Bs GEQ": "stereo",
    "SuperCho": ("Mode", 1, 1), "CE-Cho5": ("MODE", 1, 1), "ANA234Cho": ("Mode", 1, 1),
    "StompDly": ("Mode", 1, 1), "DriveEcho": ("Mode", 1, 1), "SlapBackD": ("Mode", 1, 1),
    "SlwAtkDly": ("Mode", 1, 1), "Echo": ("Mode", 1, 1),
    "Delay": ("P-P", 1, 1), "AnalogDly": ("P-P", 1, 1), "ParticleR": ("MONO", 0, 0),
    "DualDigiD": ("Depth", 51, 101), "FLTR PPD": ("Depth", 11, 21),
    "DuoTrem": ("Link", 2, 2), "DuoPhase": ("Link", 2, 2),
}


def sources():
    for build in sorted([*ROOT.glob("src/custom/*/build.py"), *ROOT.glob("src/airwindows/*/build.py")]):
        text = build.read_text()
        name = "manifest_pedal.json" if "manifest_pedal.json" in text else "manifest.json"
        if (build.parent / name).exists():
            yield build.parent, json.loads((build.parent / name).read_text()), text


# These act only when switched on after they have heard something: seconds they first spend off
OFF = {"Stasis": 2}


def compile_effect(folder: Path, manifest: dict, text: str, tmp: Path) -> Path:
    name, func = folder.name, manifest["audio_func_name"]
    work = tmp / "src" / folder.parent.name / name
    prefix = re.search(r'write_param_header\([^)]*?"([A-Z0-9_]+)"', text)
    if prefix:
        write_param_header(manifest, work / f"{name}_params.h", prefix.group(1))
    code = (work / f"{name}.c").read_text()
    macros = {f"-D{m}={func}" for m in re.findall(r"\b([A-Z0-9_]+_AUDIO_FUNC)\b", code + text)}
    (work / "host_stereo.c").write_text(HOST)
    (work / "ti.h").write_text(TI)
    clang = ["cc", "-arch", "x86_64", "-O2", "-w", "-fno-strict-aliasing", "-fwrapv"]
    names = [f"-DAUDIO={func}", f"-DINFO=_{func}_Info", f"-DSECONDS={SECONDS}",
             f"-DOFF={OFF.get(manifest['effect_name'], 0)}"]
    for step in (
        [*clang, *names, "-c", "host_stereo.c"],
        [*clang, *sorted(macros), f"-I{tmp}/src/airwindows/common", f"-I{tmp}/src/custom/common", "-include", "ti.h",
         "-c", f"{name}.c"],
        ["cc", "-arch", "x86_64", "-Wl,-pagezero_size,0x1000", "-Wl,-no_pie", "-o", "run", "host_stereo.o", f"{name}.o"],
    ):
        done = subprocess.run(step, cwd=work, capture_output=True, text=True)
        if done.returncode:
            raise RuntimeError(done.stderr.strip()[-600:])
    return work / "run"


def figures(exe: Path, values) -> dict:
    raw = subprocess.run([str(exe), *map(str, values)], capture_output=True, text=True, timeout=60)
    if raw.returncode:
        raise RuntimeError(f"stopped with {raw.returncode}")
    n = list(map(float, raw.stdout.split()))
    both, left, right, turned = (n[i : i + 6] for i in range(0, 24, 6))
    part = lambda a, b: round(a / b, 4) if b else 0.0
    return {
        "changed": part(both[4] + left[4] + right[4], both[5] + left[5] + right[5]),
        "wideFromMono": part(both[3], both[2] + both[3]),    # 0: the two outputs are the same
        "wideFromLeft": part(left[3], left[2] + left[3]),    # 0: the two outputs are the same
        "leftToRight": part(left[1], left[0] + left[1]),     # 0: the left stays on the left
        "rightToLeft": part(right[0], right[0] + right[1]),
        "turnedOver": part(turned[0] + turned[1], both[0] + both[1]),  # 0: the input was summed
    }


def measure(folder: Path, manifest: dict, text: str, tmp: Path) -> dict:
    exe = compile_effect(folder, manifest, text, tmp)
    knobs = manifest["params"]
    is_mix = lambda p: re.fullmatch(r"(?i)mix|dry/?wet|blend|wet", p["name"])
    norm = lambda p, v: v * 0.01    # the pedal hands a knob over as its value times 0.01, whatever its maximum
    default = [norm(p, int(p.get("default", 0))) for p in knobs]
    wet = [1.0 if is_mix(p) else v for p, v in zip(knobs, default)]
    rolls = random.Random(1)
    settings = {"default": default, "wet": wet}
    for i in range(4):
        settings[f"roll{i + 1}"] = [
            1.0 if is_mix(p) else norm(p, rolls.randint(0, int(p.get("max", 100)))) for p in knobs]
    return {label: figures(exe, values) for label, values in settings.items()}


def verdict(settings: dict) -> dict | None:
    """What the badge says. None: the effect left the sound alone in every setting.

    out  "stereo"  the two outputs differ, or can (some knob setting makes them)
         "mono"    the effect's own sound is the same on both sides
    in   "apart"   left and right go through separately
         "summed"  both sides are mixed together first
    """
    acting = [m for m in settings.values() if m["changed"] > 0.001]
    if not acting:
        return None
    wet = [m for label, m in settings.items() if label != "default" and m in acting] or acting
    apart = all(m["leftToRight"] < 0.35 and m["rightToLeft"] < 0.35 and m["turnedOver"] > 0.8 for m in wet)
    wide = max(m["wideFromMono"] for m in wet) > 0.02
    return {"out": "stereo" if apart or wide else "mono", "in": "apart" if apart else "summed"}


def run(only=()):
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        for kind in ("custom", "airwindows"):
            shutil.copytree(ROOT / "src" / kind, tmp / "src" / kind)
        shipped = {e["name"] for e in json.loads((ROOT / "dist/index.json").read_text())["effects"]}
        todo = [s for s in sources() if s[1].get("effect_name") in shipped and (not only or s[0].name in only)]

        def one(item):
            folder, manifest, text = item
            try:
                return manifest["effect_name"], measure(folder, manifest, text, tmp)
            except Exception as e:  # noqa: BLE001 - reported per effect
                return manifest["effect_name"], {"error": str(e)}

        with ThreadPoolExecutor(max_workers=max(2, (os.cpu_count() or 4) // 2)) as pool:
            return dict(pool.map(one, todo))


def table(measured: dict) -> dict:
    """tools/stereo.json: patch effect id -> what is known. An effect missing here has no badge."""
    db = json.loads((ROOT / "tools/effects_db.json").read_text())
    ours = {e["name"]: e for e in db["custom"]}
    effects = {}
    for name, settings in measured.items():
        if "error" in settings:
            raise SystemExit(f"{name}: {settings['error']}")
        said = {**READ[name], "by": "source"} if name in READ else verdict(settings)
        # The screens and the modulators leave the sound alone: nothing to say about it
        if said:
            effects[ours[name]["id"]] = {"name": name, "by": "measured", **said}
    for name, said in MATUJUICE.items():
        effects[ours[name]["id"]] = {"name": name, "by": "file", **said}
    # Zoom's list speaks only where a knob decides or for a few effects; the rest is build/measure_stock_stereo.py's
    stock = json.loads((ROOT / "build/stock_stereo.json").read_text())["effects"]
    for e in db["stock"]:
        if e["name"] not in ZOOM and stock.get(str(e["id"]), {}).get("name") == e["name"]:
            effects[e["id"]] = {"by": "file", **stock[str(e["id"])]}
    for name, said in ZOOM.items():
        for e in db["stock"]:
            if e["name"] != name:
                continue
            entry = {"name": name, "by": "zoom"}
            if isinstance(said, str):
                entry["out"] = said
            else:
                knob, low, high = said
                at = next(i for i, p in enumerate(e["params"]) if p["name"] == knob)
                assert high <= e["params"][at]["max"], name
                entry.update(knob=at, label=knob, stereo=[low, high])
            effects[e["id"]] = entry
    return {
        "note": "Written by build/measure_stereo.py. by: measured = this project's effect, run on a computer; "
        "source = read in its code; file = its .ZDL run in an emulator; zoom = Zoom's effect list for the MS-70CDR. Not listed: not known.",
        "effects": {str(k): effects[k] for k in sorted(effects)},
    }


if __name__ == "__main__":
    only = sys.argv[1:]
    measured = run(only)
    for name, r in measured.items():
        if "error" in r:
            print(f"{name:10} ERROR {r['error']}")
            continue
        print(f"{name:10} {READ.get(name) or verdict(r)}")
        for label, m in r.items() if only else ():
            print(f"  {label:8}", " ".join(f"{k}={v:.4f}" for k, v in m.items()))
    if not only:
        out = ROOT / "tools/stereo.json"
        out.write_text(json.dumps(table(measured), indent=1) + "\n")
        print("wrote", out.relative_to(ROOT))
