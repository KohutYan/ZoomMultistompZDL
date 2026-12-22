# Building effects

How the `.ZDL` effects in [dist/](../dist/) are made, what a pedal accepts, and what freezes it. This is for
people who write effects; to use them, start from the [README](../README.md). The toolchain, the effects and
most of these findings come from [themanro/ZoomMultistompZDL](https://github.com/themanro/ZoomMultistompZDL)
and [repeat98/ZoomMultistompZDL](https://github.com/repeat98/ZoomMultistompZDL).

## Build Your Own Effects

Start from a small effect in [src/custom/](../src/custom/) (e.g. `reel` or
`klang`). Copy the directory, give the effect a new name and an unused `fxid`
in `manifest_pedal.json`, update the C audio function and `build.py`, then add
it to [build_all.py](../build_all.py).

Keep the first hardware test boring: `audio_nop: true` or tiny pass-through
DSP, no static arrays, no divides, magic shuttle preserved. The safe path is
[docs/SAFE-DSP-RULES.md](SAFE-DSP-RULES.md); effect directory conventions
are in [src/airwindows/README.md](../src/airwindows/README.md).

## Build From Source

Zoom's and TI's files (stock effects, firmware, the stock handler blobs the
linker uses, TI's manuals) are not in this repository; see
[STOCK-FILES.md](STOCK-FILES.md) for what a build needs locally.

Building requires Python 3.10+ and the TI C6000 Code Generation Tools
(v8.5.0). Installing prebuilt effects from [dist/](../dist/) does not.

The build scripts expect the TI compiler here (edit `TI_ROOT` in the
per-effect `build.py` if yours differs):

```text
/Applications/ti/ti-cgt-c6000_8.5.0.LTS
```

```bash
python3 -B build_all.py            # every release effect, with load initialization -> dist/
python3 -B build_all.py taffy      # one effect
python3 -B build_all.py --all      # + diagnostic/probe builds (-> build/probes/)
```

`build_all.py` also re-extracts the editor's inline effect database at the
end, so the editor cannot go stale against `dist/`. It silently did, twice.
The README and effects-page pictures are rebuilt with
`build/make_thumb_png.py`, `build/make_gallery_png.py`,
`build/make_fx_previews.py` and `build/make_effects_page.py`.

Desktop listening previews for the originals (no compiler, no pedal) are in
[tools/audio_preview/README.md](../tools/audio_preview/README.md).

### Testing without a pedal

There is a headless C674x emulator (Ziddle) that runs these ZDLs, plus a test rig
in [tools/emulator/](../tools/emulator/) that reports whether `_init` completes and
whether params materialized. It is authoritative about instruction semantics and
**cannot see firmware readiness** — it passed four `_init` builds that froze the
pedal. Setup and limits: [docs/EMULATOR-TESTING.md](EMULATOR-TESTING.md).

`build/disassemble_zdl.py` disassembles any ZDL, ours or one of Zoom's ~830 stock
effects in `stock_zdls/` (kept locally: [STOCK-FILES.md](STOCK-FILES.md)). Diffing a generated handler against the stock
equivalent has been the most productive debugging tool in the project.

## What We Learned (field notes)

Hard-won findings from getting these effects stable on real hardware. The
deep versions live in [docs/]() and [build/ABI.md](../build/ABI.md).

### The two confirmed freeze classes

1. **Code→data relocations.** Any `static` array referenced from the audio
   function (even `static const float[]`) forces a relocation and freezes the
   pedal at load. Bake tables as `#define` scalar literals or unrolled
   macro sums instead — they compile to immediates. A clean build prints
   `.fardata: 0 bytes` and `Applied 0 .obj relocations`; anything else is a
   red flag. (This froze Spool until its 64-tap FIR was unrolled.)
2. **Unresolved runtime helpers.** Any float division, integer `/` or `%`,
   or math-lib call (`sinf`, `powf`, …) emits a `__c6xabi_*` helper the
   loader can't resolve — the branch goes to address 0. Use polynomial
   sin/cos, Newton-iteration reciprocals, and bit-mask tricks instead of
   modulo. See [docs/SAFE-DSP-RULES.md](SAFE-DSP-RULES.md).

### Memory and CPU budgets

- The host gives each effect instance a large state arena via `ctx[3]`,
  hardware-probed to **≥705,536 bytes** — Lush-class (512 KB) and Spool-class
  (545 KB) states load fine. Always bounds-check the descriptor and clear big
  buffers lazily in chunks.
- **DSP cost** is a float the effect declares in its descriptor (stock
  effects declare 11.6–128). The pedal sums it across the patch and refuses
  the patch with `DSP full` above a limit measured at 224.4–228.4. The linker
  defaults to 20.0; heavy effects set an honest value (`LinkerConfig.dsp_cost`)
  — NAM declares 194/177, CabIR 10. Declaring too little lets the firmware
  green-light a chain the DSP can't run: crackles, or a hang at patch load.
- **File size cap:** a ZDL over ~32 KB freezes the pedal at boot (largest
  proven: 32,126 bytes file, 29,576 bytes code+data; 30,336 froze).
  [build/zdl_size_guard.py](../build/zdl_size_guard.py) enforces it.

### Parameters are hostile

- The proven knob path delivers **normalized 0..1 floats** (an earlier ×7.14
  scaling assumption made every knob saturate at ~14% travel).
- **Saved parameters now initialize at patch load.** The former freeze came
  from absolute handler call targets that lacked relocation records; the linker
  now emits PC-relative calls. All 22 effects released at the time enable the corrected init.
  MatProb and Rooms are hardware-confirmed in all six slots, across patch changes
  and power cycles with the editor disconnected. The remaining effects are built
  and statically checked, with hardware listening still pending. See
  [docs/PARAM-INIT-INVESTIGATION.md](PARAM-INIT-INVESTIGATION.md).
- The editor retains live-parameter replay for slots 1–3 for compatibility with
  older installed binaries. It cannot identify the installed build from its
  effect ID alone. Slots 4–6 still lack live `0x31` edits; initialization and
  editor-side update behavior are separate concerns.
- **Refocusing an effect in the chain UI clobbers its param block with
  garbage** until wiggled. The fix (piloted in Howl v3) is an edit-driven
  knob latch: a real knob turn changes one slot at a time, so bulk rewrites
  are detected and ignored, and the effect keeps sounding as dialed.
- Up to 9 params work (3 pages × 3), image shows the first three knobs;
  the multi-knob synthesized-handler path is hardware-proven.

### Feedback DSP on this box

- Never feed a resonant filter back into itself — loop gain crosses unity
  almost everywhere. Use a pole-radius-controlled resonator (radius < 1 is
  unconditionally stable); that's how Howl works.
- A cubic soft-clip has **1.5× gain at small signal** — inside a feedback
  loop that multiplies loop gain and self-oscillates. Use a unity-slope
  clipper (`x − x³/6.75`) in loops. (Caught twice: Scorch's output, then
  Dissolve's smear loop.)

### Covers, screens, thumbnails

- The on-device cover is the **full 128×64**, 1-bpp, column-major in eight
  8-row blocks, run-length encoded. The firmware paints live 20×15 knob-value
  boxes on top at coordinates the ZDL declares — so draw labeled dials under
  them, stock-style ([build/decode_picture.py](../build/decode_picture.py)
  decodes any ZDL's cover; ~130 stock covers were decoded to learn this).
- The LCD pixels are ~1.3× taller than wide: pre-compress artwork vertically
  or circles render as tall ellipses.
- Hand-drawn covers: [tools/cover_editor.html](../tools/cover_editor.html) is a
  self-contained pixel editor with a device-aspect preview; exported JSON in
  `src/airwindows/common/covers/` overrides the generated cover at build time.

### Identity and packaging

- ZDL basenames must be **≤ 8 characters** and unique after truncation, or
  effect identities collide and the pedal freezes at boot. The effect DB build
  refuses a `dist/` that breaks this.
- There is **no sort field** in the header — on-device browse order tracks
  fxid. This pack uses 450+ to avoid stock collisions.
- gid ↔ category must match the exported symbol prefix
  (1=DYN, 2=FLT, 3=DRV, 6=CHO/MOD, 8=DLY, 9=REV); everything here is gid 8
  (`Fx_DLY_*`) so the pack lives together in the least crowded menu.
- **Reserved effect IDs** (Delay group; FXIDs go up to 1023): this pack
  403–499 (Deform: 417, Chimera: 418, Horizon: 419, HorizonL: 420, Carillon: 421, Droplets: 422, Cloud: 423, Aurora: 424, LFO: 425, ADSR: 426, Osc: 427), 914 (Spool) and 947 (Chopdly), NAM captures 900–907, 950–957 and 500–699, CabIR
  cabs 930–945 and 700–899. Other projects building effects for these pedals:
  please avoid them. 409 is retired: Spool and TEcho4 (another collection)
  both used it, and swapping them froze a pedal at boot. 492 and 497 are
  retired too: Droplets and Carillon first shipped there, but Matujuice's
  Washout and Looper use them. An effect is
  identified by its group and ID together: Zoom's own effects reuse IDs across
  groups (DELAY, COMP, LINESEL, TREMOLO and HDHALL are all ID 8), and Skull
  (Delay 416) runs beside SpaceHole (Reverb 416). So a new Delay effect needs
  an ID no other collection uses in the Delay group
  ([repeat98's registry](https://github.com/repeat98/ZoomMultistompZDL/blob/main/docs/FXID-REGISTRY.md)
  lists them). **Delay 958–1023 are local IDs: don't ship an effect there.**
  When an effect's ID is already taken on a pedal, Modwerk's pedal page moves
  it to a free local ID as it installs it: the ID is only in the file header,
  and an MS-70CDR ran, saved and recalled Scorch moved to 917, 1000 and 1023
  ([re-ID probe](../src/hardware_probes/reid/README.md)). The MultiStomp Editor
  never gives a new NAM capture or cab a slot whose ID another effect on the
  pedal already has: it takes the next free slot instead.

## Technical Notes

This repo builds loadable Zoom `.ZDL` effects without Zoom's unreleased SDK:

| Path | Purpose |
|---|---|
| [build/linker.py](../build/linker.py) | Static linker: TI C6000 `.obj` → complete Zoom `.ZDL` (header, descriptor table, image info, edit handlers). |
| [build/decode_picture.py](../build/decode_picture.py) | Decode any ZDL's on-device cover + knob-box layout back to pixels/PNG. |
| [tools/cover_editor.html](../tools/cover_editor.html) | Browser pixel editor for covers, with device-aspect preview. |
| [tools/editor.html](../tools/editor.html) | MultiStomp Studio ([open](https://kohutyan.github.io/multistomp-studio/tools/editor.html)): it loads `patch_editor.html` and runs it under its own layout and styles, so features and fixes land in both. |
| [tools/patch_editor.html](../tools/patch_editor.html) | The editor itself, in its original design (Settings → Editor switches between the two). Web MIDI; knows **custom effects** (names and knobs extracted from the ZDLs; other editors only know Zoom's). |
| [tools/fx_visuals.js](../tools/fx_visuals.js) | The editor's moving picture of each effect. [tools/fx_gallery.html](../tools/fx_gallery.html) shows any effect's at three knob settings. |
| [build/extract_effect_db.py](../build/extract_effect_db.py) | Regenerate the editor's effect database from dist/ + stock ZDLs. |
| [src/custom/](../src/custom/) | Original effects. |
| [src/airwindows/](../src/airwindows/) | Airwindows-derived ports. |
| [src/hardware_probes/](../src/hardware_probes/) | Diagnostic ZDLs used to map the pedal runtime ABI. |
| [dist/](../dist/) | Release `.ZDL` files; never probes. |
| `stock_zdls/` | Zoom's stock effects, used for comparison and layout ground truth. Kept locally, not in the repository ([STOCK-FILES.md](STOCK-FILES.md)). |

Known runtime map for custom ZDLs:

| Field | Meaning |
|---:|---|
| `ctx[1]` | parameter float table |
| `ctx[4]` | dry/guitar input buffer |
| `ctx[5]` | current effect buffer, 8 left samples then 8 right samples |
| `ctx[6]` | output accumulator for effects that add instead of processing in place |
| `ctx[11]` / `ctx[12]` | magic shuttle; preserve every audio call |
| `ctx[2] + 0x10` / `ctx[2] + 0x18` | small persistent per-instance state blocks |
| `ctx[3][0..2]` | large per-instance descriptor: base, end, byte span (≥705,536 B) |

## Repository Layout

```text
ZoomMultistompZDL/
├── README.md             MultiStomp Studio: what it is and how to use it
├── build/                 linker, ELF/ZDL helpers, cover decoder, handler blobs
├── docs/                  install notes, ABI status, and porting guidance
├── dist/                  release ZDLs and their Effect Manager thumbnails
├── graphics/              pedal screens, editor pictures (fx/), README art
├── tools/                 MultiStomp Studio (editor.html + editor/), Cover Editor, NAM loader, audio preview
├── src/custom/            original effects
├── src/airwindows/        Airwindows-derived ports + shared helpers
├── src/hardware_probes/   diagnostic ZDLs for runtime ABI experiments
├── stock_zdls/            Zoom's stock effects, kept locally (not in the repo)
└── build_all.py           release/probe build entrypoint
```

Several research references are useful locally but intentionally git-ignored:
`airwindows-ref/`, `zoom-fx-modding-ref/`, `ZoomPedalFun-main/`. If you clone
them beside the repo, treat them as read-only references.

## Documentation

| Doc | What it covers |
|---|---|
| [EFFECTS.md](../EFFECTS.md) | Every effect: pedal screen, editor picture, what it does, knobs. |
| [CHANGELOG.md](../CHANGELOG.md) | What changed, newest first. |
| [HANDOFF.md](../HANDOFF.md) | **Start here** if you are picking this project up: current state, how to test, and what has already been ruled out. |
| [docs/PARAM-INIT-INVESTIGATION.md](PARAM-INIT-INVESTIGATION.md) | How the param-materialization bug was actually diagnosed — unrelocated absolute call targets — and the firmware tracing behind it. |
| [docs/RELEASE-INIT-AUDIT.md](RELEASE-INIT-AUDIT.md) | Rolling the fix out across all 22 effects, plus four follow-up defects found in the audit. |
| [docs/INIT-MATERIALIZATION.md](INIT-MATERIALIZATION.md) | Investigation record for the same bug, including four `_init` attempts that froze the pedal and the reasoning that went wrong. |
| [docs/EMULATOR-TESTING.md](EMULATOR-TESTING.md) | Running ZDLs headlessly against an emulated C674x, and the firmware behaviour it cannot see. |
| [docs/EDIT-HANDLER-ABI.md](EDIT-HANDLER-ABI.md) | How generated edit handlers work, and why they delegate to `ctx[7]`. |
| [docs/MIDI-PARAM-EDIT.md](MIDI-PARAM-EDIT.md) | SysEx protocol for live param edits; the slots 1–3 rule. |
| [docs/LOADER-SAFETY.md](LOADER-SAFETY.md) | Catalogued freeze causes mapped to their triggers. |
| [docs/INSTALLING-ZDLS.md](INSTALLING-ZDLS.md) | Installing effects: the editor's Effects Library, or Zoom Effect Manager. |
| [docs/SAFE-DSP-RULES.md](SAFE-DSP-RULES.md) | Pedal-safe DSP/linking constraints learned from hardware failures. |
| [docs/ZDL-REVERSE-ENGINEERING-STATUS.md](ZDL-REVERSE-ENGINEERING-STATUS.md) | Current map of the ZDL wrapper, runtime ABI, and known state fields. |
| [docs/STATE-ABI-PROGRESS.md](STATE-ABI-PROGRESS.md) | Hardware-proven state/edit-handler findings. |
| [docs/AIRWINDOWS-EXACT-PORTS.md](AIRWINDOWS-EXACT-PORTS.md) | Rules for what can and cannot be called a 1:1 Airwindows port. |
| [docs/CONTRIBUTING.md](CONTRIBUTING.md) | Hardware-test asks and contribution notes. |
| [build/ABI.md](../build/ABI.md) | Low-level linker/runtime ABI reference for developers. |
| [docs/TI-PDF-NOTES.md](TI-PDF-NOTES.md) + TI PDFs | TI C6000 toolchain references. |
| [docs/pedal-research/](pedal-research/README.md) | What's known about every other Zoom pedal people ask about: effect format, install path, IDs, risks and the next safe experiment. |
| [docs/PROBING-A-NEW-PEDAL.md](PROBING-A-NEW-PEDAL.md) | How to find out whether a pedal this project has never seen — the `+` models especially — is analysable, talks MIDI, and hands over patches. |

## Reporting a hardware test

Hardware reports are gold. When testing a ZDL, please include:

| Item | Example |
|---|---|
| Pedal model and firmware | `MS-70CDR firmware 2.10` |
| ZDL filename and commit | `Taffy.ZDL @ 864d85d` |
| Load result | boots, freezes on startup, freezes on unbypass |
| Audio result | bypass, dry passthrough, effect works, high-pitched tone |
| Parameter behavior | Speed works 0..100, Chance saturates, page 2 knob missing |

Open an issue or PR with findings. Keep experimental claims precise: "boots on
my MS-70CDR" is more useful than "works everywhere."
