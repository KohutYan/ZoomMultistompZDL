/* Pedal color themes: the chosen one, or the connected pedal's. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.theme = function (S) {
    const { resolvePedalTheme: resolvePedalThemeCore } = root.EditorCore;

    // Pedal color themes
    const PEDAL_THEME_KEY = "pe-pedal-theme-v1";
    const THEME_META = { ms70cdr: "#90b5dc", ms50g: "#b3b7bb", ms60b: "#871624" };
    const resolvePedalTheme = pref => resolvePedalThemeCore(pref, E.PEDAL_ID ? E.PEDAL_ID.id : 0);
    let appliedTheme = "";
    const applyPedalTheme = (redraw = true) => {
      const stored = (typeof localStorage !== "undefined" && localStorage.getItem(PEDAL_THEME_KEY)) || "auto";
      const pref = stored === "dark" ? "auto" : stored; // the old Dark theme is gone
      if (S.themeSel.value !== pref) S.themeSel.value = pref;
      const next = resolvePedalTheme(pref);
      S.syncThemePick(pref, next);
      if (next === appliedTheme) return;
      appliedTheme = next;
      document.documentElement.setAttribute("data-pedal-theme", next);
      S.syncModColors();
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", THEME_META[next] || THEME_META.ms70cdr);
      if (redraw)
        try {
          if (E.render) E.render();
        } catch (e) {}
    };
    S.themeSel.onchange = () => {
      try {
        localStorage.setItem(PEDAL_THEME_KEY, S.themeSel.value);
      } catch (_) {}
      applyPedalTheme(true);
    };
    applyPedalTheme(false);

    Object.assign(S, { applyPedalTheme });
  };
})(globalThis);
