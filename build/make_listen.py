#!/usr/bin/env python3
"""Compile this project's effects for the browser: tools/listen/<effect>.wasm and tools/listen/index.json.

The effect library plays these ("Try it"): the effect's own C, not a recording. See build/listen_host.c.

    python3 build/make_listen.py               build all of them
    python3 build/make_listen.py droplets      build these only (the index is left alone)
    python3 build/make_listen.py --compare     also run each for this computer and compare the sound (a Mac with
                                               Rosetta, and node: $NODE if it is not on the path)
    python3 build/make_listen.py --check       fail if an effect's code changed since its .wasm was built (needs no compiler)

Needs a clang that knows wasm32, with wasm-ld beside it: $WASM_CLANG, Homebrew's llvm + lld, or the one in the
Android NDK. Apple's own clang does not.
"""
from __future__ import annotations

import hashlib
import json
import os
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
from measure_stereo import sources  # noqa: E402

OUT = ROOT / "tools" / "listen"
HOST = ROOT / "build" / "listen_host.c"
# Nothing to hear: screens and modulators pass the sound through
SILENT = {"Ring", "Scope", "Skull", "Spectrum", "LFO", "ADSR"}
# Played with the pedal's own foot switch and memory outside the effect's
NOT_HERE = {"Loop"}
TI = """#include <stdint.h>
#include <stddef.h>
#ifdef __x86_64__
#define uintptr_t uint32_t
#endif
static inline float _rcpsp(float x){return 1.0f/x;}
static inline float _rsqrsp(float x){return 1.0f/__builtin_sqrtf(x);}
"""
CFLAGS = ["-O2", "-w", "-fno-strict-aliasing", "-fwrapv", "-ffp-contract=off"]


def compiler() -> Path:
    ndk = sorted(Path.home().glob("Library/Android/sdk/ndk/*/toolchains/llvm/prebuilt/*/bin/clang"), reverse=True)
    for c in (os.environ.get("WASM_CLANG"), "/opt/homebrew/opt/llvm/bin/clang", "/usr/local/opt/llvm/bin/clang", *ndk):
        if c and Path(c).exists():
            targets = subprocess.run([str(c), "--print-targets"], capture_output=True, text=True).stdout
            if "wasm32" in targets:
                return Path(c)
    raise SystemExit("No clang that can build WebAssembly. Set WASM_CLANG, or: brew install llvm lld")


def linker(clang: Path) -> str:
    found = clang.parent / "wasm-ld"
    return str(found) if found.exists() else (shutil.which("wasm-ld") or "/opt/homebrew/opt/lld/bin/wasm-ld")


def shipped() -> dict:
    return {e["name"]: e for e in json.loads((ROOT / "dist/index.json").read_text())["effects"]}


def effects():
    have = shipped()
    for folder, manifest, text in sources():
        name = manifest.get("effect_name")
        if name in have and name not in SILENT and name not in NOT_HERE:
            yield name, folder, manifest, text


def fingerprint(folder: Path, manifest: dict) -> str:
    """Of everything the .wasm is made from."""
    h = hashlib.sha256(json.dumps(manifest["params"], sort_keys=True).encode())
    files = [p for p in folder.iterdir() if p.suffix in (".c", ".h") and p.name != "host.c"
             and not p.name.endswith("_params.h")]
    for p in sorted(files) + sorted((ROOT / "src/airwindows/common").glob("*.h")) + sorted((ROOT / "src/custom/common").glob("*.h")) + [HOST]:
        h.update(p.name.encode() + b"\0" + p.read_bytes())
    return h.hexdigest()[:16]


def prepare(folder: Path, manifest: dict, text: str, tmp: Path):
    name, func = folder.name, manifest["audio_func_name"]
    work = tmp / "src" / folder.parent.name / name
    prefix = re.search(r'write_param_header\([^)]*?"([A-Z0-9_]+)"', text)
    if prefix:
        write_param_header(manifest, work / f"{name}_params.h", prefix.group(1))
    code = (work / f"{name}.c").read_text()
    macros = sorted({f"-D{m}={func}" for m in re.findall(r"\b([A-Z0-9_]+_AUDIO_FUNC)\b", code + text)})
    (work / "ti.h").write_text(TI)
    shutil.copy(HOST, work / "listen_host.c")
    flags = [f"-DAUDIO={func}", f"-DINFO=_{func}_Info", *macros, "-DZV_HOST", f"-I{tmp}/headers",
             f"-I{tmp}/src/airwindows/common", f"-I{tmp}/src/custom/common", "-include", "ti.h"]
    return work, name, flags


