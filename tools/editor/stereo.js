/* Stereo or mono: two circles or one, on the chain's blocks, in the effect picker and on the library's
   cards. The facts are in stereo.json (build/measure_stereo.py); an effect it does not list gets no badge. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.stereo = function (S) {
    const { stereoBadge, stereoCollapse } = root.EditorCore;
    let known = {};
    const ICON = {
      stereo: '<circle cx="6" cy="6" r="4.2"/><circle cx="12" cy="6" r="4.2"/>',
      mono: '<circle cx="9" cy="6" r="4.2"/>',
      collapse: '<path d="M1.4 2.6L6 6L1.4 9.4"/><circle cx="12.2" cy="6" r="4.2"/>'
    };
    ICON.either = ICON.stereo; // drawn with the second circle pale
    const WORD = { stereo: "Stereo", mono: "Mono", either: "Mono / Stereo" };

    function patchCollapses() {
      if (!E.patch || !E.patch.fx) return new Map();
      const mv = S.curMstVal ? S.curMstVal() : { mode: 0 };
      const zones = S.curMstZones ? S.curMstZones() : null;
      const live = S.isLiveMst ? S.isLiveMst() : false;
      return stereoCollapse(E.patch.fx, {
        nSlots: E.patch.slots || (E.patch.g1 ? 5 : 6),
        known,
        mode: mv.mode | 0,
        zones,
        muteA: mv.muteA | 0,
        muteB: mv.muteB | 0,
        solo: mv.solo | 0,
        outMode: mv.out | 0,
        stereoIn: !!(live && E.mstStereo && E.mstStereo()),
        nameOf: id => (E.BYID && E.BYID[id] ? E.BYID[id].name : null)
      });
    }

    // knobs: the slot's knob values, or nothing where the effect is only listed
    // word: write it out next to the icon, where there is room
    // collapse: optional { kind, from, text } when this slot collapses upstream stereo to mono
    function markStereo(el, id, knobs, word, collapse = null) {
      if (!el) return;
      const b = id ? stereoBadge(known[id >>> 0], knobs) : null;
      el.hidden = !b;
      const colKind = b && collapse ? collapse.kind : "";
      if (el.dataset.out !== (b ? b.out : "") || (el.dataset.collapse || "") !== colKind) {
        el.dataset.out = b ? b.out : "";
        if (colKind) el.dataset.collapse = colKind;
        else delete el.dataset.collapse;
        const icon = colKind ? ICON.collapse : b ? ICON[b.out] : "";
        el.innerHTML = b ? `<svg viewBox="0 0 18 12" aria-hidden="true">${icon}</svg>${word ? WORD[b.out] : ""}` : "";
      }
      const text = b ? (collapse ? collapse.text : b.text) : "";
      el.title = text;
      if (b) {
        el.setAttribute("role", "img");
        el.setAttribute("aria-label", text);
      } else {
        el.removeAttribute("role");
        el.removeAttribute("aria-label");
      }
    }

    function loadStereo() {
      return fetch("stereo.json", { cache: "no-store" })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error("stereo.json: " + r.status))))
        .then(data => {
          known = data.effects;
          S.renderLcdChain();
          if (S.syncInspectorCards) S.syncInspectorCards();
          S.renderFxBrowser();
          if (S.renderShop) S.renderShop();
        })
        .catch(() => {}); // without it there are no badges, and everything else works
    }
    Object.assign(S, { markStereo, loadStereo, patchCollapses });
  };
})(globalThis);
