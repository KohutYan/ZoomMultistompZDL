/* Chain Randomizer: the dice in the chain's head rolls a chain in the chosen vibe. Locked slots stay as
   they are, the roll keeps under the DSP budget, and it is one undo step. The choosing itself is
   EditorCore.randomChain; this part gathers what the pedal can run and applies the result. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.randomizer = function (S) {
    const { say } = S;
    const { VIBES, effectRole, randomChain } = root.EditorCore;
    const VIBE_KEY = "pe-vibe-v1";
    // A roll is held a little under the pedal's limit: its DSP figure is an estimate, and a chain that
    // just fits on paper is the one that crackles
    const HEADROOM = 0.9;

    let stored = null;
    try {
      stored = localStorage.getItem(VIBE_KEY);
    } catch (_) {}
    S.vibe = VIBES[stored] ? stored : "shoegaze";
    S.lockedSlots = new Set();

    const setVibe = vibe => {
      if (!VIBES[vibe]) return;
      S.vibe = vibe;
      try {
        localStorage.setItem(VIBE_KEY, vibe);
      } catch (_) {}
    };
    const toggleLock = s => {
      if (S.lockedSlots.has(s)) S.lockedSlots.delete(s);
      else S.lockedSlots.add(s);
      S.renderLcdChain();
    };

    // Every effect a roll may use: what is on the pedal when that is known, else everything in the catalogue
    function pool() {
      const db = E.DB || {};
      const installed = E.fsInstalled;
      const seen = new Set(),
        out = [];
      const add = (e, custom) => {
        if (!e || !e.id || e.legacy || seen.has(e.id)) return;
        seen.add(e.id);
        if (installed && !installed.has(e.id)) return;
        out.push({ id: e.id, name: e.name, cost: e.cost, role: effectRole(custom ? { ...e, custom: true } : e) });
      };
      if (E.fsExternalFx) for (const e of E.fsExternalFx.values()) add(e, true);
      for (const e of db.custom || []) add(e, true);
      for (const e of db.stock || []) add(e, false);
      return out;
    }

    function rollChain() {
      if (!E.patch && E.loadDemoPatch) E.loadDemoPatch();
      const patch = E.patch;
      if (!patch || !E.setSlotBlocks) return;
      if (E.editingBlocked && E.editingBlocked()) {
        say("The pedal is busy or read-only: nothing was changed.");
        return;
      }
      const nSlots = patch.slots || (patch.g1 ? 5 : 6);
      const effectOf = id => (id && E.BYID ? E.BYID[id] : null);
      const current = [],
        locked = [];
      for (let i = 0; i < nSlots; i++) {
        const id = patch.fx[i][1],
          e = effectOf(id);
        current.push(id ? { id, cost: e && Number.isFinite(e.cost) ? e.cost : 0 } : null);
        locked.push(S.lockedSlots.has(i));
      }
      if (locked.every(Boolean)) {
        say("Every slot is locked: unlock one to roll it.");
        return;
      }
      const limit = E.dspBudget ? E.dspBudget() : 228;
      const rolled = randomChain({
        vibe: S.vibe,
        effects: pool(),
        current,
        locked,
        nSlots,
        budget: Math.floor(limit * HEADROOM)
      });
      const changes = [];
      for (let i = 0; i < nSlots; i++) {
        if (locked[i]) continue;
        const id = rolled.slots[i],
          e = effectOf(id);
        changes.push([i, e ? { id, on: 1, values: e.params.map(p => p.default || 0) } : null]);
      }
      if (!rolled.slots.some((id, i) => id && !locked[i])) {
        say("Nothing fits: the locked slots leave no room in the DSP budget, or no suitable effect is on the pedal.");
        return;
      }
      S.selectedMstNode = null;
      const run = E.midiAction ? E.midiAction(() => E.setSlotBlocks(changes)) : () => E.setSlotBlocks(changes);
      Promise.resolve(run()).then(ok => {
        if (ok === false) return;
        const names = rolled.slots.filter(Boolean).map(id => (effectOf(id) ? effectOf(id).name : "?"));
        say(
          `${VIBES[S.vibe].label}: ${names.join(" \u2192 ")} \u00b7 DSP ${Math.round(rolled.cost)} / ${limit}. Undo brings the old chain back.`
        );
      });
    }

    Object.assign(S, { setVibe, toggleLock, rollChain });
  };
})(globalThis);
