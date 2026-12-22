/* The patch card's picture, without the page: a QR code, the pedal drawn as SVG with the patch's settings
   beside it, and the patch's own bytes kept inside the PNG so that the picture opens as a patch. */
(function (root) {
  "use strict";

  /* ---------- QR code: bytes, error correction M, versions 1 to 20 (ISO/IEC 18004) ---------- */

  const ECC_LEN = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
  const ECC_BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const align = Math.floor(ver / 7) + 2;
      n -= (25 * align - 10) * align - 55;
      if (ver >= 7) n -= 36;
    }
    return n;
  }
  const dataLength = ver => Math.floor(rawModules(ver) / 8) - ECC_LEN[ver - 1] * ECC_BLOCKS[ver - 1];

  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function eccDivisor(degree) {
    const out = new Array(degree).fill(0);
    out[degree - 1] = 1;
    let r = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) {
        out[j] = gfMul(out[j], r);
        if (j + 1 < degree) out[j] ^= out[j + 1];
      }
      r = gfMul(r, 2);
    }
    return out;
  }
  function eccOf(data, div) {
    const out = div.map(() => 0);
    for (const b of data) {
      const f = b ^ out.shift();
      out.push(0);
      div.forEach((c, i) => (out[i] ^= gfMul(c, f)));
    }
    return out;
  }

  function codewords(bytes, ver) {
    const room = dataLength(ver),
      bits = [];
    const put = (v, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
    };
    put(4, 4); // byte mode
    put(bytes.length, ver < 10 ? 8 : 16);
    for (const b of bytes) put(b, 8);
    put(0, Math.min(4, room * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);

    // Split into blocks, each with its own correction bytes, then interleave them
    const blocks = ECC_BLOCKS[ver - 1],
      ecc = ECC_LEN[ver - 1],
      raw = Math.floor(rawModules(ver) / 8),
      shorts = blocks - (raw % blocks),
      shortLen = Math.floor(raw / blocks) - ecc,
      div = eccDivisor(ecc),
      parts = [];
    for (let i = 0, k = 0; i < blocks; i++) {
      const d = data.slice(k, k + shortLen + (i < shorts ? 0 : 1));
      k += d.length;
      parts.push({ d, e: eccOf(d, div) });
    }
    const out = [];
    for (let i = 0; i <= shortLen; i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]);
    for (let i = 0; i < ecc; i++) for (const p of parts) out.push(p.e[i]);
    return out;
  }

  const MASKS = [
    (x, y) => (x + y) % 2,
    (x, y) => y % 2,
    x => x % 3,
    (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => ((x * y) % 2) + ((x * y) % 3),
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2
  ];

  function penalty(m) {
    const n = m.length;
    let score = 0,
      dark = 0;
    const line = at => {
      let run = 1,
        s = "";
      for (let i = 0; i < n; i++) {
        s += at(i) ? 1 : 0;
        if (i && at(i) === at(i - 1)) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score++;
        } else run = 1;
      }
      for (let i = 0; i + 11 <= n; i++) {
        const w = s.slice(i, i + 11);
        if (w === "10111010000" || w === "00001011101") score += 40;
      }
    };
    for (let k = 0; k < n; k++) {
      line(i => m[k][i]);
      line(i => m[i][k]);
    }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        if (m[y][x]) dark++;
        if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3;
      }
    return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
  }

  // The code of a text as rows of true (dark) and false
  function qrMatrix(text) {
    const bytes = [...new TextEncoder().encode(text)];
    let ver = 1;
    while (ver <= 20 && bytes.length > dataLength(ver) - (ver < 10 ? 2 : 3)) ver++;
    if (ver > 20) throw new Error("Too long for a QR code.");
    const n = ver * 4 + 17,
      grid = Array.from({ length: n }, () => new Array(n).fill(false)),
      fixed = Array.from({ length: n }, () => new Array(n).fill(false));
    const set = (x, y, v) => {
      if (x < 0 || y < 0 || x >= n || y >= n) return;
      grid[y][x] = !!v;
      fixed[y][x] = true;
    };
    for (let i = 0; i < n; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    const square = (cx, cy, r, dark) => {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) set(cx + dx, cy + dy, dark(Math.max(Math.abs(dx), Math.abs(dy))));
    };
    for (const [x, y] of [
      [3, 3],
      [n - 4, 3],
      [3, n - 4]
    ])
      square(x, y, 4, d => d !== 2 && d !== 4);
    if (ver > 1) {
      const count = Math.floor(ver / 7) + 2,
        step = Math.ceil((n - 13) / (count * 2 - 2)) * 2,
        at = [6];
      for (let p = n - 7; at.length < count; p -= step) at.splice(1, 0, p);
      at.forEach((x, i) =>
        at.forEach((y, j) => {
          const corner = (!i && !j) || (!i && j === count - 1) || (i === count - 1 && !j);
          if (!corner) square(x, y, 2, d => d !== 1);
        })
      );
    }
    const format = mask => {
      let r = mask; // level M is 00
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const bits = ((mask << 10) | r) ^ 0x5412,
        bit = i => (bits >>> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6));
      set(8, 8, bit(7));
      set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
      set(8, n - 8, 1);
    };
    format(0);
    if (ver >= 7) {
      let r = ver;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const bits = (ver << 12) | r;
      for (let i = 0; i < 18; i++) {
        const a = n - 11 + (i % 3),
          b = Math.floor(i / 3);
        set(a, b, (bits >>> i) & 1);
        set(b, a, (bits >>> i) & 1);
      }
    }
    const words = codewords(bytes, ver);
    let k = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const up = ((right + 1) & 2) === 0;
      for (let v = 0; v < n; v++)
        for (let j = 0; j < 2; j++) {
          const x = right - j,
            y = up ? n - 1 - v : v;
          if (fixed[y][x]) continue;
          grid[y][x] = k < words.length * 8 && ((words[k >>> 3] >>> (7 - (k & 7))) & 1) === 1;
          k++;
        }
    }
    let best = null,
      low = Infinity;
    MASKS.forEach((f, mask) => {
      format(mask);
      const m = grid.map((row, y) => row.map((v, x) => (fixed[y][x] ? v : v !== (f(x, y) === 0))));
      const p = penalty(m);
      if (p < low) {
        low = p;
        best = m;
      }
    });
    return best;
  }

  /* ---------- The card ---------- */

  const CARD_W = 660,
    CARD_H = 480,
    CARD_SCALE = 3,
    LEFT = 316, // the column beside the pedal
    RIGHT = 636;
  // Enamel (light, base, edge), the print on it, and the screen (light, ink), by the look that is chosen
  const LOOKS = {
    ms70cdr: { a: "#cfe3f1", b: "#9dc3de", e: "#6592b3", i: "#1b3950", l: "#f3f7f9", k: "#24506f" },
    ms50g: { a: "#eef1f4", b: "#a9b3bd", e: "#717d89", i: "#18202a", l: "#f4f6f8", k: "#25313e" },
    ms60b: { a: "#bd3a45", b: "#8c2029", e: "#5f141b", i: "#ffffff", l: "#dbe2df", k: "#2b3433" }
  };
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const cut = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + "…" : String(t));
  const MONO = 'font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="700"',
    MID = 'text-anchor="middle"';
  const box = (x, y, w, h, r, fill, more = "") =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
  const text = (x, y, t, size, fill, more = "") =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${more}>${esc(t)}</text>`;

  // A dial as the pedal's own screen draws it: filled from seven o'clock round to the value (0..1)
  function dial(x, y, r, part, ink) {
    const at = a => (x + r * Math.cos(a)).toFixed(2) + " " + (y + r * Math.sin(a)).toFixed(2);
    const from = Math.PI * 0.75,
      turn = Math.PI * 1.5 * Math.max(0, Math.min(1, part || 0));
    return (
      `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${ink}" stroke-width="1.3"/>` +
      `<path d="M${x} ${y}L${at(from)}A${r} ${r} 0 ${turn > Math.PI ? 1 : 0} 1 ${at(from + turn)}Z" fill="${ink}"/>`
    );
  }
  function screen(x, y, w, h, slot, c) {
    const name = cut(slot ? slot.name : "Empty", 14),
      u = w / 3;
    let s =
      box(x, y, w, h, 3, c.l, 'stroke="#12161b" stroke-width="3"') +
      box(x + 7, y + 7, name.length * 6.4 + 10, 14, 3, c.k) +
      text(x + 12, y + 17.5, name, 10, c.l, MONO) +
      `<path d="M${x + 7} ${y + 21}H${x + w - 7}" stroke="${c.k}" stroke-width="1.5"/>`;
    ((slot && slot.knobs) || []).slice(0, 3).forEach((k, i) => {
      const cx = x + u * (i + 0.5);
      s +=
        text(cx, y + 42, cut(k.name, 7), 10, c.k, MID + " " + MONO) +
        dial(cx, y + 67, 14, k.part, c.k) +
        text(cx, y + h - 11, cut(k.text, 7), 10, c.k, MID + " " + MONO);
    });
    return s;
  }
  function knob(x, y, r) {
    const line = d => `<path d="M${x + d * r} ${y - r * 0.75}L${x + d * r * 1.35} ${y + r * 0.6}"/>`;
    return (
      `<ellipse cx="${x}" cy="${y + r * 0.35}" rx="${r * 1.35}" ry="${r}" fill="#1d2126"/>` +
      `<path d="M${x - r * 0.85} ${y + r * 0.45}L${x - r * 0.62} ${y - r * 0.75}Q${x} ${y - r * 1.15} ${x + r * 0.62} ` +
      `${y - r * 0.75}L${x + r * 0.85} ${y + r * 0.45}Q${x} ${y + r * 0.95} ${x - r * 0.85} ${y + r * 0.45}" fill="#363c44"/>` +
      `<g stroke="#15181c" stroke-width="1.4">${[-0.45, -0.15, 0.15, 0.45].map(line).join("")}</g>`
    );
  }
  function pedal(card, c) {
    const jack = (x, y) => box(x, y, 12, 30, 3, "#a9adb1", 'stroke="#6c7176"');
    const cuts = r =>
      [45, 135, 225, 315]
        .map(a => `<path transform="rotate(${a} 140 334)" d="M${r} 334h20" stroke="#4a5058" stroke-width="1.6"/>`)
        .join("");
    return (
      jack(16, 80) +
      jack(16, 126) +
      jack(252, 80) +
      jack(252, 126) +
      box(26, 20, 228, 400, 12, c.b, `stroke="${c.e}" stroke-width="1.5"`) +
      box(26, 20, 228, 148, 12, c.a) +
      screen(66, 38, 148, 112, card.slots[0], c) +
      [70, 140, 210].map(x => knob(x, 196, 19)).join("") +
      box(36, 226, 208, 184, 9, c.a, `stroke="${c.e}"`) +
      text(140, 246, "MULTISTOMP STUDIO", 11.5, c.i, MID + ' font-weight="800" letter-spacing="1"') +
      text(48, 265, card.pedal, 11, c.i, 'font-weight="700"') +
      '<circle cx="86" cy="283" r="5.5" fill="#ff4b45" stroke="#fff" stroke-opacity=".6"/>' +
      '<circle cx="140" cy="334" r="58" fill="#1a1d21"/>' +
      cuts(178) +
      '<circle cx="140" cy="334" r="35" fill="#8f959b"/><circle cx="140" cy="334" r="31" fill="#d4d8db"/>' +
      '<circle cx="140" cy="334" r="20" fill="#a7adb2" stroke="#777d83"/>'
    );
  }

  /* card: {name, pedal, facts: [text], url, slots: [{name, on, more, knobs: [{name, text, part 0..1}]}]} */
  function cardSvg(card, look) {
    const c = LOOKS[look] || LOOKS.ms70cdr;
    let s =
      box(0, 0, CARD_W, CARD_H, 0, c.l) +
      `<g transform="scale(1.09)">${pedal(card, c)}</g>` +
      text(LEFT, 56, cut(card.name, 16), 30, c.k, 'font-weight="700"') +
      text(LEFT, 78, [card.pedal, ...card.facts].join(" · "), 13, c.k);
    const slots = card.slots.slice(0, 6),
      pitch = Math.min(40, 212 / Math.max(1, slots.length));
    slots.forEach((slot, i) => {
      const y = 92 + pitch * (i + 0.5);
      s +=
        `<path d="M${LEFT} ${y - pitch / 2}H${RIGHT}" stroke="${c.k}" stroke-opacity=".3"/>` +
        `<g${slot.on ? "" : ' opacity=".5"'}>`;
      const note = [slot.on ? "" : "off", slot.more ? `+${slot.more} more` : ""].filter(Boolean).join(" · ");
      s += text(LEFT, note ? y : y + 5, cut(slot.name, 12), 14, c.k, 'font-weight="700"');
      if (note) s += text(LEFT, y + 11, note, 9.5, c.k);
      slot.knobs.slice(0, 3).forEach((k, j) => {
        const x = LEFT + 112 + j * 72;
        s +=
          dial(x, y, 9, k.part, c.k) +
          text(x + 13, y - 1, cut(k.name, 8), 10, c.k) +
          text(x + 13, y + 11, cut(k.text, 7), 11, c.k, MONO);
      });
      s += "</g>";
    });
    // Whole picture pixels per module, so its edges stay sharp
    const m = qrMatrix(card.url),
      px = Math.floor((136 * CARD_SCALE) / m.length) / CARD_SCALE,
      side = px * m.length,
      quiet = px * 4;
    let d = "";
    m.forEach((row, y) => row.forEach((v, x) => v && (d += `M${x} ${y}h1v1h-1z`)));
    const qx = LEFT + Math.round(quiet),
      qy = CARD_H - 20 - Math.round(side + quiet);
    s +=
      box(qx - quiet, qy - quiet, side + quiet * 2, side + quiet * 2, 4, "#fff") +
      `<path transform="translate(${qx} ${qy}) scale(${px})" d="${d}" fill="#000" shape-rendering="crispEdges"/>`;
    const tx = qx + side + quiet + 16,
      ty = qy + side / 2;
    s +=
      text(tx, ty - 4, "Scan to open", 15, c.k, 'font-weight="700"') +
      text(tx, ty + 14, "this patch in the editor", 12.5, c.k) +
      text(tx, ty + 38, "Or drop this picture on it", 10.5, c.k);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_W} ${CARD_H}" width="${CARD_W * CARD_SCALE}" ` +
      `height="${CARD_H * CARD_SCALE}" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">${s}</svg>`
    );
  }

  /* ---------- The patch inside the PNG: a text chunk before the end, which viewers ignore ---------- */

  const PNG_KEY = "multistomp-patch";
  function crc32(bytes) {
    let c = ~0;
    for (const b of bytes) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return ~c >>> 0;
  }
  const isPng = b => b.length > 20 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v);
  function* chunks(png) {
    const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    for (let at = 8; at + 12 <= png.length;) {
      const len = dv.getUint32(at);
      if (at + 12 + len > png.length) return;
      yield {
        at,
        type: String.fromCharCode(...png.subarray(at + 4, at + 8)),
        data: png.subarray(at + 8, at + 8 + len)
      };
      at += 12 + len;
    }
  }
  function pngWithPatch(png, patchBytes) {
    if (!isPng(png)) throw new Error("Not a PNG.");
    const end = [...chunks(png)].find(c => c.type === "IEND");
    if (!end) throw new Error("The PNG has no end.");
    const hex = Array.from(patchBytes, b => b.toString(16).padStart(2, "0")).join("");
    const body = new TextEncoder().encode("tEXt" + PNG_KEY + "\0" + hex);
    const chunk = new Uint8Array(body.length + 8),
      dv = new DataView(chunk.buffer);
    dv.setUint32(0, body.length - 4);
    chunk.set(body, 4);
    dv.setUint32(body.length + 4, crc32(body));
    const out = new Uint8Array(png.length + chunk.length);
    out.set(png.subarray(0, end.at));
    out.set(chunk, end.at);
    out.set(png.subarray(end.at), end.at + chunk.length);
    return out;
  }
  // The patch's bytes, or null: any other picture, or one an app has re-saved without them
  function patchFromPng(png) {
    if (!isPng(png)) return null;
    for (const c of chunks(png)) {
      if (c.type !== "tEXt") continue;
      const [key, hex] = new TextDecoder("latin1").decode(c.data).split("\0");
      if (key === PNG_KEY && /^([0-9a-f]{2}){146}$/.test(hex || ""))
        return Uint8Array.from(hex.match(/../g), h => parseInt(h, 16));
    }
    return null;
  }

  const api = { qrMatrix, cardSvg, pngWithPatch, patchFromPng, CARD_W, CARD_H, CARD_SCALE };
  if (typeof module !== "undefined") module.exports = api;
  else root.EditorCardArt = api;
})(globalThis);
