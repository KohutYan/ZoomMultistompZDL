/* Missing effects. A patch names its effects by ID; an effect the pedal does not hold leaves its slot
   silent, and the pedal says nothing about it. Once the pedal's effects have been read this part says
   which slots of the patch are in that state (and which other patches of the bank), and one button installs
   them, wherever they come from: this project's from dist/, Zoom's from the updater the user chose once (the
   engine keeps it in this browser), other makers' from a .ZDL the user adds here. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.health = function (S) {
    const { missingPlaying, missingInBank, installPlan } = root.EditorCore;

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
      marks = "",
      note = ""; // what came of the last file chosen here
    const given = new Map(); // .ZDL files added here, by the ID a patch stores

    const UPDATER = {
      href: "https://zoomcorp.com/documents/94/MS-70CDR_v2.10_Mac_E.zip",
      label: "Download it from Zoom"
    };
    function picker(id, accept, label, multiple, take) {
      const input = document.createElement("input");
      input.type = "file";
      input.id = id;
      input.accept = accept;
      input.multiple = multiple;
      input.hidden = true;
      input.setAttribute("aria-label", label);
      input.onchange = async () => {
        const files = [...input.files];
        input.value = "";
        if (!files.length) return;
        note = "Reading " + files.map(f => f.name).join(", ") + "…";
        sync();
        try {
          note = await take(files);
        } catch (e) {
          note = String((e && e.message) || e);
        }
        sync();
      };
      document.body.appendChild(input);
      return input;
    }
    const updaterInput = picker("healthUpdater", ".zip,.bin", "Choose Zoom's updater", false, async ([f]) => {
      const { own } = await E.fsStockTake(f);
      return own ? "" : f.name + " is not the MS-70CDR's updater, so nothing was taken from it.";
    });
    const zdlInput = picker("healthZdl", ".zdl,.ZDL", "Add .ZDL files", true, async files => {
      const wrong = [];
      for (const f of files) {
        const e = await E.fsGivenFile(f);
        if (wanted.has(e.id)) given.set(e.id, e);
        else wrong.push(`${f.name} is ${e.name}, which no patch here is missing.`);
      }
      return wrong.join(" ");
    });
    let wanted = new Set(); // what the pedal lacks, across the bank

    const patches = n => (n === 1 ? "1 patch" : n + " patches");
    const patchLabel = n =>
      `${String(n + 1).padStart(2, "0")} ${((E.library && E.library[n] && E.library[n].name) || "").trim()}`.trim();
    const nameOf = id => (E.BYID && E.BYID[id] ? E.BYID[id].name : null);

    function plan(ids) {
      const stock = {};
      for (const e of (E.DB && E.DB.stock) || []) stock[e.id >>> 0] = true;
      const updater = E.fsStockOwn
        ? new Map(E.fsStockOwn.map(e => [root.EditorCore.zdlPatchId(e.info.gid, e.info.fxid), e]))
        : null;
      return installPlan(ids, {
        index: E.fsIndex || [],
        stock,
        updater,
        given,
        others: (E.DB && E.DB.others) || [],
        nameOf
      });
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

    // A line of the notice: [class, text, ...links]
    function line([cls, text, ...links]) {
      const p = document.createElement("p");
      p.className = cls;
      p.textContent = text;
      for (const { href, label } of links) {
        const a = document.createElement("a");
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = label + " ↗";
        p.append(" ", a);
      }
      return p;
    }

    // Where the ones that can't be installed yet come from, a line for each source, and the button that takes them
    function sources(steps) {
      const of = how => steps.filter(p => p.how === how),
        names = list => list.map(p => p.name).join(", ");
      const lines = [],
        buttons = [];
      const zoom = of("updater"),
        other = of("elsewhere"),
        unknown = of("unknown");
      if (zoom.length) {
        lines.push([
          "sub",
          `${names(zoom)}: Zoom's own. Choose the MS-70CDR updater (.zip) once and this browser keeps its effects.`,
          UPDATER
        ]);
        buttons.push(
          button(
            "Choose the updater…",
            "Zoom's MS-70CDR updater, the .zip as downloaded. It stays in this browser",
            () => updaterInput.click()
          )
        );
      }
      if (other.length)
        lines.push([
          "sub",
          `${names(other)}: made by Zoom for another pedal. Whether ${other.length > 1 ? "they run" : "it runs"} on an MS-70CDR is not known, so ${other.length > 1 ? "they are" : "it is"} not offered.`
        ]);
      for (const p of unknown) {
        const makers = (p.makers || []).map(
          o => `${o.name} (${o.credit.replace(/, not in this project's dist\/$/, "")})`
        );
        const links = [...new Set((p.makers || []).map(o => o.url).filter(Boolean))];
        lines.push([
          "sub",
          !makers.length
            ? `${p.name}: not known here. It may be a NAM capture, a cab or another maker's effect. If you have its .ZDL, add it here.`
            : nameOf(p.id)
              ? `${p.name}, or an effect with the same number: ${makers.join(" or ")}. Add the .ZDL your patch was made with.`
              : `${makers.length > 1 ? p.name + ": " : ""}${makers.join(" or ")}: another maker's effect. Get its .ZDL and add it here.`,
          ...links.map(href => ({ href, label: href.replace("https://github.com/", "") }))
        ]);
      }
      if (unknown.length)
        buttons.push(
          button("Add a .ZDL…", "An effect file you have. It is checked to be the one the patch needs", () =>
            zdlInput.click()
          )
        );
      return { lines, buttons };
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
      text.append(head, ...state.lines.map(line));
      const acts = document.createElement("div");
      acts.className = "health-acts";
      acts.append(...state.buttons);
      strip.append(text, acts);
    }

    // Called on every chain redraw and every couple of seconds: what the strip should say now
    function sync(fromChain) {
      const installed = E.midiOut ? E.fsInstalled : null;
      if (toCycle && toCycle.output !== E.midiOut) toCycle = null;
      const bank = installed ? missingInBank(E.library, installed) : new Map();
      const cur = E.likelyProg ? E.likelyProg() : null;
      const kept = cur != null && E.library && !(E.unsavedEdits && E.unsavedEdits()) ? E.library[cur] : null;
      const here =
        installed && E.patch && !E.patch.g1
          ? missingPlaying(E.patch.fx, kept && !kept.g1 ? kept.fx : null, installed)
          : [];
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
      const can = ids => [...new Set(ids)].map(stepOf).filter(p => p.entry);
      wanted = new Set([...hereIds, ...bank.keys()].map(id => id >>> 0));
      if (!wanted.size) note = "";
      const noted = note ? [["", note]] : [];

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
        if (here.some(m => m.dropped))
          lines.push([
            "sub",
            "The pedal loaded this patch without " +
              (here.length > 1 ? "them" : "it") +
              ". Don't save the patch before installing: that would store the empty slot."
          ]);
        const from = sources([...new Set(hereIds)].map(stepOf));
        lines.push(...from.lines, ...noted);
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
        buttons.push(...from.buttons);
        state = { tone: "warn", head: "Not on the pedal", lines, buttons };
      } else if (otherPatches.length) {
        const text = `${otherPatches.map(patchLabel).join(", ")}: ${[...bank.keys()].map(id => stepOf(id).name).join(", ")}.`;
        if (hidden !== text) {
          const all = can([...bank.keys()]);
          const from = sources([...bank.keys()].map(stepOf));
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
          buttons.push(...from.buttons);
          buttons.push(
            button("Hide", "Hide this until something else is missing", () => {
              hidden = text;
              sync();
            })
          );
          state = {
            tone: "quiet",
            head: `${patches(otherPatches.length)} use${otherPatches.length === 1 ? "s" : ""} effects that are not on the pedal`,
            lines: [["sub", text], ...from.lines, ...noted],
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
