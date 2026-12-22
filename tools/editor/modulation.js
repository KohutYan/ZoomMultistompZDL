/* The modulation panel in the theme's colors. The engine draws the panel, its scopes and cables from each
   source's color; this part gives the sources the theme's --mod-* tokens and keeps the sliders' filled part
   in step with their values. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.modulation = function (S) {
    const { $ } = S;
    const token = id =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--mod-" + id)
        .trim();

    // Hand the theme's colors to the engine's sources; the panel is rebuilt only when one changed
    function syncModColors() {
      const mod = E.MOD;
      if (!mod || !Array.isArray(mod.sources)) return;
      let changed = false;
      for (const src of mod.sources) {
        const color = token(src.id);
        if (color && src.color !== color) {
          src.color = color;
          changed = true;
        }
      }
      if (!changed) return;
      mod.built = false;
      if (E.modSync) E.modSync();
    }

    // A range input cannot style its filled part by itself: --p is its position, 0..1
    const fill = input => {
      const min = +input.min || 0,
        max = +input.max || 100;
      input.style.setProperty("--p", String(max > min ? (+input.value - min) / (max - min) : 0));
    };
    const fillAll = () => {
      const panel = $("modPanel");
      if (panel) panel.querySelectorAll('.mod-ctl input[type="range"]').forEach(fill);
    };
    const panel = $("modPanel");
    if (panel) {
      panel.addEventListener("input", e => {
        if (e.target.matches && e.target.matches('.mod-ctl input[type="range"]')) fill(e.target);
      });
      new MutationObserver(fillAll).observe(panel, { childList: true, subtree: true });

      // Modulation is a niche tool, so it stays folded: one quiet row where the panel sits, which opens it.
      // The engine decides whether there is a panel at all (a connected, writable pedal); the row is shown
      // only then, and whether it is open is the user's choice, remembered.
      const OPEN_KEY = "pe-mod-open-v1";
      const row = document.createElement("button");
      row.type = "button";
      row.id = "modDisclosure";
      row.className = "mod-disclosure";
      row.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' +
        "<b>Modulation</b><span>LFO 1, LFO 2 and Random, run by the editor</span>";
      const setOpen = open => {
        row.setAttribute("aria-expanded", String(open));
        row.title = open ? "Fold the modulation sources away" : "Show the modulation sources";
      };
      let stored = null;
      try {
        stored = localStorage.getItem(OPEN_KEY);
      } catch (_) {}
      setOpen(stored === "1");
      row.onclick = () => {
        const open = row.getAttribute("aria-expanded") !== "true";
        setOpen(open);
        try {
          localStorage.setItem(OPEN_KEY, open ? "1" : "0");
        } catch (_) {}
        if (open) fillAll();
      };
      panel.before(row);
    }

    Object.assign(S, { syncModColors });
  };
})(globalThis);
