# PERFORM editor

MIDISTOMP's PERFORM mode gives each of the pedal's controls one target and a few timed moves, and keeps
them per patch. The editor reads that entry, shows it as a form and writes it back. Code:
`tools/editor/perform.js` (the panel and the exchange with the pedal) and `tools/editor/core.js` (the
format, with tests in `tools/tests/editor_core.test.cjs`).

## Where it is

An optional block of the Grid page, under the slot inspector: one folded row, "Perform". The row is there
only while a pedal is connected whose firmware answers MIDISTOMP's hello with the PERFORM feature; with no
pedal, Zoom's own firmware or a MIDISTOMP without PERFORM there is no row at all. Opening it reads the
entry of the patch the pedal is on and shows the pedal's own Perform screen, with the selected control's
target and moves below.

The pedal's patch number is unknown whenever its buffer has unsaved edits. The editor then takes the one
stored patch with the same name.

## Sources

The format and the messages are MIDISTOMP's, from
[matujuice/zoom-ms-midistomp](https://github.com/matujuice/zoom-ms-midistomp):

- `docs/dev/record-50-51-layout.md`: record 50, the MIXER and PERFORM entries, the patch key
- `docs/dev/modwerk-research.md`: the SysEx commands
- `asm/perform/perform.h`, `asm/perform/perform_store.c`: the entry as the firmware holds it
- `docs/user-guide.md`, section 5 and the CC chart: what the settings mean

If this file and those ever disagree, those win. What follows is our summary.

## The messages

MIDISTOMP answers SysEx under the non-commercial id `7D` with the tag `MST`. Every data byte is 7-bit;
wider data is packed in groups of seven bytes led by a byte of their top bits (the first byte's in bit 6).
The pedal echoes the nonce, so a reply can be matched to its request.

| Command | Request | Reply |
|---|---|---|
| Hello | `F0 7D 4D 53 54 01 nonce F7` | `41` version (major, minor, patch), then `42` feature bits and state |
| MIXER read | `… 02 nonce n F7` | `43 nonce n` + the 16-byte entry, packed to 19 |
| PERFORM read | `… 04 nonce n k F7` | `45 nonce n k ok` + 14 bytes, packed to 16 |
| PERFORM write | `… 05 nonce n k` + 16 packed bytes | `46 nonce n k status`, 0 = written |

`n` is the patch, 0 to 49. A PERFORM entry is 208 bytes and travels in fifteen chunks `k` of fourteen
bytes; the last holds bytes 196 to 207 and two zeros. Chunks 0 to 13 change the pedal's memory only.
**Chunk 14 saves record 50 to flash.**

## The entry

| Offset | Size | What |
|---|---|---|
| 0 | 1 | Cycle in bars, 1 to 32; 0 = none |
| 1 | 7 | Target of each control: knob 1, 2, 3, cursor ◄ ▼ ►, footswitch |
| 8 | 6 | Target of each looper event: rec start, rec end, play, stop, delete, loop start |
| 14 | 1 | Looper events on |
| 15 | 1 | `A5` = valid. The pedal ignores an entry without it |
| 16 | 168 | Moves: 7 controls × 6 moves × 4 bytes |
| 184 | 24 | Looper moves: 6 × 4 bytes |

A control's six moves, in order: turn-follow (knobs only), press-action, press-follow, hold-action,
hold-release, hold-follow.

A target is a MIDI CC as the pedal's own chart reads it: `14 + 10·slot` is an effect's on/off and the nine
after it its knobs, 85 to 101 are the routing controls. `80 + slot` (hex) is the footswitch of the looper
in that slot, `FF` is none.

A move is one 32-bit word, little-endian: bits 0 to 15 the value in the target's own units, 16 to 20 NEXT
(when it lands: now, 1/2/4/8 beats, 1 to 32 bars; 31 = the move is unused), 21 to 24 LAG (how long it takes
to get there), 25 EVEN.

## Templates

A control with no target offers four ready-made assignments (`performTemplates` in `core.js`). They only
fill in the form; the pedal is not touched until Write.

| Template | Target | Moves |
|---|---|---|
| Swell | a mix, echo or level knob with room to rise | press: to 100 over a bar; two bars after the press, back over a bar |
| Momentary | on/off of an effect | hold: on, release: off. On the footswitch no moves: the firmware does this itself |
| Bar on / off | on/off of an effect | press: on at the next bar, off two bars later |
| Bus crossfade | MIX XFade; Parallel or Split only | press: to bus B over a bar, hold: back to A |

The effect is the first one that is off, else the last in the chain. A press sets a fixed value and cannot
toggle. Swell never raises feedback or gain.

## Whose entry it is

An entry has no key of its own. Entry `n` belongs to the patch whose key is in MIXER entry `n`: an FNV-1a
hash of the patch's six effect ids and its name. So renaming a patch, or changing, adding, removing or
reordering its effects, orphans its PERFORM. Knob values and on/off are not in the key.

## What writing does, and what guards it

The pedal loads a patch's PERFORM only when that patch is selected, and its STORE saves the PERFORM it has
in memory over the entry. The entry therefore has to be written while another patch plays. Writing:

1. refuses unless the pedal is on the patch the form was read from;
2. refuses unless the edit buffer matches the stored patch, since switching patches drops unsaved edits;
3. refuses unless MIXER entry `n` carries this patch's key, since the pedal would not find the entry
   otherwise (store the patch on the pedal once, then write);
4. asks for confirmation;
5. switches to the next patch, sends chunks 0 to 13, reads them back and compares;
6. if anything is off, sends the old entry back and saves nothing;
7. only then sends chunk 14, which saves, returns to the patch and reads the entry back once more.

The editor never writes a MIXER entry (command 03) and never touches record 50 any other way.

## Checked

- The format and the packing: unit tests, including an empty entry exactly as a pedal returned it.
- On an MS-70CDR with MIDISTOMP 2.0.5 (2026-12-22), read-only: hello, the patch key against the pedal's
  own MIXER entries, and all fifty PERFORM entries read and re-encoded byte for byte.
- Reading through the block on that pedal: no row before connecting, the row after the hello, and opening
  it sent fifteen reads and nothing else. The patch was found by its name, its number being unknown.
- The whole write sequence against a stand-in pedal in the browser.

- A write on that pedal (2026-12-22): a test entry (one target, two moves, a cycle) sent to patch 50's
  entry while the pedal played another patch. All fourteen memory chunks were accepted and read back
  equal, the saving chunk was confirmed, and the entry read back byte for byte. The empty entry was then
  written back the same way. Afterwards all fifty entries were as before, and the pedal's edit buffer,
  which held unsaved edits, was untouched throughout.

- The panel's own write on that pedal (2026-12-22): on patch 50, a target and a cycle were set in the
  form and written. The panel checked the patch key, read the old entry, switched to the next patch,
  sent fourteen chunks, compared, sent the saving one and came back. A separate read showed the entry in
  use; Clear and a second write emptied it, and all fifty entries were as before.
- The pedal acting on an entry (2026-12-22): Knob 1 on FX1 Mode with a press action of 90, written to
  patch 05 through the panel and left there. In Perform mode the pedal did what the entry says.

**Not yet done on a real pedal:**

- The templates: their moves follow the user guide and have not been played.
- An entry made on the pedal itself: none at hand had a PERFORM in use.
