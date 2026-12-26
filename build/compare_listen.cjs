/* Used by build/make_listen.py --compare: each tools/listen/*.wasm against the same effect built for this
   computer, sample by sample, on a guitar recording: knobs at their defaults, then three random settings. */
const fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const ROOT = path.join(__dirname, ".."),
  native = process.argv[2];
const { effects } = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/listen/index.json")));
const db = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/effects_db.json"))).custom;
const N = 1024;

const wav = fs.readFileSync(path.join(ROOT, "previews/audio/dry_guitar.wav")); // 16-bit stereo, 44.1 kHz
const at = wav.indexOf("data") + 8,
  blocks = Math.floor((wav.length - at) / 4 / N);
const input = new Float32Array(blocks * 2 * N);
for (let i = 0; i < blocks * N; i++)
  for (let c = 0; c < 2; c++)
    input[(Math.floor(i / N) * 2 + c) * N + (i % N)] = wav.readInt16LE(at + i * 4 + c * 2) / 32768;

let seed = 7,
  bad = 0;
const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (const [name, { file }] of Object.entries(effects)) {
  const program = path.join(native, file.replace(".wasm", ""));
  if (!fs.existsSync(program)) continue;
  const params = db.find(e => e.name === name).params,
    module = new WebAssembly.Module(fs.readFileSync(path.join(ROOT, "tools/listen", file)));
  let worst = 0;
  for (let run = 0; run < 4; run++) {
    const knobs = params.map(p => Math.fround((run ? Math.round(random() * p.max) : p.default) * 0.01));
    const x = new WebAssembly.Instance(module).exports;
    x.listen_start();
    new Float32Array(x.memory.buffer, x.listen_params(), 64).set(knobs, 5);
    const sound = new Float32Array(x.memory.buffer, x.listen_memory(), 2 * N);
    const out = spawnSync(program, knobs.map(String), { input: Buffer.from(input.buffer), maxBuffer: 1 << 28 }).stdout;
    if (out.length !== input.byteLength) worst = Infinity;
    for (let b = 0; b < blocks && worst < Infinity; b++) {
      sound.set(input.subarray(b * 2 * N, (b + 1) * 2 * N));
      x.listen_run(N);
      for (let i = 0; i < 2 * N; i++)
        worst = Math.max(worst, Math.abs(sound[i] - out.readFloatLE((b * 2 * N + i) * 4)));
    }
  }
  if (worst) bad++;
  console.log(name.padEnd(10) + (worst ? "differs by up to " + worst : "the same"));
}
process.exitCode = bad ? 1 : 0;
