/* Stereo or mono: two circles or one, on the chain's blocks, in the effect picker and on the library's
   cards. The facts are in stereo.json (build/measure_stereo.py); an effect it does not list gets no badge. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  Shell.parts.stereo = function (S) {
    const { stereoBadge } = root.EditorCore;
    let known = {};
    const ICON = {
      stereo: '<circle cx="6" cy="6" r="4.2"/><circle cx="12" cy="6" r="4.2"/>',
      mono: '<circle cx="9" cy="6" r="4.2"/>'
    };
    ICON.either = ICON.stereo; // drawn with the second circle pale
    const WORD = { stereo: "Stereo", mono: "Mono", either: "Mono / Stereo" };

    // knobs: the slot's knob values, or nothing where the effect is only listed
    // word: write it out next to the icon, where there is room
    function markStereo(el, id, knobs, word) {
      if (!el) return;
      const b = id ? stereoBadge(known[id >>> 0], knobs) : null;
      el.hidden = !b;
      if (el.dataset.out !== (b ? b.out : "")) {
        el.dataset.out = b ? b.out : "";
        el.innerHTML = b
          ? `<svg viewBox="0 0 18 12" aria-hidden="true">${ICON[b.out]}</svg>${word ? WORD[b.out] : ""}`
          : "";
      }
      el.title = b ? b.text : "";
      if (b) {
        el.setAttribute("role", "img");
        el.setAttribute("aria-label", b.text);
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
          S.renderFxBrowser();
          if (S.renderShop) S.renderShop();
        })
        .catch(() => {}); // without it there are no badges, and everything else works
    }
    Object.assign(S, { markStereo, loadStereo });
  };
})(globalThis);
