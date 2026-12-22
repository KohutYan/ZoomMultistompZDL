const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = fs.readFileSync(path.join(__dirname, "../fx_visuals.js"), "utf8");

// One canvas and a hand-turned clock: frame() draws the next frame and returns what was filled
function stage(params, values) {
  let queued = null,
    now = 1000,
    fills = [];
  const g = new Proxy(
    { globalAlpha: 1, fillRect: (...r) => fills.push([g.fillStyle, +g.globalAlpha.toFixed(3), ...r]) },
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
  const effect = { name: "Uroboros", category: "Delay", params: params.map(name => ({ name, max: 100 })) };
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