def sh(cmd, cwd):
    done = subprocess.run([str(c) for c in cmd], cwd=cwd, capture_output=True, text=True)
    if done.returncode:
        raise RuntimeError(done.stderr.strip()[-700:])


def copy_sources(tmp: Path) -> None:
    for kind in ("custom", "airwindows"):
        shutil.copytree(ROOT / "src" / kind, tmp / "src" / kind)
    (tmp / "headers").mkdir()
    for h in ("string.h", "math.h", "stdio.h", "stdlib.h"):      # no C library there; the audio code needs none
        (tmp / "headers" / h).write_text("#pragma once\n#include <stddef.h>\n" + (
            "void *memset(void *, int, size_t);\nvoid *memcpy(void *, const void *, size_t);\n" if h == "string.h" else ""))


def build_wasm(work: Path, name: str, flags: list, clang: Path, out: Path) -> None:
    target = [clang, "--target=wasm32", "-nostdlib", "-mbulk-memory", *CFLAGS]
    sh([*target, *flags, "-c", f"{name}.c", "-o", "w_effect.o"], work)
    sh([clang, "--target=wasm32", "-nostdlib", "-mbulk-memory", *CFLAGS, *flags, "-c", "listen_host.c", "-o", "w_host.o"], work)
    sh([linker(clang), "--no-entry", "--gc-sections", "--strip-all", "-z", "stack-size=65536", "w_effect.o", "w_host.o", "-o", out], work)


def build_native(work: Path, name: str, flags: list) -> Path:
    cc = ["cc", "-arch", "x86_64", *CFLAGS, "-DLISTEN_MAIN"]
    own = [f for f in flags if not f.endswith("/headers")]
    sh([*cc, *own, "-c", f"{name}.c", "-o", "n_effect.o"], work)
    sh([*cc, *own, "-c", "listen_host.c", "-o", "n_host.o"], work)
    sh(["cc", "-arch", "x86_64", "-Wl,-pagezero_size,0x1000", "-Wl,-no_pie", "-o", "native", "n_effect.o", "n_host.o"], work)
    return work / "native"


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    index_file = OUT / "index.json"
    if "--check" in sys.argv:
        have = json.loads(index_file.read_text())["effects"]
        want = {name: fingerprint(folder, manifest) for name, folder, manifest, _t in effects()}
        bad = [n for n in sorted(set(want) | set(have))
               if want.get(n) != have.get(n, {}).get("source") or not (OUT / have[n]["file"]).exists()]
        if bad:
            print("tools/listen is out of date (python3 build/make_listen.py): " + ", ".join(bad))
        return 1 if bad else 0

    clang, native, index = compiler(), "--compare" in sys.argv, {}
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        copy_sources(tmp)
        (tmp / "native").mkdir()
        todo = [e for e in effects() if not args or e[1].name in args]

        def one(item):
            name, folder, manifest, text = item
            try:
                work, base, flags = prepare(folder, manifest, text, tmp)
                file = shipped()[name]["file"].lower().replace(".zdl", ".wasm")
                build_wasm(work, base, flags, clang, OUT / file)
                if native:
                    shutil.copy(build_native(work, base, flags), tmp / "native" / file.replace(".wasm", ""))
                return name, {"file": file, "source": fingerprint(folder, manifest)}
            except Exception as e:  # noqa: BLE001 - reported per effect
                return name, {"error": str(e)}

        with ThreadPoolExecutor(max_workers=max(2, (os.cpu_count() or 4) // 2)) as pool:
            index = dict(sorted(pool.map(one, todo)))
        differ = native and subprocess.run([os.environ.get("NODE", "node"), ROOT / "build/compare_listen.cjs", tmp / "native"]).returncode
    failed = {n: r["error"] for n, r in index.items() if "error" in r}
    for n, e in failed.items():
        print(f"{n}: " + " ".join(l.strip() for l in e.splitlines() if "error" in l)[:300])
    if not args and not failed:
        index_file.write_text(json.dumps({"note": "generated by build/make_listen.py: do not edit", "effects": index}, indent=1) + "\n")
    print(f"{len(index) - len(failed)} built, {len(failed)} failed")
    return 1 if failed or differ else 0


if __name__ == "__main__":
    raise SystemExit(main())
