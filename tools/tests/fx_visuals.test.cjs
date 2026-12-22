const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = fs.readFileSync(path.join(__dirname, "../fx_visuals.js"), "utf8");

// One canvas and a hand-turned clock: frame() draws the next frame and returns what was filled
function stage(params, values, name = "Uroboros") {
  let queued = null,
    now = 1000,
    fills = [];
  const g = new Proxy(
    {
      globalAlpha: 1,
      fillRect: (...r) => fills.push([g.fillStyle, +g.globalAlpha.toFixed(3), ...r]),
      moveTo: (x, y) => fills.push(["LINE", +g.globalAlpha.toFixed(3), x, y, 0, 0]),
      lineTo: (x, y) => fills.push(["LINE", +g.globalAlpha.toFixed(3), x, y, 0, 0])
    },
    { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, x) => ((o[k] = x), true) }
  );
  const window = { localStorage: { getItem: () => "on", setItem() {} } };
  const canvas = { isConnected: true, offsetParent: {}, parentElement: { clientWidth: 256 }, getContext: () => g };
  vm.runInNewContext(SRC, {
    window,
    document: { hidden: false, documentElement: {} },
    getComputedStyle: () => ({ getPropertyValue: n => (n === "--screen-bg" ? "BG" : "FG") }),
    requestAnimationFrame: f => ((queued = f), 1)
  });
  const effect = { name, category: "Delay", params: params.map(name => ({ name, max: 100 })) };
  const view = window.FxVis.attach(canvas, effect, () => [values.on ?? 1, 1, ...params.map(p => values[p])]);
  const frame = (ms = 50) => {
    fills = [];
    now += ms;
    queued(now);
    return fills;
  };
  return { frame, view, FxVis: window.FxVis };
}

const KNOBS = ["Mode", "Repeat", "Intens", "Echo", "Reverb", "Mix"];

test("Uroboros has its own picture, turned by Repeat and still when the effect is off", () => {
  const turned = values => {
    const s = stage(KNOBS, { Mode: 0, Repeat: 0, Intens: 50, Echo: 50, Reverb: 0, Mix: 100, ...values });
    for (let i = 0; i < 20; i++) s.frame();
    assert.equal(s.view.scene, "ouroboros", "the scene drew without falling back");
    return s.view.s.at;
  };
  assert.deepEqual([...stage(KNOBS, {}).FxVis.sceneFor({ name: "Uroboros" })], ["ouroboros"]);
  assert.ok(turned({ Repeat: 100 }) > turned({ Repeat: 10 }));
  assert.equal(turned({ Repeat: 100, on: 0 }), 0);
});

test("Uroboros: Intens lights the body, Echo draws the dots, nothing leaves the screen", () => {
  const count = (values, pick) => {
    const s = stage(KNOBS, { Mode: 0, Repeat: 30, Intens: 50, Echo: 50, Reverb: 0, Mix: 100, ...values });
    let f;
    for (let i = 0; i < 5; i++) f = s.frame();
    for (const [, , x, y, w, h] of f) assert.ok(x >= 0 && y >= 0 && x + w <= 256 && y + h <= 128, `${x},${y}`);
    return f.filter(pick).length;
  };
  const body = ([c, a, , , w]) => c === "FG" && a === 1 && w === 6;
  assert.ok(count({ Intens: 90 }, body) > count({ Intens: 10 }, body));
  const dots = ([c, a, , , w]) => c === "FG" && a > 0 && w === 2;
  assert.ok(count({ Echo: 80 }, dots) > 0);
  assert.equal(count({ Echo: 0 }, dots), 0);
  // A knob this effect lacks does not break the picture
  const s = stage(["Repeat"], { Repeat: 40 });
  s.frame();
  s.frame();
  assert.equal(s.view.scene, "ouroboros");
});

// Marc Fuentes' other effects: [scene, knobs]
const PACK = {
  "424mkI": ["portastudio", ["Trim", "Chan", "Mstr", "Bass", "Trebl", "Level"]],
  Dustfall: ["dustfall", ["Mode", "Decay", "Level", "Drive", "Sag", "Mix", "Amp", "Volume"]],
  Gatsby: ["gatsby", ["Sat", "Voice", "Tone", "Level", "Lag", "Blend", "Wobble", "Type", "Width"]],
  Nimbus: ["nimbus", ["Size", "Pitch", "Dens", "Mix", "Freeze", "Tone", "Speed", "Wah"]],
  Shields: ["shields", ["Size", "Live", "PreDly", "Tone", "Mix"]],
  SilverSt: ["silverst", ["Gain", "Width", "Level", "Bass", "Middl", "Trebl", "Reson", "Prese", "Mic"]]
};

for (const [name, [scene, params]] of Object.entries(PACK)) {
  const run = (values, frames = 12) => {
    const s = stage(params, { ...Object.fromEntries(params.map(p => [p, 50])), ...values }, name);
    let last;
    for (let i = 0; i < frames; i++) {
      last = s.frame();
      assert.equal(s.view.scene, scene, "the scene drew without falling back");
      for (const [, a, x, y, w, h] of last) {
        assert.ok(a >= 0 && a <= 1 && w >= 0 && h >= 0, `alpha ${a}, size ${w}x${h}`);
        assert.ok(x >= 0 && y >= 0 && x + w <= 256 && y + h <= 128, `${x},${y} ${w}x${h}`);
      }
    }
    return JSON.stringify(last);
  };
  test(`${name}: its own picture stays on the screen and every knob changes it`, () => {
    for (const all of [0, 50, 100]) run(Object.fromEntries(params.map(p => [p, all])), 100);
    const missing = params.filter(p => run({ [p]: 5 }) === run({ [p]: 95 }));
    assert.deepEqual(missing, []);
    assert.equal(run({ on: 0 }, 5), run({ on: 0 }, 9), "still when the effect is off");
  });
}

test("Nimbus: Freeze stops the recording, Speed below the middle reads backwards", () => {
  const state = values => {
    const s = stage(PACK.Nimbus[1], { Size: 50, Pitch: 50, Dens: 50, Mix: 50, Freeze: 0, Tone: 50, Speed: 75, Wah: 0, ...values }, "Nimbus");
    for (let i = 0; i < 20; i++) s.frame();
    return s.view.s;
  };
  assert.ok(state({}).rec > 0);
  assert.equal(state({ Freeze: 100 }).rec, 0);
  assert.ok(state({ Speed: 100 }).head > 0.4 && state({ Speed: 25 }).head < 0.4);
});
