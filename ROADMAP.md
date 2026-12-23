# Roadmap — MultiStomp Editor (Fork v2)

> Working board for the MultiStomp Studio redesign & MIDISTOMP v2.0.5 integration.
> MIT License — forked from `themanro/ZoomMultistompZDL` (upstream `repeat98/ZoomMultistompZDL`).
> Cards live on the [MultiStomp Studio project](https://github.com/users/KohutYan/projects/1); this file is the same list with detail.

## Done (`feat/editor-next`)
- [x] **Dynamic MIDISTOMP v2.0.5 DSP Budget** (`Auto: 228 / 300`, manual `384` for 408 MHz OC)
- [x] **Patch Bank Filter + Quick Effect Search** (`⌕` button & `/` shortcut)
- [x] **Undo / Redo** (`Cmd+Z` / `Cmd+Shift+Z`, up to 40 steps)
- [x] **1-Click URL Patch Sharing** (`#patch=<base64url>`, auto-loads offline)
- [x] **PWA Offline Support** (`manifest.json`, `icon.svg`, `sw.js`)

## Phase 1 — Shell, Layout & Themes — done (`feat/p1-cortex-layout`)
- [x] **[S · 1–2h]** Pedal Color Themes: the app is dressed as the pedal itself (`MS-70CDR` blue enamel, `MS-50G` silver, `MS-60B` crimson; enamel body, rubber controls, LCD). No generic Dark theme. Auto by `PEDAL_ID`, picked with three mini pedals in the top bar
- [x] **[M · 3–4h]** Top Preset Selector (`[◀] 05 · Name [▼] [▶]`) + 50-Patch Popover + BPM / Tap in the status bar
- [x] **[M · 3–4h]** Left Effects Browser Sidebar (search, collapsible category tree, drag-to-chain, installed effects listed first once the pedal is read)
- [x] **[L · 1–1.5d]** LCD Signal Chain (one-ink screen in a bezel, selected block inverts) + Slot Inspector with fader rows and a status strip (category, On pedal, DSP share) + Offline Demo Patch
- [x] **[S · 1–2h]** Settings Cleanup (click DSP meter for budget, move `Param probe` / `Bounce ms` / `MIDI log` to Developer tab)

Also landed with Phase 1:
- [x] **Quick reconnect after a reload** (snapshot of the last full read; 0.5 s instead of ~12 s, the pedal stays silent)
- [x] **Live style reload on localhost** (edits to `editor.html` styles apply without dropping the MIDI connection)

### Phase 1 follow-ups
- [x] **Hardware check** on an MS-70CDR with MIDISTOMP 2.0.5 (2026-12-22), with outgoing MIDI captured so nothing was written to the pedal: faders emit the same parameter messages as the knobs (keys and drag), Split sends the expected mode CC with stereo input and refuses in mono, modulation jacks sit in their own column and cables end on them, the On pedal list matches the pedal's own file list
- [x] **Patches / Effects / NAM-Cab tabs** in the pedal themes (My Library as a card with a section label, styled file pickers, TONE3000 marks sized as marks)
- [x] **Narrow screens**: two-row top bar below 900 px, drawer with a backdrop that closes on an outside tap or after picking an effect, one-column inspector and a status bar that fits at 375 px
- [x] **Inspector decisions** (2026-12-22): the scrollable fader list stays; the mouse wheel only scrolls the list and never changes a fader; modulation range on the track moved to the backlog as a proposal
- [x] **Keyboard access** to chain nodes, IN/OUT and ROUTE/MIX: Tab reaches each node, Enter or Space does what a click does, the arrow keys step along the chain, and the focus stays on the node through the redraw
- [x] Effect preview is blank until the first click: not a fault of the editor. It could not be reproduced in a browser window that is on screen; the preview is drawn on the browser's animation frames, which do not run while the page is not being painted (a background tab, the hidden preview pane where it was seen)
- [x] Faint effect preview on the grey LCD: the animations' pale tone was always mixed toward white, which is right for light ink on a dark screen and nearly invisible for dark ink on grey. It now moves away from the screen either way
- [ ] Not yet heard on real hardware: the values a fader sends were compared byte for byte, not listened to

### Shell refactor (2026-12-22)
- [x] `editor.html` split into `tools/editor/` (styles, pure logic with tests, one doorway to the engine, a part per feature); ESLint and Prettier for those files. No behavior change. See [docs/EDITOR-SHELL.md](docs/EDITOR-SHELL.md)

### Undo fixes (2026-12-22)
- [x] History is one patch's: emptied on a program change either way and on connect (it could write the previous patch over the current one)
- [x] Undo / Redo send the values to the running effects, not only the patch
- [x] A preset is one undo step; importing, pasting or loading a patch over the buffer, and Repair, can be undone
- [x] "Unsaved changes" compares the buffer with the stored patch instead of trusting a flag
- [ ] Not heard on real hardware: that the sound follows Undo is known from the messages sent, not by ear

## Phase 2 — Guitarist Workflow Essentials
- [x] **[S · 2–3h]** Favorite Blocks + Copy/Paste Slot: Copy / Paste / Favorite in the slot header (⌘C / ⌘V on the selected slot), a Favorites group at the top of the effects list (click or drag onto a slot), kept in `localStorage`. Checked offline and on an MS-70CDR with MIDISTOMP 2.0.5 (2026-12-22): the pedal's own dump read back the pasted effect and all nine values; nothing was stored
- [ ] **[S · 2–3h]** Stereo / Mono Summing Badges (`ST` / `M`) on chain blocks & browser items — blocked: `effects_db.json` has no stereo/mono field yet
- [x] **[S · 2–3h]** Drop Anything: a file dropped anywhere on the window goes to the import that handles it. A patch (`.syx/.70cdr/.50g/.60b`) loads at once; `.zdl`, `.nam` and `.wav` are chosen on their page, where Install still has to be pressed. The patch-sharing formats hold the dump as hex text, which Import now reads too. Checked in the browser with real files (a `.syx` and its `.70cdr` twin load the same patch, a `.ZDL`, a cabinet IR, an A2 capture that the NAM page accepts and one it refuses); not checked: a `.50g` / `.60b` file, and a drop with a pedal connected
- [x] **[M · 3–4h]** Chain Randomizer: a dice in the chain's head rolls a chain in one of four vibes (Shoegaze, Ambient, Lo-Fi, Chaos), each a recipe of what kind of effect goes in which slot, with a 30% chance that a slot stays empty (never fewer than two effects). A lock on a node keeps that slot; the roll uses only effects on the pedal, stays under 90% of the DSP budget and is one undo step. Checked on an MS-70CDR: the pedal read back the rolled chain exactly. Not judged by ear: whether the recipes sound good is for a player to say
- [x] **[S · 2–3h]** Visual Patch Diff: Compare in the patch row (and a click on "Unsaved changes") puts two patches side by side, slot by slot, with each changed knob drawn on one track as where it was and where it is. Sources: the patch being edited, the one stored under its number, the pedal's bank, the browser library, and files added or dropped onto the dialog (a patch or a bank backup). Read-only. Checked offline with a real bank backup and a `.70cdr`, and with an MS-70CDR connected: the stored patch and all 50 bank patches are offered

## Phase 3 — Deep MIDISTOMP v2.0.5 Integration (Hardware Verified)
- [x] **[M · 4–6h]** MIDISTOMP Split / Parallel Routing (`Pre → Bus A / Bus B → Post`) inside the Signal Chain
- [x] **[S · 2h]** Built-in Browser MIDI Clock: the Clock button in the status bar sends Start, 24 ticks a beat at the patch tempo, then Stop; offered only with MIDISTOMP. Ticks are queued ahead with their due times from a worker-driven timer, so the beat holds in a background tab. Checked on an MS-70CDR with MIDISTOMP 2.0.5: 139 of 139 tick gaps exact at 120 BPM, and a patch read worked while the clock ran. Not checked: that the pedal's tempo-synced effects actually lock to it, which needs eyes or ears on the pedal
- [x] **[L · 1–2d]** Native MIDISTOMP Perform Mode Editor: an optional block under the slot inspector, folded into one row and there only while the connected pedal's firmware reports PERFORM. It shows the pedal's own Perform screen (three knob columns, the cursor keys and footswitch as softkeys) and, below it, the selected control's target and timed moves. Read from the pedal works and is checked on an MS-70CDR (all fifty entries read and re-encoded byte for byte). A write was tried on that pedal too: a test entry went to patch 50's slot and read back byte for byte, then the empty entry was restored. The panel's own write, with its patch switch, was then checked on the pedal, and an entry written through it (Knob 1 on an effect's parameter, a press action) worked in the pedal's Perform mode. See [docs/PERFORM-EDITOR.md](docs/PERFORM-EDITOR.md)

