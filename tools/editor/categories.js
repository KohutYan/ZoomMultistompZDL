/* Effect categories as the sidebar and the chain show them: a label, a color token and a line icon each,
   and the rule that files an effect under one. */
(function (root) {
  "use strict";
  const CAT_META = {
    Custom: {
      label: "Custom ZDL",
      color: "var(--cat-custom)",
      svg: '<path d="M12 3l2.4 5.5L20 11l-5.6 2.5L12 19l-2.4-5.5L4 11l5.6-2.5z"/>'
    },
    Delay: { label: "Delay", color: "var(--cat-delay)", svg: '<path d="M3 16c2-9 4-9 6 0s4-7 6 0 3-4 6 0"/>' },
    Reverb: {
      label: "Reverb",
      color: "var(--cat-reverb)",
      svg: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>'
    },
    Modulation: {
      label: "Modulation",
      color: "var(--cat-mod)",
      svg: '<path d="M2 12c2.5-6 5.5-6 8 0s5.5 6 8 0 2.5-3 4 0"/>'
    },
    Drive: { label: "Overdrive", color: "var(--cat-drive)", svg: '<path d="M3 17h4l3-10h4l3 10h4"/>' },
    Dynamics: { label: "Dynamics", color: "var(--cat-dyn)", svg: '<path d="M4 19L12 11l8-4"/><path d="M4 19h16"/>' },
    Filter: {
      label: "EQ / Filter",
      color: "var(--cat-filter)",
      svg: '<path d="M6 4v16M12 4v16M18 4v16"/><circle cx="6" cy="9" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18" cy="11" r="2"/>'
    },
    Amp: {
      label: "Amp / Cab",
      color: "var(--cat-amp)",
      svg: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M15 9h3M15 12h3M15 15h3"/>'
    },
    SFX: { label: "Synth / FX", color: "var(--cat-sfx)", svg: '<path d="M4 16l4-8 4 8 4-10 4 10"/>' }
  };
  const catKeyFor = e => {
    if (!e) return null;
    if (e.namSlot || e.cabSlot || e.category === "Amp" || e.category === "Pedal") return "Amp";
    if (e._custom) return "Custom";
    return CAT_META[e.category] ? e.category : "SFX";
  };
  const svgIcon = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

  const api = { CAT_META, catKeyFor, svgIcon };
  if (typeof module !== "undefined") module.exports = api;
  else root.EditorCategories = api;
})(globalThis);
