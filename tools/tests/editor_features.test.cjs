const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const TOOLS = path.resolve(__dirname, "..");
const PE_HTML = fs.readFileSync(path.join(TOOLS, "patch_editor.html"), "utf8");

function bootEditorVm() {
  const scripts = [...PE_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const mainSrc = scripts[scripts.length - 1][1];
  const els = new Map();
  const makeEl = (id = "", tag = "div") => {
    const attrs = {};
    const listeners = {};
    const el = {
      id, tagName: tag.toUpperCase(), style: { setProperty(){}, removeProperty(){} }, dataset: {}, children: [],
      options: [], value: "", textContent: "", innerHTML: "", hidden: false, disabled: false,
      classList: { _s: new Set(), add(c){this._s.add(c);}, remove(c){this._s.delete(c);}, toggle(c,v){if(v===undefined)v=!this._s.has(c);v?this._s.add(c):this._s.delete(c);}, contains(c){return this._s.has(c);} },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      removeAttribute(k) { delete attrs[k]; },
      hasAttribute(k) { return k in attrs; },
      contains() { return false; },
      appendChild(c) { this.children.push(c); return c; },
      append(...cs) { this.children.push(...cs); },
      before() {},
      remove() {},
      closest() { return makeEl(); },
      querySelector(sel) {
        if (sel === "i") return el._i || (el._i = makeEl("", "i"));
        if (sel === ".txt") return el._txt || (el._txt = makeEl("", "span"));
        return makeEl();
      },
      querySelectorAll() { return []; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      dispatchEvent() {},
      getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100 }; },
      getContext() { return { clearRect(){}, fillRect(){}, scale(){}, save(){}, restore(){}, translate(){}, rotate(){}, drawImage(){}, createImageData: (w,h)=>({data:new Uint8ClampedArray(w*h*4)}), putImageData(){}, beginPath(){}, arc(){}, stroke(){}, moveTo(){}, lineTo(){}, fill(){}, fillText(){} }; },
      showModal() {}, close() {}, focus() {}, click() {}
    };
    return el;
  };
  const store = new Map();
  const ctx = {
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    Uint8Array, Int8Array, Uint16Array, Uint32Array, Float32Array, DataView, ArrayBuffer,
    Map, Set, Promise, Math, Date, JSON, RegExp, Error, Number, String, Boolean, Array, Object,
    btoa: s => Buffer.from(s, "binary").toString("base64"),
    atob: s => Buffer.from(s, "base64").toString("binary"),
    fetch: async () => ({ ok: false, json: async () => null, text: async () => "" }),
    URL, TextDecoder, TextEncoder,
    performance: { now: () => 1000 },
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    navigator: { userAgent: "NodeTest", clipboard: { writeText: async () => {} }, requestMIDIAccess: async () => ({ inputs: new Map(), outputs: new Map() }) },
    location: { protocol: "http:", hostname: "127.0.0.1", origin: "http://127.0.0.1:8765", pathname: "/tools/editor.html", hash: "" },
    Event: class Event { constructor(t){ this.type = t; } },
    MutationObserver: class MutationObserver { observe(){} disconnect(){} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener(){} }),
    getComputedStyle: () => ({ getPropertyValue: () => "#a5adff" }),
    addEventListener() {},
    removeEventListener() {},
    document: {
      body: makeEl("body", "body"),
      documentElement: makeEl("html", "html"),
      getElementById(id) { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
      createElement: tag => makeEl("", tag),
      createElementNS: (_ns, tag) => makeEl("", tag),
      querySelector: () => makeEl(),
      querySelectorAll: () => [],
      addEventListener() {}
    },
    window: null
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const dep of ["cover_art.js", "zdl_strip.js", "slot_identity.js", "nam_loader.js", "cab_loader.js"]) {
    vm.runInContext(fs.readFileSync(path.join(TOOLS, dep), "utf8"), ctx, { filename: dep });
  }
  vm.runInContext(mainSrc, ctx, { filename: "patch_editor.html" });
  return { ctx, els, store };
}

test("patch_editor.html boots cleanly and wires connect.onclick", () => {
  const { els } = bootEditorVm();
  assert.equal(typeof els.get("connect").onclick, "function");
  assert.equal(typeof els.get("shareurl").onclick, "function");
  assert.equal(typeof els.get("undoBtn").onclick, "function");
  assert.equal(typeof els.get("redoBtn").onclick, "function");
});

test("dspBudget() adapts to stock (228), MIDISTOMP (300), and manual 408MHz OC (384)", () => {
  const { ctx, store } = bootEditorVm();
  assert.equal(vm.runInContext("dspBudget()", ctx), 228);
  vm.runInContext('PEDAL_ID = { id: 0x61, model: "MS-70CDR", fw: "M205", midistomp: "2.0.5" };', ctx);
  assert.equal(vm.runInContext("dspBudget()", ctx), 300);
  store.set("pe-dsp-budget-v1", "384");
  assert.equal(vm.runInContext("dspBudget()", ctx), 384);
  store.set("pe-dsp-budget-v1", "228");
  assert.equal(vm.runInContext("dspBudget()", ctx), 228);
});

