/* Missing effects. A patch names its effects by ID; an effect the pedal does not hold leaves its slot
   silent, and the pedal says nothing about it. Once the pedal's effects have been read this part says
   which slots of the patch are in that state (and which other patches of the bank), and installs the
   ones this project builds straight from dist/. Zoom's own come from Zoom's updater, in the Effects tab. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.health = function (S) {
    const { missingInPatch, missingInBank, installPlan } = root.EditorCore;

    const strip = document.createElement("section");
    strip.id = "healthStrip";
    strip.className = "health-strip";
    strip.hidden = true;
    strip.setAttribute("role", "status");
    S.lcdChain.after(strip);

    let indexAsked = false, // dist/index.json is fetched once, when something is first found missing
      busy = false,
      toCycle = null, // {output, names}: installed in this connection, loaded only after a power-cycle
      hidden = "", // the bank-only notice the user closed, by what it said
      drawn = "",
      marks = "";

    const patches = n => (n === 1 ? "1 patch" : n + " patches");
    const patchLabel = n =>
      `${String(n + 1).padStart(2, "0")} ${((E.library && E.library[n] && E.library[n].name) || "").trim()}`.trim();
    const nameOf = id => (E.BYID && E.BYID[id] ? E.BYID[id].name : null);

    function plan(ids) {
      const stock = {};
      for (const e of (E.DB && E.DB.stock) || []) stock[e.id >>> 0] = true;
      const updater = E.fsStock
        ? new Set(E.fsStock.map(e => root.EditorCore.zdlPatchId(e.info.gid, e.info.fxid)))
        : null;
      return installPlan(ids, { index: E.fsIndex || [], stock, updater, nameOf });
    }

    function button(text, title, onclick, primary) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.title = title;
      if (primary) b.className = "primary";
      b.onclick = onclick;
      return b;
    }

    async function install(entries, names) {
      if (busy || !E.fsInstallMany || !E.midiAction) return;
      busy = true;
      sync();
      const output = E.midiOut;
      let done = false;
      try {
        done = await E.midiAction(() => E.fsInstallMany(entries))();
      } finally {
        busy = false;
      }
      if (done) toCycle = { output, names: names.slice(0, done) };
      sync();
    }

    function line(cls, text) {
      const p = document.createElement("p");
      p.className = cls;
      p.textContent = text;
      return p;
    }

    function draw(state) {
      strip.textContent = "";
      strip.hidden = !state;
      if (!state) return;
      strip.dataset.tone = state.tone;
      const text = document.createElement("div");
      text.className = "health-text";
      const head = document.createElement("b");
      head.textContent = state.head;
      text.append(head, ...state.lines.map(([cls, t]) => line(cls, t)));
      const acts = document.createElement("div");
      acts.className = "health-acts";
      acts.append(...state.buttons);
      strip.append(text, acts);
    }

    // Called on every chain redraw and every couple of seconds: what the strip should say now
    function sync(fromChain) {
      const installed = E.midiOut ? E.fsInstalled : null;
      if (toCycle && toCycle.output !== E.midiOut) toCycle = null;
      const here = installed && E.patch && !E.patch.g1 ? missingInPatch(E.patch.fx, installed) : [];
      const bank = installed ? missingInBank(E.library, installed) : new Map();
      const cur = E.likelyProg ? E.likelyProg() : null;
      const otherPatches = [...new Set([...bank.values()].flat())].filter(n => n !== cur).sort((a, b) => a - b);

      if ((here.length || bank.size) && !indexAsked && E.fsLoadIndex) {
        indexAsked = true;
        E.fsLoadIndex().then(
          () => sync(),
          () => {}
        );
      }
      const hereIds = here.map(m => m.id);
      const steps = plan([...new Set([...hereIds, ...bank.keys()])]);
      const stepOf = id => steps.find(p => p.id === id >>> 0);
      const can = ids => [...new Set(ids)].map(stepOf).filter(p => p.how === "project");

      let state = null;
      if (busy) {
        state = {
          tone: "busy",
          head: "Installing…",
          lines: [["", "Don't touch the pedal or the cable. Progress is in the Effects tab."]],
          buttons: []
        };
      } else if (toCycle) {
        state = {
          tone: "done",
          head: "Installed: " + toCycle.names.join(", "),
          lines: [
            ["", "Power-cycle the pedal to load " + (toCycle.names.length > 1 ? "them" : "it") + ", then Connect."]
          ],
          buttons: []
        };
      } else if (here.length) {
        const lines = [];
        const named = here.map(m => `${stepOf(m.id).name} (slot ${m.slot + 1})`).join(", ");
        lines.push(["", `${named}: ${here.length > 1 ? "these slots stay" : "this slot stays"} silent on the pedal.`]);
        const zoom = [...new Set(hereIds)].map(stepOf).filter(p => p.how === "zoom" || p.how === "updater");
        const unknown = [...new Set(hereIds)].map(stepOf).filter(p => p.how === "unknown");
        if (zoom.length)
          lines.push([
            "sub",
            `${zoom.map(p => p.name).join(", ")}: Zoom's own. Install from Zoom's updater in the Effects tab.`
          ]);
        if (unknown.length)
          lines.push([
            "sub",
            `${unknown.map(p => p.name).join(", ")}: not an effect this editor can install (a NAM or cab slot, or another maker's effect).`
          ]);
        if (otherPatches.length)
          lines.push([
            "sub",
            `${otherPatches.length === 1 ? "1 other patch also uses" : otherPatches.length + " other patches also use"} effects that are not on the pedal: ${otherPatches.map(patchLabel).join(", ")}.`
          ]);
        const mine = can(hereIds),
          all = can([...hereIds, ...bank.keys()]);
        const buttons = [];
        if (mine.length)
          buttons.push(
            button(
              `Install ${mine.length === 1 ? mine[0].name : mine.length + " effects"}`,
              "Write " + mine.map(p => p.entry.file).join(", ") + " to the pedal. It needs a power-cycle afterwards",
              () =>
                install(
                  mine.map(p => p.entry),
                  mine.map(p => p.name)
                ),
              true
            )
          );
        if (all.length > mine.length)
          buttons.push(
            button(
              mine.length
                ? `Install all ${all.length}`
                : `Install ${all.length === 1 ? all[0].name : all.length + " effects"}`,
              "Everything the bank's patches use and the pedal lacks: " + all.map(p => p.name).join(", "),
              () =>
                install(
                  all.map(p => p.entry),
                  all.map(p => p.name)
                )
            )
          );
        if (zoom.length || (!mine.length && !unknown.length))
          buttons.push(
            button("Open Effects", "The Effects tab: Zoom's updater and the pedal's effect list", () => {
              S.setTab("effects");
              if (S.setEffectsMode) S.setEffectsMode("pedal");
            })
          );
        state = { tone: "warn", head: "Not on the pedal", lines, buttons };
      } else if (otherPatches.length) {
        const text = `${otherPatches.map(patchLabel).join(", ")}: ${[...bank.keys()].map(id => stepOf(id).name).join(", ")}.`;
        if (hidden !== text) {
          const all = can([...bank.keys()]);
          const buttons = [];
          if (all.length)
            buttons.push(
              button(
                `Install ${all.length === 1 ? all[0].name : all.length + " effects"}`,
                "Write " + all.map(p => p.entry.file).join(", ") + " to the pedal. It needs a power-cycle afterwards",
                () =>
                  install(
                    all.map(p => p.entry),
                    all.map(p => p.name)
                  )
              )
            );
          buttons.push(
            button("Hide", "Hide this until something else is missing", () => {
              hidden = text;
              sync();
            })
          );
          state = {
            tone: "quiet",
            head: `${patches(otherPatches.length)} use${otherPatches.length === 1 ? "s" : ""} effects that are not on the pedal`,
            lines: [["sub", text]],
            buttons
          };
        }
      }

      // The chain marks the same slots: have it redraw when they change without a redraw of its own
      const nowMarks = here.map(m => m.slot).join(",");
      if (nowMarks !== marks) {
        marks = nowMarks;
        if (fromChain !== true && S.renderLcdChain) S.renderLcdChain();
      }

      const sig = JSON.stringify(
        state && [state.tone, state.head, state.lines, state.buttons.map(b => b.textContent + b.title)]
      );
      if (sig !== drawn) {
        drawn = sig;
        draw(state);
      }
      return here;
    }

    Object.assign(S, { syncHealth: sync });
  };
})(globalThis);
