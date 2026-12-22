const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../editor/core.js");

// A 146-byte patch dump with the header the pedal sends; `tag` makes dumps distinguishable.
function dump(tag = 0, dev = 0x61) {
  const b = new Uint8Array(146);
  b[0] = 0xf0;
  b[1] = 0x52;
  b[2] = 0x00;
  b[3] = dev;
  b[4] = 0x28;
  b[5] = tag & 0x7f;
  b[145] = 0xf7;
  return b;
}
const hexText = (bytes, sep = " ") =>
  new TextEncoder().encode(Array.from(bytes, x => x.toString(16).padStart(2, "0")).join(sep));
const fx = (id = 0, on = 0, ...vals) => [on, id, ...vals, ...Array(9 - vals.length).fill(0)];
const patch = (name, slots, tempo = 120) => ({
  name,
  tempo,
  fx: Array.from({ length: 6 }, (_, i) => slots[i] || fx())
});

test("a .syx patch file is read as its own bytes", () => {
  const list = core.patchesFromBytes(dump(7));
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], Array.from(dump(7)));
});

test("a hex-text patch file (.70cdr) decodes to the same dump as its .syx twin", () => {
  const text = hexText(dump(9));
  assert.equal(text.length, 437); // what the sharing tools write: 146 bytes, space separated
  assert.equal(core.isHexText(text), true);
  assert.deepEqual(core.patchesFromBytes(text), [Array.from(dump(9))]);
  assert.deepEqual(core.patchesFromBytes(hexText(dump(9), "\n")), [Array.from(dump(9))]);
});

test("a raw dump is never mistaken for hex text", () => {
  const b = new Uint8Array(146).fill(0x30); // every byte is the digit "0"
  assert.equal(core.isHexText(b), false);
  assert.equal(core.isHexText(new Uint8Array(0)), false);
});

test("a bank backup yields every patch in order and skips what is not a patch", () => {
  const junk = Uint8Array.from([0xf0, 0x52, 0x00, 0x61, 0x33, 0xf7]);
  const bank = new Uint8Array([...dump(1), ...junk, ...dump(2), 0x00, 0x01, ...dump(3)]);
  assert.deepEqual(
    core.patchesFromBytes(bank).map(p => p[5]),
    [1, 2, 3]
  );
});

test("files that hold no patch give an empty list", () => {
  assert.deepEqual(core.patchesFromBytes(new TextEncoder().encode("hello")), []);
  assert.deepEqual(core.patchesFromBytes(dump(1).slice(0, 100)), []); // cut short: no closing F7
  const wrong = dump(1);
  wrong[4] = 0x29;
  assert.deepEqual(core.patchesFromBytes(wrong), []);
});

test("dropped files are sorted by kind, case ignored, unknown ones reported", () => {
  const names = ["a.SYX", "x.pdf", "fx.ZDL", "amp.nam", "ir.WAV", "b.70cdr", "c.50g", "d.60b", "two.zdl"];
  const { groups, unknown } = core.classifyFiles(names);
  assert.deepEqual(
    groups.map(g => [g.kind.key, g.indexes]),
    [
      ["patch", [0, 5, 6, 7]],
      ["zdl", [2, 8]],
      ["nam", [3]],
      ["cab", [4]]
    ]
  );
  assert.deepEqual(unknown, [1]);
});

test("each kind names the import it goes to", () => {
  const by = Object.fromEntries(core.DROP_KINDS.map(k => [k.key, [k.input, k.tab]]));
  assert.deepEqual(by, {
    patch: ["impsyx", "grid"],
    zdl: ["fxFile", "effects"],
    nam: ["fxNamFile", "nam"],
    cab: ["fxCabFile", "nam"]
  });
});

test("blocks: validity and equality", () => {
  const a = { id: 5, on: 1, values: [1, 2, 3] };
  assert.equal(core.validBlock(a), true);
  for (const bad of [null, {}, { id: 0, values: [] }, { id: 5 }, { id: "5", values: [] }])
    assert.equal(core.validBlock(bad), false);
  assert.equal(core.sameBlock(a, { id: 5, on: true, values: [1, 2, 3] }), true);
  assert.equal(core.sameBlock(a, { id: 5, on: 0, values: [1, 2, 3] }), false);
  assert.equal(core.sameBlock(a, { id: 5, on: 1, values: [1, 2, 4] }), false);
  assert.equal(core.sameBlock(a, { id: 6, on: 1, values: [1, 2, 3] }), false);
  assert.equal(core.sameBlock(a, null), false);
});

test("clonePatch copies deeply", () => {
  const p = patch("A", [fx(3, 1, 10)]);
  const c = core.clonePatch(p);
  c.fx[0][2] = 99;
  c.name = "B";
  assert.equal(p.fx[0][2], 10);
  assert.equal(p.name, "A");
  assert.equal(core.clonePatch(null), null);
});

test("uniqueNameIndex finds one match and refuses none or several", () => {
  assert.equal(core.uniqueNameIndex("Roland SPC", ["Empty", "Roland SPC ", "Empty"]), 1);
  assert.equal(core.uniqueNameIndex("Empty", ["Empty", "Roland SPC", "Empty"]), -1);
  assert.equal(core.uniqueNameIndex("Nope", ["Empty"]), -1);
  assert.equal(core.uniqueNameIndex("  ", ["", null]), -1);
});

const EFFECTS = {
  10: {
    name: "Cho",
    params: [
      { name: "Depth", max: 100 },
      { name: "Rate", max: 50 },
      {
        name: "Mode",
        max: 2,
        choices: [
          { label: "Mono", from: 0, to: 0 },
          { label: "Wide", from: 1, to: 2 }
        ]
      }
    ]
  },
  20: { name: "Dly", params: [{ name: "Time", max: 200, fmt: "ms" }] }
};
const deps = {
  effectOf: id => EFFECTS[id] || null,
  formatKnobVal: (v, disp, fmt) => (fmt === "ms" ? v + " ms" : String(v))
};