## Phase 4 — Ecosystem & Platform
- [x] **[L · 1–1.5d]** Effects Shop (cards with "Inspired by", DSP cost, `ST`/`M`, Dry/Wet audio previews) + Custom Packs JSON Registry: the Effects page opens with an effect library, one card per effect in `dist/` (52): the effect's live animation in the theme's screen colours (the same scene the slot inspector draws), description, what it is modelled on where the description names it, DSP cost, knobs, whether the connected pedal holds it, and Install when it does not. Eleven have a sound sample with a Dry / Wet switch (the renders already in `previews/audio/`, fetched only on Play, and labelled as renders, not pedal recordings). Search, group and "not on the pedal" filters. The cards are `tools/shop.json`, generated by `build/make_shop.py` from the words in `build/make_effects_page.py`, `effects_db.json`, `dist/index.json` and the packs in `tools/packs.json` (this project's and Matujuice's). Not done: `ST`/`M` (no data), samples for the other 41, packs from a URL (left out on purpose: it would install other people's binaries from the internet). Install from a card was checked against a stand-in pedal only; it is the same engine call the missing-effect notice uses, which was run on an MS-70CDR
- [x] **[M · 3–4h]** Missing ZDL Detector (Patch Health Check + 1-click install): Once the pedal's effects are read, a slot whose effect the pedal lacks is marked on the chain and a notice under it names the effect and slot, and the other patches of the bank in the same state. This project's effects install from `dist/` in one click (asked once, each written and read back, then a power-cycle); Zoom's own point to the updater in the Effects tab. Checked against a stand-in pedal in the browser, and read-only on an MS-70CDR, where nothing was missing and nothing was reported. The install was then run on that pedal (2026-12-22): Hydra, unused by its patches, was removed, the notice offered it, one click put it back, and the file and the pedal's effect list read back byte for byte as before. Not done: an effect of the patch being played (the test used a patch held only in the editor), and hearing the effect after the power-cycle
- [x] **[L · 1–1.5d]** Dynamic NAM / CabIR Zero-Collision ID Allocator (read truth from pedal `.ZDL`s, auto-pick free `fxid`): the choice was already in the engine (`fsNewSlots`, from upstream: every effect ID on the pedal is read at install and a slot whose ID another effect has is passed over, with a test). Added here: the choice is shown before anything is written. Under the NAM and cab forms a line names the slot and effect ID a new one will get, how many slots are free, and which slots were passed over and for which file. Checked against a stand-in file list in the browser; not on a pedal

## Backlog / Later
- [x] **Patches page rebuilt** (2026-12-22, not on the original plan): the tab now shows the pedal's fifty patches on the left and the browser library on the right, with dragging between them. Each row shows the patch's effects as dots in their categories' colours and its DSP share; actions have names and tooltips instead of symbols. Every action is the engine's own. Checked against a stand-in bank in the browser; not on a pedal
- [x] **[S · 2–3h]** Perform Mode 1-Click Templates: a control with no target offers *Swell*, *Momentary*, *Bar on / off* and *Bus crossfade*, chosen for the patch's own effects. Not yet played on a pedal
- [x] **[M · 3–4h]** Shareable Patch Card: Share > Make a picture draws the pedal in the chosen look, each effect with its first three knobs, and a QR code of the `#patch=` link (own encoder, `cardart.js`). The PNG also holds the patch, so dropped on the editor it opens. The code leads to the fork's public page, which has to be switched on
- [ ] **[S · 2–3h]** Integrated 1-bit Cover Art Painter (wire `cover_editor.html` into NAM/Cab/Custom ZDL)
- [x] **[M · 4–5h]** Storage Manager (700-block flash bar + "Unused effects across 50 patches" cleanup): the Effects page has two views, Library and On the pedal. The second shows blocks and files used and every effect with its size and the patches that hold it; Unused, Custom and Zoom filters; several removed at once (the effect list is written once). Update and Remove for this project's effects are on the library's cards. Other makers' effects are listed but not removable here, as before. Checked against a stand-in file list; not run on a pedal
- [x] **[M · 3–4h]** Stage / Live Mode: one full screen for playing, opened from the row above the chain (on a phone, from "…"): the patch's name and the next one, six large switches, tap tempo, tuner, previous and next. Changing patch there asks nothing and drops what was switched on stage; edits brought in from the editor are named at the top until then. Presses while the pedal is busy are kept, empty patches are passed over, and arrows, Page Up / Down, 1–6 and T work for page turners and keyboards. No iPad: its browsers have no MIDI. Checked against a stand-in pedal and on an MS-70CDR
- [ ] **[S · 2–3h]** Modulation Range on the Fader Track — proposal, not urgent (draw the span a connected LFO / envelope moves the value across; today only the lit jack shows it)
