/* PERFORM editor for MIDISTOMP. PERFORM gives each of the pedal's controls (three knobs, three cursor
   keys, the footswitch) one target and a few timed moves; the pedal keeps one 208-byte entry per patch.
   This part reads that entry over MIDISTOMP's own SysEx, shows it as a form, and writes it back.

   It is an optional block of the Grid page: one folded row under the slot inspector, there only while the
   connected pedal's firmware says it has PERFORM (MIDISTOMP's hello). No such pedal, no row.

   Reading only reads. Writing changes the pedal's stored settings, so it is behind its own button, a list
   of checks and a confirmation: see writeToPedal. The format and the messages are in EditorCore and in
   docs/PERFORM-EDITOR.md. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.perform = function (S) {
    const { $, say } = S;
    const C = root.EditorCore;
    const anchor = $("modPanel") || $("mstRouting");
    if (!anchor) return;

    // The block: a row that folds it, then the panel
    const row = document.createElement("button");
    row.type = "button";
    row.id = "performDisclosure";
    row.className = "mod-disclosure";
    row.hidden = true;
    row.setAttribute("aria-expanded", "false");
    row.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' +
      '<b>Perform</b><span id="performRowNote"></span>';
    const panel = document.createElement("section");
    panel.id = "performPanel";
    panel.className = "pf-panel";
    panel.setAttribute("aria-labelledby", "performTitle");
    panel.innerHTML =
      '<h3 id="performTitle">PERFORM</h3>' +
      '<div class="pf-status" id="performStatus" role="status"></div>' +
      '<div class="pf-body" id="performBody"></div>' +
      '<div class="pf-foot">' +
      '<button type="button" id="performRead" title="Read this patch\'s PERFORM from the pedal. Changes nothing on it">Read from pedal</button>' +
      '<button type="button" id="performClear" title="Clear every target and move here. The pedal is not touched until Write">Clear</button>' +
      '<button type="button" id="performWrite" class="primary" title="Write this PERFORM to the pedal\'s stored settings">Write to pedal</button>' +
      "</div>";
    anchor.before(row, panel);
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const NONE = 0xff;

    /* ---------- Talking to MIDISTOMP ---------- */

    // Replies are matched to requests by the nonce the pedal echoes
    let nonce = 0,
      heard = null;
    const pending = new Map();
    function onMessage(ev) {
      const m = C.mstParse(ev.data);
      const p = m && pending.get(m.nonce);
      if (!p) return;
      p.got.push(m);
      if (p.got.length >= p.want) {
        pending.delete(m.nonce);
        p.done(p.got);
      }
    }
    function ask(command, data = [], want = 1, ms = 500) {
      const input = E.midiIn,
        output = E.midiOut;
      if (!input || !output) return Promise.resolve([]);
      if (heard !== input) {
        if (heard) heard.removeEventListener("midimessage", onMessage);
        input.addEventListener("midimessage", onMessage);
        heard = input;
      }
      nonce = (nonce % 126) + 1;
      const n = nonce;
      return new Promise(done => {
        const p = { want, got: [], done };
        pending.set(n, p);
        output.send(C.mstMessage(command, n, ...data));
        setTimeout(() => {
          if (pending.get(n) !== p) return;
          pending.delete(n);
          done(p.got);
        }, ms);
      });
    }
    // One retry: a reply lost on the wire is not the pedal saying no
    async function askOnce(command, data, replyCommand) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const reply = (await ask(command, data)).find(m => m.command === replyCommand);
        if (reply) return reply;
      }
      return null;
    }

    async function hello() {
      const replies = await ask(C.MST.HELLO, [], 2);
      const status = C.mstStatus(replies.find(m => m.command === C.MST_REPLY.STATUS));
      return status ? { version: C.mstVersion(replies.find(m => m.command === C.MST_REPLY.VERSION)), ...status } : null;
    }
    async function readEntry(patch) {
      const chunks = [];
      let exists = true;
      for (let k = 0; k < C.PERFORM_CHUNKS; k++) {
        const r = C.performReadReply(await askOnce(C.MST.PERFORM_READ, [patch, k], C.MST_REPLY.PERFORM));
        if (!r || r.patch !== patch || r.k !== k) return null;
        exists = exists && r.exists;
        chunks.push(r.bytes);
      }
      return { exists, bytes: C.performJoin(chunks) };
    }
    async function readMixerKey(patch) {
      const reply = await askOnce(C.MST.MIXER_READ, [patch], C.MST_REPLY.MIXER);
      const entry = reply && reply.data[0] === patch ? C.mstMixerEntry(reply.data.slice(1)) : null;
      return entry ? entry.key : null;
    }
    // Chunks 0-13 change the pedal's memory only; chunk 14 saves it. Returns the chunk that failed, or -1.
    async function sendEntry(patch, bytes, from = 0, upTo = C.PERFORM_CHUNKS) {
      for (let k = from; k < upTo; k++) {
        const data = C.performWriteMessage(0, patch, k, bytes).slice(7, -1);
        const reply = await askOnce(C.MST.PERFORM_WRITE, data, C.MST_REPLY.PERFORM_WRITTEN);
        if (!reply || reply.data[0] !== patch || reply.data[1] !== k || reply.data[2] !== 0) return k;
      }
      return -1;
    }

    /* ---------- What is being edited ---------- */

    let entry = C.emptyPerform(), // the form's content
      loaded = JSON.stringify(entry), // as it was read or last written
      forPatch = null, // the pedal's patch number it belongs to, when read from a pedal
      forKey = null, // that patch's key when it was read: the pedal clears its PERFORM when the key changes
      note = "";

    const online = () => !!(E.mstOn && E.mstOn());
    // The stored patch the pedal is playing: by number, or by name while the number is unknown
    const currentPatch = () => (E.likelyProg ? E.likelyProg() : null);
    // What the pedal files a patch's PERFORM under: its effects, their order and its name
    const storedKey = n => {
      const raw = n != null && E.libraryRaw && E.libraryRaw[n];
      return raw ? String(C.mstPatchKey(raw)) : null;
    };
    const outdated = () => {
      const key = storedKey(forPatch);
      return key != null && key !== forKey;
    };
    const edited = () => JSON.stringify(entry) !== loaded;
    const patchLabel = n =>
      `${String(n + 1).padStart(2, "0")} ${((E.library && E.library[n] && E.library[n].name) || "").trim()}`;
    const effectAt = slot => {
      const f = E.patch && E.patch.fx[slot];
      return f && f[1] && E.BYID ? E.BYID[f[1]] || null : null;
    };
    const paramName = (slot, knob) => {
      const e = effectAt(slot);
      return e && e.params[knob] ? e.params[knob].name : null;
    };
    const targetLabel = byte => C.performTarget(byte, paramName).label;
    // The largest value a target takes, in its own units
    function targetMax(byte) {
      const t = C.performTarget(byte);
      if (t.kind === "knob") {
        const e = effectAt(t.slot);
        return e && e.params[t.knob] ? e.params[t.knob].max || 100 : 127;
      }
      if (t.kind === "onoff" || t.kind === "looper") return 1;
      if (t.kind === "mixer" && E.MST) {
        const def = Object.values(E.MST).find(d => d && d.cc === t.cc);
        if (def) return def.max || (def.options ? def.options.length - 1 : 1);
      }
      return 127;
    }

    /* ---------- The form ---------- */

    const el = (tag, className, text) => {
      const n = document.createElement(tag);
      if (className) n.className = className;
      if (text != null) n.textContent = text;
      return n;
    };
    function select(options, value, onchange, label) {
      const s = el("select");
      if (label) s.setAttribute("aria-label", label);
      for (const [v, text] of options) {
        const o = el("option", null, text);
        o.value = String(v);
        s.appendChild(o);
      }
      s.value = String(value);
      s.onchange = () => onchange(+s.value);
      return s;
    }
    function targetSelect(value, onchange, label) {
      const s = el("select", "pf-target");
      s.setAttribute("aria-label", label);
      const add = (parent, v, text) => {
        const o = el("option", null, text);
        o.value = String(v);
        parent.appendChild(o);
      };
      add(s, NONE, "No target");
      const nSlots = (E.patch && E.patch.slots) || (E.patch && E.patch.g1 ? 5 : 6);
      for (let slot = 0; slot < nSlots; slot++) {
        const e = effectAt(slot);
        if (!e) continue;
        const g = el("optgroup");
        g.label = `FX${slot + 1} \u00b7 ${e.name}`;
        // The closed list shows only the chosen option, so each one names its slot itself
        const fx = `FX${slot + 1} `;
        add(g, 14 + slot * 10, fx + "On / Off");
        e.params.slice(0, 9).forEach((p, k) => add(g, 15 + slot * 10 + k, fx + p.name));
        if (/loop/i.test(e.name)) add(g, 0x80 + slot, fx + "Footswitch (looper)");
        s.appendChild(g);
      }
      const routing = el("optgroup");
      routing.label = "Routing";
      for (let cc = 85; cc <= 101; cc++) add(routing, cc, C.performTarget(cc).label);
      s.appendChild(routing);
      // A target the lists above do not offer (an effect that is no longer in that slot, a bare CC) stays
      if (![...s.options].some(o => +o.value === value)) add(s, value, targetLabel(value) + " (not in this patch)");
      s.value = String(value);
      s.onchange = () => onchange(+s.value);
      return s;
    }
    const NEXT_OPTIONS = C.PERFORM_NEXT.map((t, i) => [i, t]),
      LAG_OPTIONS = C.PERFORM_LAG.map((t, i) => [i, t]);

    // One move: used or not, value, when it lands, how long it takes to get there
    function moveRow(title, move, target, set) {
      const row = el("div", "pf-move" + (move ? "" : " unused"));
      const max = targetMax(target);
      const use = el("input");
      use.type = "checkbox";
      use.checked = !!move;
      use.setAttribute("aria-label", title + ": used");
      use.onchange = () => set(use.checked ? { value: 0, next: 0, lag: 0, even: false } : null, true);
      const name = el("label", "pf-move-name");
      name.append(use, el("span", null, title));
      row.appendChild(name);
      if (!move) return row;
      const value = el("input", "pf-value");
      value.type = "number";
      value.min = "0";
      value.max = String(max);
      value.value = String(Math.min(move.value, 0xffff));
      value.setAttribute("aria-label", title + ": value");
      value.title = `0 to ${max}, in the target's own units`;
      value.onchange = () => {
        move.value = Math.max(0, Math.min(max, Math.round(+value.value || 0)));
        value.value = String(move.value);
        set(move);
      };
      const next = select(NEXT_OPTIONS, move.next, v => set({ ...move, next: v }, true), title + ": when");
      const lag = select(LAG_OPTIONS, move.lag, v => set({ ...move, lag: v }, true), title + ": lag");
      const even = el("input");
      even.type = "checkbox";
      even.checked = !!move.even;
      even.onchange = () => set({ ...move, even: even.checked });
      const evenLabel = el("label", "pf-even");
      evenLabel.title = "Equal time on every step through the lag, the first and last included";
      evenLabel.append(even, el("span", null, "Even"));
      row.append(value, next, lag, evenLabel);
      return row;
    }

    // Which control the detail panel shows: 0-6 a control, 7 the looper
    const LOOPER = 7;
    let selected = 0,
      advice = null; // what a template just used still needs from the patch: {index, target, text}

    const GRID_HINT =
      "Moves that wait for a beat or a bar need the Clock running, or one footswitch press to start the count. Until then they happen at once.";

    /* ---------- Templates: in the place of a control's moves while it has no target ---------- */

    const TEMPLATE_CURVES = {
      swell: "M2 26L40 4H72L118 26",
      momentary: "M2 26H40V4H76V26H118",
      bar: "M2 26H30V4H90V26H118",
      crossfade: "M2 4C50 4 70 26 118 26M2 26C50 26 70 4 118 4"
    };
    function templates() {
      const mix = S.curMstVal ? S.curMstVal() : E.mstVal || {};
      const slots = ((E.patch && E.patch.fx) || []).map((f, slot) => {
        const e = effectAt(slot);
        return e
          ? {
              name: e.name,
              on: !!f[0],
              params: e.params.map((p, k) => ({ name: p.name, max: p.max || 0, value: f[k + 2] | 0 }))
            }
          : null;
      });
      return C.performTemplates({ slots, mode: mix.mode, out: mix.out }, C.PERFORM_CONTROLS[selected].key);
    }
    function applyTemplate(key) {
      const t = templates().find(x => x.key === key);
      if (!t || t.why) return;
      const ctl = entry.controls[selected];
      ctl.target = t.target;
      for (const m of C.PERFORM_MOVES) ctl.moves[m.key] = t.moves[m.key] || null;
      advice = t.note ? { index: selected, target: t.target, text: t.note } : null;
      render();
    }
    function buildTemplates() {
      const grid = el("div", "pf-templates");
      for (const t of templates()) {
        const b = el("button", "pf-template");
        b.type = "button";
        b.disabled = !!t.why;
        b.dataset.template = t.key;
        b.title = t.why
          ? `${t.name}: ${t.why}`
          : `Fill this control in with ${t.name}. The pedal is not touched until Write`;
        b.innerHTML = `<svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true"><path d="${TEMPLATE_CURVES[t.key]}"/></svg>`;
        b.append(el("b", null, t.name), el("span", null, t.why || t.hint));
        b.onclick = () => applyTemplate(t.key);
        grid.appendChild(b);
      }
      return grid;
    }

    // A target in two parts, as the pedal's Perform screen writes it: the module, then what in it
    function targetParts(byte) {
      const info = C.performTarget(byte, paramName);
      if (info.kind === "none") return ["", "none"];
      if (info.kind === "knob")
        return [`FX${info.slot + 1}`, paramName(info.slot, info.knob) || `Knob ${info.knob + 1}`];
      if (info.kind === "onoff") return [`FX${info.slot + 1}`, "On / Off"];
      if (info.kind === "looper") return [`FX${info.slot + 1}`, "Ftsw"];
      if (info.kind === "mixer") return ["ROUTING", info.label];
      return ["", info.label];
    }
    // "press 80 > 35": what a control's gestures do, in the fewest words
    function moveSummary(ctl) {
      const m = ctl.moves,
        v = move => (move ? String(move.value) : "\u00b7"),
        then = move => (move ? " \u203a " + move.value : ""),
        parts = [];
      if (m.turnFollow) parts.push("turn" + then(m.turnFollow));
      if (m.pressAction || m.pressFollow) parts.push("press " + v(m.pressAction) + then(m.pressFollow));
      if (m.holdAction || m.holdRelease || m.holdFollow)
        parts.push("hold " + v(m.holdAction) + then(m.holdRelease) + then(m.holdFollow));
      return parts.join("   ");
    }

    // One control on the screen. The knobs get the tall tile the pedal draws: module, parameter, moves.
    function tile(index, caption, tall) {
      const ctl = entry.controls[index],
        idle = ctl.target === NONE,
        [module, name] = targetParts(ctl.target);
      const b = el(
        "button",
        "pf-tile" + (tall ? " tall" : "") + (idle ? " idle" : "") + (selected === index ? " sel" : "")
      );
      b.type = "button";
      b.setAttribute("aria-pressed", String(selected === index));
      b.title = `${C.PERFORM_CONTROLS[index].label}: set its target and moves`;
      if (tall) {
        b.append(
          el("span", "pf-tile-cap", idle ? caption : module || caption),
          el("span", "pf-tile-name", name),
          el("span", "pf-tile-moves", idle ? "" : moveSummary(ctl) || "no moves yet")
        );
      } else {
        const what = idle ? "none" : (module && module !== "ROUTING" ? module + " " : "") + name;
        b.append(el("span", "pf-tile-cap", caption), el("span", "pf-tile-name", what));
      }
      b.onclick = () => {
        selected = index;
        render();
      };
      return b;
    }

    // The pedal's Perform screen: three knob columns, the three cursor keys and the footswitch as softkeys
    function buildScreen() {
      const screen = el("div", "pf-screen");
      const bar = el("div", "pf-screen-bar");
      const cycle = select(
        [[0, "No cycle"], ...Array.from({ length: 32 }, (_, i) => [i + 1, i + 1 + (i ? " bars" : " bar")])],
        entry.cycle,
        v => {
          entry.cycle = v;
          sync();
        },
        "Cycle length"
      );
      const cycleLabel = el("label", "pf-cycle");
      cycleLabel.append(el("span", null, "Cycle"), cycle);
      bar.append(el("span", null, "Perform"), cycleLabel);
      const knobs = el("div", "pf-knobs");
      knobs.append(tile(0, "Knob 1", true), tile(1, "Knob 2", true), tile(2, "Knob 3", true));
      const keys = el("div", "pf-keys");
      keys.append(tile(3, "\u25c4"), tile(4, "\u25bc"), tile(5, "\u25ba"), tile(6, "Ftsw"));
      const events = entry.looper.filter(ev => ev.target !== NONE).length;
      const loop = el(
        "button",
        "pf-tile pf-tile-looper" + (entry.looperOn ? "" : " idle") + (selected === LOOPER ? " sel" : "")
      );
      loop.type = "button";
      loop.setAttribute("aria-pressed", String(selected === LOOPER));
      loop.title = "Looper events: what the looper's own steps move";
      loop.append(
        el("span", "pf-tile-cap", "Looper"),
        el("span", "pf-tile-name", !entry.looperOn ? "off" : events === 1 ? "1 event" : events + " events")
      );
      loop.onclick = () => {
        selected = LOOPER;
        render();
      };
      keys.appendChild(loop);
      screen.append(bar, knobs, keys);
      return screen;
    }

    // Below the screen: the selected control's target and moves
    function buildDetail() {
      const detail = el("section", "pf-detail");
      if (selected === LOOPER) {
        const head = el("div", "pf-detail-head");
        const on = el("input");
        on.type = "checkbox";
        on.checked = entry.looperOn;
        on.onchange = () => {
          entry.looperOn = on.checked;
          render();
        };
        const onLabel = el("label", "pf-loop-on");
        onLabel.append(on, el("span", null, "Looper events on"));
        head.append(el("b", null, "Looper"), onLabel);
        detail.appendChild(head);
        if (!entry.looperOn) {
          detail.appendChild(
            el(
              "p",
              "pf-hint",
              "Each step of the looper (rec start, rec end, play, stop, delete, loop start) can move one target of its own."
            )
          );
          return detail;
        }
        entry.looper.forEach((ev, i) => {
          const name = C.PERFORM_LOOPER[i];
          const row = el("div", "pf-loop-row");
          row.appendChild(
            targetSelect(
              ev.target,
              v => {
                ev.target = v;
                render();
              },
              name + ": target"
            )
          );
          row.appendChild(
            moveRow(name, ev.move, ev.target, (move, redraw) => {
              ev.move = move;
              if (redraw) render();
              else sync();
            })
          );
          detail.appendChild(row);
        });
        return detail;
      }
      const ctl = entry.controls[selected],
        meta = C.PERFORM_CONTROLS[selected];
      const head = el("div", "pf-detail-head");
      head.append(
        el("b", null, meta.label),
        targetSelect(
          ctl.target,
          v => {
            ctl.target = v;
            render();
          },
          meta.label + ": target"
        )
      );
      detail.appendChild(head);
      if (ctl.target === NONE) {
        detail.append(
          el(
            "p",
            "pf-hint",
            `Pick what ${meta.label.toLowerCase()} moves in Perform mode, or start from one of these.`
          ),
          buildTemplates(),
          el("p", "pf-hint", GRID_HINT)
        );
        return detail;
      }
      for (const m of C.PERFORM_MOVES) {
        if (m.knobOnly && !meta.knob) continue;
        detail.appendChild(
          moveRow(`${m.gesture} \u00b7 ${m.label}`, ctl.moves[m.key], ctl.target, (move, redraw) => {
            ctl.moves[m.key] = move;
            // A value typed into a field keeps the field (and the cursor in it); the screen above follows
            if (redraw) render();
            else refreshScreen();
          })
        );
      }
      if (C.PERFORM_MOVES.some(m => ctl.moves[m.key] && ctl.moves[m.key].next))
        detail.appendChild(el("p", "pf-hint", GRID_HINT));
      if (advice && advice.index === selected && advice.target === ctl.target)
        detail.appendChild(el("p", "pf-hint", advice.text));
      return detail;
    }

    function refreshScreen() {
      const old = $("performBody").querySelector(".pf-screen");
      if (old) old.replaceWith(buildScreen());
      sync();
    }
    function render() {
      const body = $("performBody");
      const keepScroll = body.scrollTop;
      body.textContent = "";
      $("performTitle").textContent =
        forPatch != null
          ? `PERFORM \u00b7 ${patchLabel(forPatch)}`
          : `PERFORM \u00b7 ${(E.patch && E.patch.name) || "no patch"}`;
      body.append(buildScreen(), buildDetail());
      body.scrollTop = keepScroll;
      sync();
    }

    // The buttons and the status line: what can be done now, and why not when it cannot
    function sync() {
      const on = online();
      $("performRead").disabled = !on;
      $("performWrite").disabled = !on || forPatch == null || !edited();
      const moved = forPatch != null && edited() && currentPatch() !== forPatch;
      $("performStatus").textContent =
        note ||
        (forPatch == null
          ? "Not read yet."
          : moved
            ? `The pedal is on another patch now. These edits belong to patch ${patchLabel(forPatch)}: go back to it to write them, or Read from pedal to drop them.`
            : edited()
              ? outdated()
                ? "Edited. The patch was stored with other effects or another name, which clears its PERFORM on the pedal: Write puts back what is shown here."
                : "Edited. Write to pedal to keep it."
              : C.performInUse(entry)
                ? "As on the pedal."
                : "As on the pedal: nothing assigned yet.");
    }

    /* ---------- Reading and writing ---------- */

    const locked = fn => (E.midiAction ? E.midiAction(fn)() : fn());

    async function readFromPedal() {
      if (!online()) return;
      note = "Reading\u2026";
      sync();
      const result = await locked(async () => {
        const hi = await hello();
        if (!hi)
          return {
            error:
              "The pedal did not answer MIDISTOMP's hello: its firmware may be older than the PERFORM editor needs."
          };
        if (!hi.features.perform) return { error: `MIDISTOMP ${hi.version} on this pedal has no PERFORM mode.` };
        const patch = currentPatch();
        if (patch == null)
          return {
            error:
              "Which stored patch this is cannot be told: its name matches none, or several. Pick the patch in the patch list, then read again."
          };
        const got = await readEntry(patch);
        if (!got) return { error: "The pedal stopped answering while the entry was read. Nothing was changed." };
        return { patch, key: storedKey(patch), ...got };
      });
      note = "";
      if (!result || result.error) {
        note = (result && result.error) || "Reading was interrupted.";
        sync();
        return;
      }
      const decoded = C.decodePerform(result.bytes);
      // An entry the pedal never stored reads as whatever was in memory: show it as the blank it is
      entry = decoded && decoded.valid ? decoded : C.emptyPerform();
      loaded = JSON.stringify(entry);
      forPatch = result.patch;
      forKey = result.key;
      render();
    }

    /* Writing. The pedal loads a patch's PERFORM only when the patch is selected, and its STORE writes the
       PERFORM it has in memory over the entry. So the entry is written while another patch plays: go to a
       neighbour, write, come back. Going away drops unsaved edits of this patch, hence the first check.
       Chunks 0-13 only change the pedal's memory; the last one saves. If anything fails before it, the old
       entry is sent back, so nothing half-written is left to be saved by a later STORE. */
    async function writeToPedal() {
      if (!online() || forPatch == null) return;
      const patch = forPatch;
      if (currentPatch() !== patch) {
        say("The pedal is on another patch than this PERFORM was read from: read it again first.");
        return;
      }
      if (!E.bufferDiffersFromStored || E.bufferDiffersFromStored() !== false) {
        say(
          "Save the patch to the pedal first: writing PERFORM switches patches for a moment, which drops unsaved edits."
        );
        return;
      }
      const stored = E.libraryRaw && E.libraryRaw[patch];
      if (!stored) return;
      const ok = confirm(
        `Write PERFORM for patch ${patchLabel(patch)}?\n\n` +
          "This changes the pedal's stored settings. The pedal will switch to the next patch for a moment and come back."
      );
      if (!ok) return;
      note = "Writing\u2026";
      sync();
      const bytes = C.encodePerform(entry);
      const result = await locked(async () => {
        // The entry is only found by the pedal if its MIXER entry carries this patch's key
        const key = await readMixerKey(patch);
        if (key == null) return { error: "The pedal did not answer. Nothing was written." };
        if (key !== C.mstPatchKey(stored))
          return {
            error:
              "The pedal has no MIDISTOMP settings filed under this patch yet, so it would not find this PERFORM. Store the patch on the pedal once (Save to pedal), then write."
          };
        const before = await readEntry(patch);
        if (!before) return { error: "The pedal did not answer. Nothing was written." };
        const away = (patch + 1) % (E.bankSize ? E.bankSize() : 50);
        E.send([0xc0, away]);
        await wait(350);
        // Everything but the saving chunk, then check, then save
        const SAVING = C.PERFORM_CHUNKS - 1;
        let failed = await sendEntry(patch, bytes, 0, SAVING);
        if (failed < 0) {
          const check = await readEntry(patch);
          if (!check || check.bytes.slice(0, 196).join() !== bytes.slice(0, 196).join()) failed = 0;
        }
        if (failed >= 0) {
          const back = await sendEntry(patch, before.bytes, 0, SAVING);
          E.send([0xc0, patch]);
          await wait(350);
          return {
            error:
              back < 0
                ? "The pedal did not take the entry. The old one was put back; nothing was saved."
                : "The pedal stopped answering part-way. Nothing was saved, but its memory may hold a half-written entry: switch the pedal off and on before storing anything on it."
          };
        }
        const last = await sendEntry(patch, bytes, SAVING);
        E.send([0xc0, patch]);
        await wait(350);
        if (last >= 0) return { error: "The pedal did not confirm saving. Read from pedal to see what it holds." };
        const after = await readEntry(patch);
        return { verified: !!after && after.bytes.join() === bytes.join() };
      });
      if (E.reread) await locked(() => E.reread());
      note = "";
      if (!result || result.error) {
        note = (result && result.error) || "Writing was interrupted. Read from pedal to see what it holds.";
        sync();
        return;
      }
      if (result.verified) {
        loaded = JSON.stringify(entry);
        forKey = storedKey(patch);
        say(`PERFORM for patch ${patchLabel(patch)} is on the pedal.`);
      } else note = "Written, but the pedal read back something else. Read from pedal to see what it holds.";
      sync();
    }

    $("performRead").onclick = () => {
      if (edited() && !confirm("Read from the pedal and drop the changes made here?")) return;
      readFromPedal();
    };
    $("performWrite").onclick = writeToPedal;
    $("performClear").onclick = () => {
      entry = C.emptyPerform();
      render();
    };

    /* ---------- Whether the block is there, and open ---------- */

    // What the connected pedal's firmware said about itself, asked once per connection
    let asked = null, // the MIDI output the answer below is for
      firmware = null; // {version, features} or null when it has no PERFORM
    const expanded = () => row.getAttribute("aria-expanded") === "true";

    function setExpanded(open) {
      row.setAttribute("aria-expanded", String(open));
      row.title = open ? "Fold PERFORM away" : "Show this patch's PERFORM";
      if (!open) return;
      render();
      if (forPatch == null && !edited()) readFromPedal();
    }
    row.onclick = () => setExpanded(!expanded());

    // Called every couple of seconds with the connection state: shows the row only for a pedal whose
    // firmware has PERFORM, and keeps an open, unedited form on the patch the pedal is playing, as it is stored.
    async function syncPerform() {
      const output = online() ? E.midiOut : null;
      if (!output) {
        asked = null;
        firmware = null;
        row.hidden = true;
        if (expanded()) row.setAttribute("aria-expanded", "false");
        if (!edited()) forPatch = null;
        return;
      }
      const busy = E.editingBlocked && E.editingBlocked();
      if (asked !== output) {
        if (busy) return; // the pedal is being read: ask on the next round
        asked = output;
        const hi = await hello();
        if (asked !== output) return;
        firmware = hi && hi.features.perform ? hi : null;
        if (!hi) asked = null; // no answer at all: try again next round
      }
      row.hidden = !firmware;
      if (!firmware) return;
      $("performRowNote").textContent =
        `MIDISTOMP ${firmware.version}: what the knobs, cursor keys and footswitch do in Perform mode`;
      if (expanded() && edited()) sync();
      if (!expanded() || busy || edited() || note === "Reading\u2026") return;
      const now = currentPatch();
      if (now != null && (now !== forPatch || outdated())) readFromPedal();
    }

    Object.assign(S, { syncPerform });
  };
})(globalThis);
