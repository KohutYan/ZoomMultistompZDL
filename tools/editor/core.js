/* Editor shell: the logic that needs no page. Patch files, blocks, the patch diff and file routing live
   here as plain functions, so they run the same in the browser and under node:test. Nothing in this file
   touches the DOM, MIDI or storage; what it needs from the engine is passed in. */
(function (root) {
  "use strict";

  const PATCH_BYTES = 146;
  const PEDAL_THEMES = { 0x61: "ms70cdr", 0x58: "ms50g", 0x5f: "ms60b" };
  const DEFAULT_THEME = "ms70cdr";

  // What a dropped file is, by its extension, and where the editor already imports that kind.
  const DROP_KINDS = [
    { key: "patch", re: /\.(syx|70cdr|50g|60b)$/i, input: "impsyx", tab: "grid", label: "patch" },
    { key: "zdl", re: /\.zdl$/i, input: "fxFile", tab: "effects", label: ".ZDL effect" },
    { key: "nam", re: /\.nam$/i, input: "fxNamFile", tab: "nam", label: "NAM capture" },
    { key: "cab", re: /\.wav$/i, input: "fxCabFile", tab: "nam", label: "cabinet" }
  ];

  const isHexByte = c =>
    c === 0x20 ||
    c === 0x09 ||
    c === 0x0a ||
    c === 0x0d ||
    c === 0x2c ||
    (c >= 0x30 && c <= 0x39) ||
    (c >= 0x41 && c <= 0x46) ||
    (c >= 0x61 && c <= 0x66);

  // A .syx holds the bytes themselves; the patch-sharing formats (.70cdr / .50g / .60b) hold the same dump
  // written out as hex digits. A file that is nothing but hex digits and separators is the second kind.
  function isHexText(bytes) {
    if (!bytes || !bytes.length || bytes.length === PATCH_BYTES) return false;
    for (let i = 0; i < bytes.length; i++) if (!isHexByte(bytes[i])) return false;
    return true;
  }
  function hexTextToBytes(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x2c) hex += String.fromCharCode(c);
    }
    const out = new Uint8Array(hex.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  // Every patch dump in a file: one for a patch file, many for a bank backup. Anything else is skipped.
  function patchesFromBytes(bytes) {
    const b = isHexText(bytes) ? hexTextToBytes(bytes) : bytes,
      out = [];
    for (let i = 0; i < b.length;) {
      if (b[i] !== 0xf0) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < b.length && b[j] !== 0xf7) j++;
      if (j < b.length && j - i + 1 === PATCH_BYTES && b[i + 1] === 0x52 && b[i + 4] === 0x28)
        out.push(Array.from(b.slice(i, j + 1)));
      i = j + 1;
    }
    return out;
  }

  // Sort file names into the kinds the editor imports. Returns [{kind, indexes}] in DROP_KINDS order and
  // the indexes nothing claims.
  function classifyFiles(names) {
    const groups = [],
      unknown = [];
    names.forEach((name, i) => {
      const kind = DROP_KINDS.find(k => k.re.test(name));
      if (!kind) {
        unknown.push(i);
        return;
      }
      let g = groups.find(x => x.kind === kind);
      if (!g) {
        g = { kind, indexes: [] };
        groups.push(g);
      }
      g.indexes.push(i);
    });
    groups.sort((a, b) => DROP_KINDS.indexOf(a.kind) - DROP_KINDS.indexOf(b.kind));
    return { groups, unknown };
  }

  // A block is one slot as dialed in: {id, on, values[9]} plus a name for a favorite.
  const validBlock = b => !!b && Number.isFinite(b.id) && b.id > 0 && Array.isArray(b.values);
  const sameBlock = (a, b) =>
    !!a &&
    !!b &&
    a.id === b.id &&
    (a.on ? 1 : 0) === (b.on ? 1 : 0) &&
    a.values.length === b.values.length &&
    a.values.every((v, k) => v === b.values[k]);

  const clonePatch = p => (p ? { name: p.name || "", tempo: p.tempo, fx: p.fx.map(f => Array.from(f)) } : null);

  // The one index whose name equals `name`, or -1 when none or several do.
  function uniqueNameIndex(name, names) {
    const want = String(name || "").trim();
    if (!want) return -1;
    let hit = -1;
    for (let i = 0; i < names.length; i++) {
      if (String(names[i] == null ? "" : names[i]).trim() !== want) continue;
      if (hit >= 0) return -1;
      hit = i;
    }
    return hit;
  }

  // How a knob value reads on the pedal: a choice's label, else the engine's formatter, else the number.
  function valueText(param, value, formatKnobVal) {
    if (param && param.choices && param.choices.length > 1) {
      const c = param.choices.find(c => value >= c.from && value <= c.to);
      if (c) return c.label;
    }
    return param && typeof formatKnobVal === "function"
      ? formatKnobVal(value, param.disp | 0, param.fmt || null, param.minMs || 10)
      : String(value);
  }

  const RAW_PARAMS = Array.from({ length: 9 }, (_, i) => ({ name: "p" + (i + 1), max: 2047 }));
  const clamp01 = v => Math.max(0, Math.min(1, v));

  // Two patches, slot by slot. `effectOf(id)` returns the effect ({name, params}) or null for an id the
  // editor does not know; `formatKnobVal` is the engine's formatter. Each row is same / empty / changed /
  // added / removed / replaced; a changed row lists what differs, with both positions as 0..1 for drawing.
  function diffPatches(a, b, { effectOf = () => null, formatKnobVal = null } = {}) {
    const nameOf = id => {
      if (!id) return "Empty";
      const e = effectOf(id);
      return e ? e.name : "0x" + (id >>> 0).toString(16);
    };
    const rows = [],
      meta = [];
    let slots = 0,
      knobs = 0;
    if ((a.name || "").trim() !== (b.name || "").trim()) meta.push({ name: "Name", a: a.name || "", b: b.name || "" });
    if (Number.isFinite(a.tempo) && Number.isFinite(b.tempo) && a.tempo !== b.tempo)
      meta.push({ name: "Tempo", a: a.tempo + " BPM", b: b.tempo + " BPM" });
    for (let s = 0; s < 6; s++) {
      const fa = a.fx[s] || [],
        fb = b.fx[s] || [],
        ea = fa[1] >>> 0,
        eb = fb[1] >>> 0;
      const row = { slot: s, a: nameOf(ea), b: nameOf(eb), kind: "same", changes: [] };
      if (!ea && !eb) row.kind = "empty";
      else if (ea !== eb) row.kind = !ea ? "added" : !eb ? "removed" : "replaced";
      else {
        if (!!fa[0] !== !!fb[0])
          row.changes.push({ name: "On / Off", a: fa[0] ? "On" : "Off", b: fb[0] ? "On" : "Off" });
        const e = effectOf(ea);
        (e ? e.params : RAW_PARAMS).forEach((pd, k) => {
          const va = fa[k + 2] | 0,
            vb = fb[k + 2] | 0;
          if (va === vb) return;
          const max = pd.max || 100;
          row.changes.push({
            name: pd.name,
            a: valueText(pd, va, formatKnobVal),
            b: valueText(pd, vb, formatKnobVal),
            pa: clamp01(va / max),
            pb: clamp01(vb / max)
          });
          knobs++;
        });
        if (row.changes.length) row.kind = "changed";
      }
      if (row.kind !== "same" && row.kind !== "empty") slots++;
      rows.push(row);
    }
    return { rows, meta, slots, knobs };
  }

  function diffSummary(d) {
    if (!d.slots && !d.meta.length) return "Identical: same effects, same settings.";
    return [
      d.slots ? `${d.slots} slot${d.slots > 1 ? "s differ" : " differs"}` : "",
      d.knobs ? `${d.knobs} knob${d.knobs > 1 ? "s" : ""}` : "",
      d.meta.map(m => m.name.toLowerCase()).join(" and ")
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // The look to wear: the one asked for, else the connected pedal's, else the MS-70CDR's.
  function resolvePedalTheme(pref, pedalId) {
    if (pref === "ms70cdr" || pref === "ms50g" || pref === "ms60b") return pref;
    return PEDAL_THEMES[pedalId] || DEFAULT_THEME;
  }

  const api = {
    PATCH_BYTES,
    DROP_KINDS,
    isHexText,
    hexTextToBytes,
    patchesFromBytes,
    classifyFiles,
    validBlock,
    sameBlock,
    clonePatch,
    uniqueNameIndex,
    valueText,
    diffPatches,
    diffSummary,
    resolvePedalTheme
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.EditorCore = api;
})(globalThis);
