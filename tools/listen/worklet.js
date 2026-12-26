/* The effect library's player, on the browser's audio thread: one effect from tools/listen/ (its own C,
   compiled by build/make_listen.py), fed the way the pedal feeds it. Messages in: {wasm, params} to load,
   {index, value} to turn a knob or switch it on and off (params[0]). */
class EffectPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data.wasm) return this.load(data);
      if (!this.params) return;
      this.params[data.index] = data.value;
    };
  }
  load({ wasm, params }) {
    try {
      const x = (this.effect = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports);
      x.listen_start();
      this.params = new Float32Array(x.memory.buffer, x.listen_params(), 64);
      this.params.set(params);
      const at = x.listen_memory();
      this.left = new Float32Array(x.memory.buffer, at, 1024);
      this.right = new Float32Array(x.memory.buffer, at + 4096, 1024);
      this.port.postMessage("ready");
    } catch (err) {
      this.effect = null;
      this.port.postMessage(String(err));
    }
  }
  process([input], [output]) {
    if (!this.effect) return true;
    const n = output[0].length;
    if (input.length) {
      this.left.set(input[0]);
      this.right.set(input[1] || input[0]);
    } else {
      this.left.fill(0, 0, n);
      this.right.fill(0, 0, n);
    }
    try {
      this.effect.listen_run(n);
    } catch (err) {
      this.effect = null;
      this.port.postMessage(String(err));
      return true;
    }
    output[0].set(this.left.subarray(0, n));
    output[1].set(this.right.subarray(0, n));
    return true;
  }
}
registerProcessor("effect-player", EffectPlayer);