test("identical patches differ in nothing", () => {
  const p = patch("A", [fx(10, 1, 80, 30, 0)]);
  const d = core.diffPatches(p, core.clonePatch(p), deps);
  assert.equal(d.slots, 0);
  assert.equal(d.knobs, 0);
  assert.deepEqual(d.meta, []);
  assert.deepEqual(
    d.rows.map(r => r.kind),
    ["same", "empty", "empty", "empty", "empty", "empty"]
  );
  assert.equal(core.diffSummary(d), "Identical: same effects, same settings.");
});

test("every kind of slot change is told apart", () => {
  const a = patch("Before", [fx(10, 1, 80, 30, 0), fx(20, 1, 100), fx(10, 1), fx(20, 1), fx()]);
  const b = patch("After", [fx(10, 1, 20, 30, 2), fx(20, 0, 100), fx(20, 1), fx(), fx(10, 1)], 140);
  const d = core.diffPatches(a, b, deps);
  assert.deepEqual(
    d.rows.map(r => r.kind),
    ["changed", "changed", "replaced", "removed", "added", "empty"]
  );
  assert.deepEqual(d.rows[0].changes, [
    { name: "Depth", a: "80", b: "20", pa: 0.8, pb: 0.2 },
    { name: "Mode", a: "Mono", b: "Wide", pa: 0, pb: 1 }
  ]);
  assert.deepEqual(d.rows[1].changes, [{ name: "On / Off", a: "On", b: "Off" }]);
  assert.deepEqual([d.rows[2].a, d.rows[2].b], ["Cho", "Dly"]);
  assert.deepEqual([d.rows[3].a, d.rows[3].b], ["Dly", "Empty"]);
  assert.deepEqual(d.meta, [
    { name: "Name", a: "Before", b: "After" },
    { name: "Tempo", a: "120 BPM", b: "140 BPM" }
  ]);
  assert.equal(d.slots, 5);
  assert.equal(d.knobs, 2);
  assert.equal(core.diffSummary(d), "5 slots differ · 2 knobs · name and tempo");
});

test("summary wording for one slot and one knob", () => {
  const a = patch("A", [fx(20, 1, 10)]),
    b = patch("A", [fx(20, 1, 15)]);
  const d = core.diffPatches(a, b, deps);
  assert.equal(d.rows[0].changes[0].a, "10 ms");
  assert.equal(core.diffSummary(d), "1 slot differs · 1 knob");
});

test("an effect the editor does not know is compared by raw values and shown by its id", () => {
  const a = patch("A", [fx(0x1234, 1, 5)]),
    b = patch("A", [fx(0x1234, 1, 9)]);
  const d = core.diffPatches(a, b, deps);
  assert.equal(d.rows[0].a, "0x1234");
  assert.deepEqual(
    d.rows[0].changes.map(c => [c.name, c.a, c.b]),
    [["p1", "5", "9"]]
  );
});

test("positions for drawing stay within the track", () => {
  const a = patch("A", [fx(10, 1, 0)]),
    b = patch("A", [fx(10, 1, 250)]); // beyond the effect's maximum
  const c = core.diffPatches(a, b, deps).rows[0].changes[0];
  assert.deepEqual([c.pa, c.pb], [0, 1]);
});

test("names that differ only in padding are the same name", () => {
  const d = core.diffPatches(patch("Filter Pad", []), patch("Filter Pad ", []), deps);
  assert.deepEqual(d.meta, []);
});

test("valueText: choice label, formatter, plain number", () => {
  const mode = EFFECTS[10].params[2];
  assert.equal(core.valueText(mode, 2, null), "Wide");
  assert.equal(core.valueText({ name: "T", fmt: "ms" }, 7, deps.formatKnobVal), "7 ms");
  assert.equal(core.valueText({ name: "T" }, 7, null), "7");
  assert.equal(core.valueText(null, 7, deps.formatKnobVal), "7");
});

test("theme: a chosen one wins, else the pedal decides, else MS-70CDR", () => {
  assert.equal(core.resolvePedalTheme("ms60b", 0x61), "ms60b");
  assert.equal(core.resolvePedalTheme("auto", 0x58), "ms50g");
  assert.equal(core.resolvePedalTheme("auto", 0x5f), "ms60b");
  assert.equal(core.resolvePedalTheme("auto", 0x61), "ms70cdr");
  assert.equal(core.resolvePedalTheme("auto", 0), "ms70cdr");
  assert.equal(core.resolvePedalTheme("dark", 0x58), "ms50g");
});

const cats = require("../editor/categories.js");

test("effects are filed under a category the sidebar knows", () => {
  assert.equal(cats.catKeyFor(null), null);
  assert.equal(cats.catKeyFor({ category: "Delay" }), "Delay");
  assert.equal(cats.catKeyFor({ category: "Delay", _custom: true }), "Custom");
  assert.equal(cats.catKeyFor({ category: "Delay", namSlot: 3 }), "Amp"); // a capture is an amp whatever else it says
  assert.equal(cats.catKeyFor({ category: "Pedal" }), "Amp");
  assert.equal(cats.catKeyFor({ category: "Something new" }), "SFX");
  for (const [key, meta] of Object.entries(cats.CAT_META)) {
    assert.ok(meta.label && /^var\(--cat-/.test(meta.color) && meta.svg.startsWith("<"), key);
  }
  assert.match(cats.svgIcon('<path d="M0 0"/>'), /^<svg viewBox="0 0 24 24" aria-hidden="true"><path/);
});
