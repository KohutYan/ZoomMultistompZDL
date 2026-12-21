# Roadmap — MultiStomp Editor (Fork v2)

> Working board for the `feat/editor-next` redesign & MIDISTOMP v2.0.5 integration.
> MIT License — forked from `themanro/ZoomMultistompZDL` (upstream `repeat98/ZoomMultistompZDL`).

## Done (`feat/editor-next`)
- [x] **Dynamic MIDISTOMP v2.0.5 DSP Budget** (`Auto: 228 / 300`, manual `384` for 408 MHz OC)
- [x] **Patch Bank Filter + Quick Effect Search** (`⌕` button & `/` shortcut)
- [x] **Undo / Redo** (`Cmd+Z` / `Cmd+Shift+Z`, up to 40 steps)
- [x] **1-Click URL Patch Sharing** (`#patch=<base64url>`, auto-loads offline)
- [x] **PWA Offline Support** (`manifest.json`, `icon.svg`, `sw.js`)

## Phase 1 — Shell, Layout & Themes (No Pedal Needed)
- [x] **[S · 1–2h]** Pedal Color Themes (`MS-70CDR` blue, `MS-50G` silver, `MS-60B` crimson, `Dark` + Auto by `PEDAL_ID`)
- [x] **[M · 3–4h]** Top Preset Selector (`[◀] 05 · Name [▼] [▶]`) + 50-Patch Popover + Live BPM / Tap Pill
- [x] **[M · 3–4h]** Left Effects Browser Sidebar (search, categories, Favorites, drag-to-chain)
- [x] **[L · 1–1.5d]** LCD Signal Chain (1-bit B&W, pixel font) + Spacious Bottom Slot Inspector + Floating Toast + Offline Demo Patch
- [x] **[S · 1–2h]** Settings Cleanup (click DSP meter for budget, move `Param probe` / `Bounce ms` / `MIDI log` to Developer tab)

## Phase 2 — Guitarist Workflow Essentials
- [ ] **[S · 2–3h]** Favorite Blocks + Copy/Paste Slot (reusable dialed-in effect blocks in `localStorage`)
- [ ] **[S · 2–3h]** Stereo / Mono Summing Badges (`ST` / `M`) on chain blocks & browser items
- [ ] **[S · 2–3h]** Drop Anything (window drag-and-drop for `.syx/.70cdr/.50g/.60b`, `.zdl`, `.nam`, `.wav`)
- [ ] **[M · 3–4h]** Shoegaze / Chain Randomizer (`🎲 Dice`, vibes, per-slot `🔒` Lock, DSP-safe, Undoable)
- [ ] **[S · 2–3h]** Visual Patch Diff (compare two patches or current patch vs backup `.syx`)

## Phase 3 — Deep MIDISTOMP v2.0.5 Integration (Hardware Verified)
- [x] **[M · 4–6h]** MIDISTOMP Split / Parallel Routing (`Pre → Bus A / Bus B → Post`) inside the Signal Chain
- [ ] **[S · 2h]** Built-in Browser MIDI Clock (`▶ Clock`, `0xF8` + `0xFA`/`0xFC` from top-bar BPM)
- [ ] **[L · 1–2d]** Native MIDISTOMP Perform Mode Editor (`SysEx 04` / `05` read/write for 208-byte `PRF3` entries)

## Phase 4 — Ecosystem & Platform
- [ ] **[L · 1–1.5d]** Effects Shop (cards with "Inspired by", DSP cost, `ST`/`M`, Dry/Wet audio previews) + Custom Packs JSON Registry
- [ ] **[M · 3–4h]** Missing ZDL Detector (Patch Health Check + 1-click install from Shop)
- [ ] **[L · 1–1.5d]** Dynamic NAM / CabIR Zero-Collision ID Allocator (read truth from pedal `.ZDL`s, auto-pick free `fxid`)

## Backlog / Later
- [ ] **[S · 2–3h]** Perform Mode 1-Click Templates (*Auto-Swell*, *Momentary Glitch*, *Bar-Synced On/Off*, *Bus Crossfade*)
- [ ] **[M · 3–4h]** Shareable Patch Card (PNG export with LCD chain, knob values, and `#patch=` QR code)
- [ ] **[S · 2–3h]** Integrated 1-bit Cover Art Painter (wire `cover_editor.html` into NAM/Cab/Custom ZDL)
- [ ] **[M · 4–5h]** Storage Manager (700-block flash bar + "Unused effects across 50 patches" cleanup)
- [ ] **[M · 3–4h]** Stage / Live Mode (large-type USB/OTG view)
