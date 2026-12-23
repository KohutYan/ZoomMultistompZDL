/* Stage mode: the whole screen for playing live. The patch's name, six large switches, tap tempo, and the
   patch before and after. Opened from the row above the chain; ✕ or Escape leaves.

   It adds no way of its own to talk to the pedal: a switch presses the slot card's toggle, the arrows load a
   stored patch as the Patches page does. Two things differ, because nobody answers questions mid-song:
   - Changing patch never asks about unsaved changes. What was switched on stage is dropped, and the patch
     comes back as stored. Edits brought in from the editor are named at the top until the patch changes.
   - A press while the pedal is still busy is kept, not refused. The last patch asked for wins.

   Keys, for Bluetooth page turners and keyboards: arrows and Page Up / Down change the patch, 1 to 6 press the
   switches, T taps the tempo. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.stage = function (S) {
    const { $, shell } = S;
    const { stageStep, tapTempo } = root.EditorCore;
    const { svgIcon } = root.EditorCategories;
    const NOTICE_MS = 4000,
      TEMPO_SETTLE_MS = 700; // the tempo goes to the pedal once the tapping stops

    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      if (tag === "button") n.type = "button";
      return n;
    };

    /* ---------- The screen ---------- */

    const stage = el("section", "stage");
    stage.id = "stage";
    stage.hidden = true;
    stage.setAttribute("aria-label", "Stage mode");
    const leaveBtn = el("button", "stage-key stage-leave");
    leaveBtn.innerHTML = svgIcon('<path d="M6 6l12 12M18 6L6 18"/>');
    leaveBtn.setAttribute("aria-label", "Leave Stage mode");
    const notice = el("span", "stage-notice"),
      tunerBtn = el("button", "stage-key stage-tuner", "TUNER");
    notice.setAttribute("role", "status");
    tunerBtn.setAttribute("aria-pressed", "false");
    const top = el("div", "stage-top");
    top.append(leaveBtn, notice, tunerBtn);

    const number = el("span", "stage-no"),
      name = el("span", "stage-name"),
      after = el("span", "stage-after"),
      afterName = el("b");
    after.append(el("span", "", "NEXT"), afterName);
    const screen = el("div", "stage-screen");
    screen.setAttribute("aria-live", "polite");
    screen.append(number, name, after);

    const grid = el("div", "stage-grid");
    const switches = Array.from({ length: 6 }, (_, s) => {
      const b = el("button", "stage-sw");
      b.append(el("span", "stage-led"), el("span", "stage-fx"));
      b.onclick = () => pressSwitch(s);
      grid.appendChild(b);
      return b;
    });

    const tapBtn = el("button", "stage-key stage-tap"),
      bpm = el("span"),
      prevBtn = el("button", "stage-key"),
      nextBtn = el("button", "stage-key stage-next");
    tapBtn.append(bpm, el("small", "", "TAP"));
    prevBtn.innerHTML = svgIcon('<path d="M16 5l-9 7 9 7z" fill="currentColor"/>');
    prevBtn.setAttribute("aria-label", "Previous patch");
    nextBtn.innerHTML = "<span>NEXT</span>" + svgIcon('<path d="M8 5l9 7-9 7z" fill="currentColor"/>');
    nextBtn.setAttribute("aria-label", "Next patch");
    const foot = el("div", "stage-foot");
    foot.append(tapBtn, prevBtn, nextBtn);
    stage.append(top, screen, grid, foot);
    document.body.appendChild(stage);

    /* ---------- What is asked of the pedal, one thing at a time ---------- */

    let wantPatch = null, // the patch asked for and not loaded yet
      wantTempo = false,
      running = false,
      tuner = false,
      taps = [],
      tempoTimer = 0,
      brought = false, // the patch may hold edits made before Stage mode opened
      acting = -1; // the slot whose toggle is being pressed right now
    const wantSlots = new Set(); // slots whose switch was pressed and not acted on yet

    const online = () => !!E.midiOut && E.midiOut.state !== "disconnected";
    const writable = () => online() && !E.READ_ONLY;
    const bank = () => (E.library || []).slice(0, E.bankSize ? E.bankSize() : 50);
    const here = () => (wantPatch != null ? wantPatch : E.likelyProg ? E.likelyProg() : null);
    const slotOn = s => !!(E.patch && E.patch.fx[s] && E.patch.fx[s][0]);
    const working = () => document.body.dataset.midiWorking === "true";
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    async function idle() {
      const until = performance.now() + 6000;
      while (working() && performance.now() < until) await sleep(20);
      return !working();
    }

    async function work() {
      if (running) return;
      running = true;
      try {
        while (wantPatch != null || wantSlots.size || wantTempo) {
          if (!(await idle())) {
            // The pedal stopped answering: show what is known instead of a promise
            wantPatch = null;
            wantTempo = false;
            wantSlots.clear();
            break;
          }
          if (wantPatch != null) {
            const to = wantPatch;
            wantSlots.clear();
            wantTempo = false;
            await E.midiAction(() => E.loadStoredPatch(to, { ask: false }))();
            if (wantPatch === to) wantPatch = null;
          } else if (wantSlots.size) {
            const s = [...wantSlots][0];
            wantSlots.delete(s);
            const toggle = S.slotsEl.querySelectorAll(".slot .toggle")[s];
            const was = slotOn(s);
            if (toggle) {
              // The slot itself changes a moment after the click: until then it is shown as asked
              acting = s;
              toggle.click();
              for (let k = 0; k < 150 && slotOn(s) === was; k++) await sleep(20);
              acting = -1;
            }
          } else {
            wantTempo = false;
            if (writable()) await E.midiAction(E.materialize)();
          }
          draw();
        }
      } finally {
        running = false;
        acting = -1;
        draw();
      }
    }

    function go(dir) {
      if (!writable()) return;
      const to = stageStep(bank(), here(), dir);
      if (to == null) return;
      if (tuner) setTuner(false);
      wantPatch = to;
      wantSlots.clear();
      taps = [];
      clearTimeout(tempoTimer);
      draw();
      work();
    }
    function pressSwitch(s) {
      if (switches[s].disabled || wantPatch != null) return;
      if (!wantSlots.delete(s)) wantSlots.add(s);
      draw();
      work();
    }
    function tap() {
      if (tapBtn.disabled) return;
      const beat = tapTempo(taps, performance.now());
      taps = beat.taps;
      // MIDISTOMP keeps time from the taps themselves; Zoom's firmware gets the patch with its new tempo
      const own = !!(E.mstOn && E.mstOn());
      if (own && $("tapTempo")) $("tapTempo").click();
      if (!beat.bpm) return;
      E.setPatchTempo(beat.bpm);
      draw();
      if (own || !writable()) return;
      clearTimeout(tempoTimer);
      tempoTimer = setTimeout(() => {
        wantTempo = true;
        work();
      }, TEMPO_SETTLE_MS);
    }
    function setTuner(on) {
      const key = $(on ? "tunerOn" : "tunerOff");
      if (!key || key.disabled) return;
      key.click();
      tuner = on;
      draw();
    }

    /* ---------- Drawing ---------- */

    const label = i => String(i + 1).padStart(2, "0");
    const nameOf = p => ((p && p.name) || "").trim() || "Untitled";
    function draw() {
      if (stage.hidden) return;
      const patch = E.patch,
        lib = bank(),
        at = online() ? here() : null,
        waiting = wantPatch != null,
        next = online() ? stageStep(lib, at, 1) : null,
        shown = waiting ? lib[wantPatch] : patch;
      number.textContent = at == null ? "" : label(at);
      name.textContent = shown ? nameOf(shown) : "No patch";
      after.hidden = next == null || next === at;
      afterName.textContent = next == null ? "" : nameOf(lib[next]);
      stage.classList.toggle("waiting", waiting);
      switches.forEach((b, s) => {
        const f = shown && shown.fx && shown.fx[s],
          id = f ? f[1] >>> 0 : 0,
          effect = id && E.BYID ? E.BYID[id] : null,
          on = !!(f && f[0]) !== (wantSlots.has(s) !== (acting === s));
        b.classList.toggle("empty", !id);
        b.classList.toggle("on", !!id && on);
        b.disabled = !id || (online() && E.READ_ONLY);
        b.setAttribute("aria-pressed", String(!!id && on));
        b.lastChild.textContent = id ? (effect ? effect.name : "Unknown") : "";
        b.setAttribute("aria-label", id ? `Slot ${s + 1}: ${b.lastChild.textContent}` : `Slot ${s + 1}: empty`);
      });
      bpm.textContent = String((shown && shown.tempo) || 120);
      tapBtn.disabled = !patch || waiting || (online() && !!E.READ_ONLY);
      prevBtn.disabled = nextBtn.disabled = !writable() || next == null;
      tunerBtn.hidden = !writable() || !$("tunerOn") || !E.PEDAL_ID || E.PEDAL_ID.id !== 0x61;
      tunerBtn.classList.toggle("lit", tuner);
      tunerBtn.setAttribute("aria-pressed", String(tuner));
      brought = brought && !waiting && writable() && !!E.unsavedEdits && !!E.unsavedEdits();
      // Louder than anything else there is to say, and it stays until the pedal is back
      const away = E.linkState;
      stage.classList.toggle("away", !!away);
      if (away) notice.textContent = away === "lost" ? "PEDAL DISCONNECTED" : "PEDAL NOT ANSWERING";
      else if (!notice.dataset.said)
        notice.textContent = !online()
          ? "Offline"
          : E.READ_ONLY
            ? "Read-only pedal"
            : brought
              ? "Unsaved changes: the next patch drops them"
              : "";
    }

    // What the editor reports goes to its status bar, which is covered: show it here for a moment
    let noticeTimer = 0;
    if ($("noticeText"))
      new MutationObserver(() => {
        if (stage.hidden) return;
        if (E.linkState) return;
        notice.dataset.said = "1";
        notice.textContent = $("noticeText").textContent;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => {
          delete notice.dataset.said;
          draw();
        }, NOTICE_MS);
      }).observe($("noticeText"), { childList: true, characterData: true, subtree: true });

    /* ---------- In and out ---------- */

    let wake = null,
      ownFullscreen = false;
    async function keepAwake() {
      try {
        if (!stage.hidden && !document.hidden && navigator.wakeLock) wake = await navigator.wakeLock.request("screen");
        if (stage.hidden && wake) letSleep();
      } catch (_) {
        wake = null; // battery saver, or a browser without it: the screen may dim
      }
    }
    function letSleep() {
      if (wake) wake.release().catch(() => {});
      wake = null;
    }
    document.addEventListener("visibilitychange", keepAwake);

    function open() {
      if (!stage.hidden) return;
      brought = true;
      stage.hidden = false;
      shell.inert = true;
      delete notice.dataset.said;
      taps = [];
      draw();
      (nextBtn.disabled ? leaveBtn : nextBtn).focus({ preventScroll: true });
      keepAwake();
      const page = document.documentElement;
      if (page.requestFullscreen && !document.fullscreenElement)
        page.requestFullscreen().then(
          () => {
            ownFullscreen = true;
            if (stage.hidden) leaveFullscreen();
          },
          () => {} // not allowed here: it still fills the window
        );
    }
    function leaveFullscreen() {
      if (ownFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      ownFullscreen = false;
    }
    function leave() {
      if (stage.hidden) return;
      if (tuner) setTuner(false);
      stage.hidden = true;
      shell.inert = false;
      letSleep();
      leaveFullscreen();
      if (openBtn.offsetParent) openBtn.focus({ preventScroll: true });
    }

    const openBtn = $("stageBtn");
    openBtn.onclick = open;
    leaveBtn.onclick = leave;
    tunerBtn.onclick = () => setTuner(!tuner);
    tapBtn.onclick = tap;
    prevBtn.onclick = () => go(-1);
    nextBtn.onclick = () => go(1);

    const KEYS = {
      ArrowRight: () => go(1),
      ArrowDown: () => go(1),
      PageDown: () => go(1),
      ArrowLeft: () => go(-1),
      ArrowUp: () => go(-1),
      PageUp: () => go(-1),
      Escape: leave,
      t: tap
    };
    // Before the editor's own shortcuts, which would act on what is covered
    document.addEventListener(
      "keydown",
      e => {
        if (stage.hidden || e.key === "Tab" || e.key === "Enter" || e.key === " ") return;
        if (document.querySelector("dialog[open]")) return;
        e.stopImmediatePropagation();
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const act =
          KEYS[e.key] || KEYS[e.key.toLowerCase()] || (/^[1-6]$/.test(e.key) && (() => pressSwitch(+e.key - 1)));
        if (!act) return;
        e.preventDefault();
        if (!e.repeat) act();
      },
      true
    );

    window.addEventListener("pe:render", draw);
    window.addEventListener("pe:link", () => {
      if (E.linkState) {
        clearTimeout(noticeTimer);
        delete notice.dataset.said;
      } else notice.textContent = "";
      draw();
    });
    // The pedal is back with a patch of its own: nobody answers questions mid-song, so the pedal's it is
    window.addEventListener("pe:linkchoice", e => {
      if (stage.hidden) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.answer("pedal");
    });
    Object.assign(S, { openStage: open, leaveStage: leave, syncStage: draw });
  };
})(globalThis);
