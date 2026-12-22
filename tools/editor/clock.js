/* MIDI clock from the browser: the Clock button in the status bar sends Start, then 24 ticks to the beat
   at the patch's tempo, then Stop. MIDISTOMP follows it (delays, loops and the Perform grid lock to it);
   Zoom's own firmware ignores MIDI clock, so the button is offered only with MIDISTOMP.

   Ticks are not sent "now": each is handed to the MIDI output with the time it is due, a little ahead.
   The output keeps the beat even while this page is busy or in a background tab, where the page's own
   timers run late. The timer that tops the queue up lives in a worker for the same reason. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.clock = function (S) {
    const { $, say } = S;
    const { clockTicks, clockBpm } = root.EditorCore;
    // How far ahead to queue. A hidden tab's timers may come only once a second.
    const AHEAD_VISIBLE = 160,
      AHEAD_HIDDEN = 1600,
      PUMP_MS = 40;

    const pill = $("bpmPill");
    if (!pill) return;
    const btn = document.createElement("button");
    btn.id = "clockBtn";
    btn.type = "button";
    btn.textContent = "CLOCK";
    btn.setAttribute("aria-pressed", "false");
    pill.appendChild(btn);

    let out = null, // the output the running clock was started on
      next = 0,
      lastTick = 0,
      pump = null;

    const tempo = () => clockBpm(E.patch && E.patch.tempo);
    const canRun = () => !!(E.mstOn && E.mstOn() && E.midiOut);

    // A timer that keeps its pace in a background tab. Falls back to an ordinary one.
    function startPump(fn) {
      try {
        const src = `setInterval(()=>postMessage(0),${PUMP_MS})`;
        const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
        const worker = new Worker(url);
        URL.revokeObjectURL(url);
        worker.onmessage = fn;
        return () => worker.terminate();
      } catch (_) {
        const id = setInterval(fn, PUMP_MS);
        return () => clearInterval(id);
      }
    }

    function queue() {
      if (!out) return;
      if (out.state === "disconnected" || E.midiOut !== out) {
        halt(false);
        return;
      }
      const r = clockTicks({
        next,
        now: performance.now(),
        ahead: document.hidden ? AHEAD_HIDDEN : AHEAD_VISIBLE,
        bpm: tempo()
      });
      for (const t of r.times) out.send([0xf8], t);
      if (r.times.length) lastTick = r.times[r.times.length - 1];
      next = r.next;
    }

    function start() {
      if (out) return;
      if (!canRun()) {
        say(
          E.midiOut
            ? "MIDI clock needs MIDISTOMP on the pedal: Zoom's own firmware does not follow it."
            : "Connect a pedal with MIDISTOMP to send it MIDI clock."
        );
        return;
      }
      out = E.midiOut;
      const t0 = performance.now() + 30;
      out.send([0xfa], t0); // Start; the first tick after it is the downbeat
      next = t0 + 1;
      lastTick = t0;
      queue();
      pump = startPump(queue);
      sync();
      say(`MIDI clock running at ${Math.round(tempo())} BPM: it follows the patch tempo. Click Clock again to stop.`);
    }

    // Stop goes out after the last tick already queued, so the pedal never sees a tick after it
    function halt(tell = true) {
      if (!out) return;
      if (pump) pump();
      pump = null;
      try {
        if (out.state !== "disconnected") out.send([0xfc], Math.max(performance.now(), lastTick + 1));
      } catch (_) {}
      out = null;
      sync();
      if (tell) say("MIDI clock stopped.");
    }

    function sync() {
      const running = !!out,
        can = canRun();
      btn.classList.toggle("on", running);
      btn.setAttribute("aria-pressed", String(running));
      btn.classList.toggle("na", !running && !can);
      btn.title = running
        ? "MIDI clock is running at the patch tempo. Click to stop"
        : can
          ? "Send MIDI clock (Start, then 24 ticks a beat) at the patch tempo, so tempo-synced effects lock to it"
          : "MIDI clock: needs a connected pedal with MIDISTOMP";
    }

    btn.onclick = () => (out ? halt() : start());
    // Leaving the page must not leave the pedal waiting on a clock that will not come
    window.addEventListener("pagehide", () => halt(false));
    sync();

    Object.assign(S, { syncClock: sync, clockRunning: () => !!out });
  };
})(globalThis);
