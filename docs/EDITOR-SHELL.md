# The editor shell

`tools/editor.html` is the shell around the engine in `tools/patch_editor.html`. The engine owns MIDI, the
patch model and its own markup; the shell loads it unchanged and arranges it into the workspace. The shell is
plain scripts with no build step. For a map of the whole repository (engine internals, browser NAM/Cab
compilers, and the TI C674x `.ZDL` toolchain), see [ARCHITECTURE.md](ARCHITECTURE.md).

## Layout

| File | What it holds |
|---|---|
| `tools/editor.html` | The page frame's markup and a short loader (`SHELL_MODULES`) |
| `tools/editor/editor.css` | Every style of the shell: tokens, the three pedal themes, components |
| `tools/editor/core.js` | Logic that needs no page: patch files, file kinds, blocks, patch diff, randomizer, PERFORM codec, theme & start rules |
| `tools/editor/categories.js` | Effect categories: label, color token, icon, and which effect goes where |
| `tools/editor/engine.js` | The one doorway to the engine: every engine variable and function the shell uses |
| `tools/editor/layout.js` | Top bar, tabs, patch row, bank dialog, status bar |
| `tools/editor/drop.js` | Drop Anything |
| `tools/editor/diff.js` | Visual Patch Diff |
| `tools/editor/blocks.js` | Copy / paste of a slot, Favorites |
| `tools/editor/stereo.js` | Stereo and mono badges from `tools/stereo.json` |
| `tools/editor/routing.js` | MIDISTOMP routing values and their offline stand-in |
| `tools/editor/inspector.js` | Slot inspector, 6-Grid view, routing node inspector |
| `tools/editor/chain.js` | The signal chain on the LCD |
| `tools/editor/fxbrowser.js` | The effects list in the sidebar |
| `tools/editor/randomizer.js` | Chain Randomizer: the dice, the vibes, the slot locks |
| `tools/editor/clock.js` | MIDI clock from the browser, at the patch tempo |
| `tools/editor/perform.js` | PERFORM editor for MIDISTOMP: read, edit, write, templates ([PERFORM-EDITOR.md](PERFORM-EDITOR.md)) |
| `tools/editor/health.js` | Missing-effect notice on the chain and across the bank, with one button to install them from `dist/`, the kept Zoom updater or an added `.ZDL` |
| `tools/editor/shop.js` | Effects > Library: cards from `tools/shop.json`, dry/wet audio previews, install/update/remove |
| `tools/editor/storage.js` | Effects > On the pedal: flash usage, patch references per effect, batch remove, file backup/restore |
| `tools/editor/patches.js` | Patches page: the pedal's 50 slots beside the browser library, with drag-and-drop between them |
| `tools/editor/cardart.js` | QR encoder, SVG pedal/card renderer, and PNG patch byte embedding/extraction |
| `tools/editor/patchcard.js` | Share > Make a picture dialog around `cardart.js` |
| `tools/editor/stage.js` | Stage mode: full-screen live view with six switches, tap tempo, and keyboard / page-turner support |
| `tools/editor/start.js` | Start prompt (Connect vs Try the demo) and unplug / auto-resume handling |
| `tools/editor/painter.js` | 1-bit pedal-screen picture painter and image ditherer for NAM captures, cabinets and this project's effects |
| `tools/editor/mobile.js` | Phone layout (`<= 640px`): bottom navigation and `"…"` action sheet |
| `tools/editor/modulation.js` | The modulation panel in the theme's colors and live modulation range frames on faders |
| `tools/editor/theme.js` | Pedal color themes (`MS-70CDR`, `MS-50G`, `MS-60B`, Auto) |
| `tools/editor/main.js` | Runs the parts in order and wires them to the engine's events |
| `tools/editor/dev.js` | Localhost only: reloads the stylesheet when it changes and warns when the dev server stops |

The loader in `editor.html` lists the scripts in `SHELL_MODULES`; `tools/sw.js` caches the same files for
offline use. A test keeps the list, the folder and the cache in step.

## How the parts fit

Each part is a function registered on `EditorShell.parts` and called once with a shared object, `S`. `S`
carries what more than one part needs: the frame's elements, each part's entry points, and which slot or
routing node is selected. A part reads another part's function from `S` at the moment it calls it, so the
order the parts load in does not matter for calls made later.

The shell reads the engine only through `EditorEngine` (`engine.js`). A name the engine does not define reads
as `undefined`, so a part can ask `if (E.patch)` or `if (E.mstOn)` without a guard. To use something new from
the engine, add it there.

`patch_editor.html` comes from upstream. Keep changes to it small and additive, or merges from upstream turn
into conflicts.

## Checks

```bash
npm install
```

```bash
npm test
```

```bash
npm run lint
```

```bash
npm run format
```

`npm test` runs the node suites in `tools/tests`. `editor_core.test.cjs` covers `core.js` and `categories.js`.

The page itself is covered by `tools/tests/editor_shell.smoke.mjs`, which runs in the browser. Serve the
repository, open `tools/editor.html` with no pedal connected, and in the console run:

```js
(await import("./tests/editor_shell.smoke.mjs?" + Date.now())).default()
```

It returns `{pass, fail, failed}`. The same file exports `styleSnapshot()` and `styleDiff()`: take a snapshot
before a stylesheet change and compare after it, to restyle without changing how anything looks.

For the signal chain there is `chainSnapshot()` with `chainDiff()`: a fixed walk through serial, parallel and
split that records the chain's markup, wires and scroll position after each step. Record it on a fresh page
load before a change to `chain.js` and again after.
