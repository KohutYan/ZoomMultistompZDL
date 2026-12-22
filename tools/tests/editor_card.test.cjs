const { test } = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const art = require("../editor/cardart.js");

const hash = m => zlib.crc32(m.map(r => r.map(v => (v ? 1 : 0)).join("")).join("\n")).toString(16);
const knob = (name, part = 0.5) => ({ name, text: String(Math.round(part * 100)), part });
const slot = (name, on = true, more = 0) => ({ name, on, more, knobs: [knob("Depth"), knob("Rate"), knob("Mix")] });
const card = (slots, name = "Shoegaze") => ({
  name,
  pedal: "MS-70CDR",
  facts: ["118 BPM"],
  url: "https://example.org/tools/editor.html#patch=" + "A".repeat(195),
  slots
});

test("QR: the size follows the text, and the three corner squares are there", () => {
  // Capacity at level M: 14 bytes in version 1, 287 in version 12
  assert.equal(art.qrMatrix("a".repeat(14)).length, 21);
  assert.equal(art.qrMatrix("a".repeat(15)).length, 25);
  assert.equal(art.qrMatrix("a".repeat(287)).length, 65);
  assert.equal(art.qrMatrix("a".repeat(288)).length, 69);
  assert.throws(() => art.qrMatrix("a".repeat(700)), /Too long/);
  const m = art.qrMatrix("https://example.org/#patch=abc"),
    n = m.length;
  for (const [x, y] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7]
  ])
    for (let i = 0; i < 7; i++) assert.ok(m[y][x + i] && m[y + 6][x + i] && m[y + i][x] && m[y + i][x + 6]);
});

test("QR: codes that a real scanner has read stay as they were", () => {
  // Read back with macOS Vision when written; a changed value needs reading again
  const known = { 14: "73eead89", 60: "b0dbc89d", 150: "7b6b2ce", 265: "1b241f72", 400: "348cc57c", 660: "f3f72ab4" };
  for (const [len, want] of Object.entries(known)) {
    const text = ("https://example.org/#patch=" + "aZ09_-".repeat(200)).slice(0, +len);
    assert.equal(hash(art.qrMatrix(text)), want, len + " bytes");
  }
});

test("the card draws every slot, marks the ones that are off, and escapes names", () => {
  const six = art.cardSvg(card([1, 2, 3, 4, 5, 6].map(i => slot("Fx" + i, i !== 2, i === 3 ? 4 : 0))), "ms60b");
  for (let i = 1; i <= 6; i++) assert.ok(six.includes(`>Fx${i}<`));
  assert.ok(six.includes(">off<") && six.includes(">+4 more<") && six.includes("#bd3a45"));
  assert.ok(art.cardSvg(card([slot("A&B<x>")], 'Q"<'), "ms50g").includes("A&amp;B&lt;x&gt;"));
  assert.ok(art.cardSvg(card([]), "no such look").includes(">Empty<"));
  // Six rows stay above the QR code
  const rows = [...six.matchAll(/<text x="316" y="([\d.]+)"/g)].map(m => +m[1]);
  assert.ok(Math.max(...rows) < 480 - 20 - 136 - 8, String(Math.max(...rows)));
});

test("a patch put into a PNG comes back byte for byte, and other pictures give none", () => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]),
      out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  const plain = new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", head),
      chunk("IDAT", zlib.deflateSync(Buffer.from([0, 0]))),
      chunk("IEND", Buffer.alloc(0))
    ])
  );
  const patch = Uint8Array.from({ length: 146 }, (_, i) => (i * 37) & 255);
  const full = art.pngWithPatch(plain, patch);
  assert.deepEqual([...art.patchFromPng(full)], [...patch]);
  // The added chunk is well formed: length, type, data, checksum
  const at = Buffer.from(full).indexOf("tEXt"),
    len = Buffer.from(full).readUInt32BE(at - 4);
  assert.equal(Buffer.from(full).readUInt32BE(at + 4 + len), zlib.crc32(full.subarray(at, at + 4 + len)));
  assert.equal(art.patchFromPng(plain), null);
  assert.equal(art.patchFromPng(full.subarray(0, at + 40)), null);
  assert.equal(art.patchFromPng(new Uint8Array(50)), null);
  assert.throws(() => art.pngWithPatch(new Uint8Array(50), patch), /Not a PNG/);
});