test("patchToUrlHash and patchFromUrlHash round-trip a 146-byte Zoom patch", () => {
  const { ctx } = bootEditorVm();
  const sample = new Uint8Array(146);
  sample[0] = 0xf0; sample[1] = 0x52; sample[2] = 0x00; sample[3] = 0x61; sample[4] = 0x28;
  for (let i = 5; i < 145; i++) sample[i] = (i * 7) & 0x7f;
  sample[145] = 0xf7;
  ctx._sample = sample;
  const hash = vm.runInContext("patchToUrlHash(_sample)", ctx);
  assert.ok(hash.startsWith("#patch="));
  const decoded = vm.runInContext(`patchFromUrlHash(${JSON.stringify(hash)})`, ctx);
  assert.equal(decoded.err, undefined);
  assert.equal(decoded.dev, 0x61);
  assert.deepEqual(Array.from(decoded.bytes), Array.from(sample));
  const bad = vm.runInContext('patchFromUrlHash("#patch=AAAA")', ctx);
  assert.ok(bad.err);
});

test("PWA manifest.json and sw.js are valid and reference existing files", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(TOOLS, "manifest.json"), "utf8"));
  assert.equal(manifest.start_url, "./editor.html");
  assert.equal(manifest.display, "standalone");
  assert.ok(fs.existsSync(path.join(TOOLS, "icon.svg")));
  const sw = fs.readFileSync(path.join(TOOLS, "sw.js"), "utf8");
  assert.ok(sw.includes("editor.html") && sw.includes("patch_editor.html"));
});

// The shell is editor.html plus its own files in editor/ (scripts and styles).
function shellSource() {
  const dir = path.join(TOOLS, "editor");
  const parts = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.(js|css)$/.test(f)).sort().map(f => fs.readFileSync(path.join(dir, f), "utf8")) : [];
  return [fs.readFileSync(path.join(TOOLS, "editor.html"), "utf8"), ...parts].join("\n");
}

test("the page loads every shell module, and the offline cache holds each file it needs", () => {
  const html = fs.readFileSync(path.join(TOOLS, "editor.html"), "utf8");
  const sw = fs.readFileSync(path.join(TOOLS, "sw.js"), "utf8");
  const listed = JSON.parse(html.match(/const SHELL_MODULES=(\[[^\]]*\])/)[1]);
  const onDisk = fs.readdirSync(path.join(TOOLS, "editor")).filter(f => f.endsWith(".js")).map(f => f.slice(0, -3)).sort();
  assert.deepEqual([...listed].sort(), onDisk, "SHELL_MODULES and tools/editor/*.js differ");
  assert.equal(listed[0], "core");
  assert.equal(listed.indexOf("main") > listed.indexOf("theme"), true, "main runs the parts, so it loads after them");
  for (const name of listed.filter(n => n !== "dev")) assert.ok(sw.includes(`"./editor/${name}.js"`), `sw.js does not cache editor/${name}.js`);
  assert.ok(html.includes('href="editor/editor.css"') && sw.includes('"./editor/editor.css"'));
});

test("the editor shell defines all pedal color themes and Auto pedal mapping", () => {
  const html = shellSource();
  for (const t of ["ms70cdr", "ms50g", "ms60b"]) {
    assert.ok(html.includes(`data-pedal-theme="${t}"`), `missing CSS theme ${t}`);
  }
  assert.ok(html.includes("pedalThemeSel") && html.includes("pe-pedal-theme-v1"));
  assert.ok(html.includes("0x61") && html.includes("0x58") && html.includes("0x5f"));
});

test("decodePatch/encodePatch round-trip patch tempo (40..250 BPM) without clobbering maxfx/curfx", () => {
  const { ctx } = bootEditorVm();
  for (const bpm of [40, 90, 118, 120, 179, 250]) {
    const out = vm.runInContext(`(() => {
      const p = emptyPatch();
      p.name = "TempoTest";
      p.tempo = ${bpm};
      p.curfx = 3;
      p.fx[2][0] = 1; p.fx[2][1] = DB.custom[0].id;
      const b = encodePatch(p, EMPTY146);
      const d = decodePatch(b);
      return { tempo: d.tempo, curfx: d.curfx, maxfx: d.maxfx };
    })()`, ctx);
    assert.equal(out.tempo, bpm, `tempo mismatch for ${bpm}`);
    assert.equal(out.curfx, 3);
    assert.equal(out.maxfx, 3);
  }
});

test("loadDemoPatch() and setPatchTempo() work offline and editor.html has Cortex/LCD shell", () => {
  const { ctx } = bootEditorVm();
  const info = vm.runInContext(`(() => {
    window.loadDemoPatch();
    window.setPatchTempo(132);
    return { name: patch.name, tempo: patch.tempo, activeSlots: patch.fx.filter(f => f[1]).length };
  })()`, ctx);
  assert.equal(info.name, "Shoegaze");
  assert.equal(info.tempo, 132);
  assert.ok(info.activeSlots >= 3);
  const html = shellSource();
  for (const id of ["presetBar", "bpmPill", "lcdChain", "fxBrowserBody", "bankDialog", "toggleSideBtn"]) {
    assert.ok(html.includes(id), `missing Cortex/LCD element ${id}`);
  }
});
