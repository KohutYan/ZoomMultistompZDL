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
    }

    Object.assign(S, { syncModColors });
  };
})(globalThis);
