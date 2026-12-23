/* Drop Anything: a file dropped on the window goes to the import that handles its kind. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.drop = function (S) {
    const { $, say } = S;
    const { classifyFiles } = root.EditorCore;

    // Drop Anything: a file dropped anywhere on the window goes to the import that already handles its kind.
    // Patches load right away (as Import .syx does). Effects, captures and cabinets are only chosen and their
    // page opened: writing to the pedal stays behind that page's own Install button.

    const dropVeil = document.createElement("div");
    dropVeil.className = "drop-veil";
    dropVeil.hidden = true;
    dropVeil.innerHTML =
      '<div class="drop-card"><b>Drop to import</b>' +
      "<span>Patch <i>.syx .70cdr .50g .60b</i> or its picture</span><span>Effect <i>.zdl</i></span>" +
      "<span>NAM capture <i>.nam</i></span><span>Cabinet <i>.wav</i></span></div>";
    document.body.appendChild(dropVeil);
    const hasFiles = e => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
    const giveFiles = (inp, files) => {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(f);
      inp.files = dt.files;
    };
    const reveal = el => {
      for (let n = el; n; n = n.parentElement) if (n.tagName === "DETAILS") n.open = true;
      try {
        el.scrollIntoView({ block: "center" });
      } catch (_) {}
    };
    async function importDropped(dropped) {
      // A patch picture made here carries its patch: from now on it is that .syx file
      const files = [];
      for (const f of dropped)
        files.push((/\.png$/i.test(f.name) && S.patchFileFromPicture && (await S.patchFileFromPicture(f))) || f);
      const sorted = classifyFiles(files.map(f => f.name));
      const unknown = sorted.unknown.map(i => files[i].name);
      const notes = [];
      let tab = null,
        show = null;
      for (const g of sorted.groups) {
        const k = g.kind,
          list = g.indexes.map(i => files[i]);
        const inp = $(k.input);
        if (!inp) continue;
        try {
          if (k.key === "patch") {
            giveFiles(inp, [list[0]]);
            const ok = await inp.onchange({ target: inp });
            if (ok === false) return; // its own notice says why
            const live = E.midiOut !== undefined && !!E.midiOut;
            notes.push(
              `Loaded the patch from ${list[0].name}${live ? " into the pedal's edit buffer: Save to pedal keeps it" : ""}` +
                (list.length > 1
                  ? ` (${list.length - 1} more patch file${list.length > 2 ? "s" : ""} left out: one patch loads at a time)`
                  : "")
            );
            tab = tab || "grid";
          } else if (k.key === "zdl") {
            giveFiles(inp, list);
            tab = "effects";
            if (S.setEffectsMode) S.setEffectsMode("pedal"); // where the file field is
            show = inp;
            notes.push(
              `${list.length === 1 ? list[0].name : list.length + " .ZDL files"} chosen: press Install it to write ${list.length === 1 ? "it" : "them"} to the pedal`
            );
          } else {
            giveFiles(inp, list);
            tab = k.tab;
            if (S.setEffectsMode) S.setEffectsMode(k.mode);
            show = $(k.input + "Btn") || inp;
            S.setTab(tab);
            reveal(show); // fitting a cabinet takes seconds: show the page that reports it now
            await inp.onchange({ target: inp });
            notes.push(
              `${list.length === 1 ? list[0].name : list.length + " files"} sent to ${k.key === "nam" ? "NAM" : "Cabinet"} on this page: its status and Install are there`
            );
          }
        } catch (err) {
          notes.push(`${list[0].name} was not imported: ${(err && err.message) || err}`);
        }
      }
      if (unknown.length)
        notes.push(
          `${unknown.length === 1 ? unknown[0] + " is" : unknown.length + " files are"} not a kind this editor imports (patch .syx, effect .zdl, capture .nam, cabinet .wav)${unknown.some(n => /\.png$/i.test(n)) ? ". A picture opens only if it was saved from Make a picture, and not re-saved by another app" : ""}`
        );
      if (tab) S.setTab(tab);
      if (show && tab !== "grid") reveal(show);
      if (notes.length) say(notes.join(". ") + ".");
    }

    let dragDepth = 0;
    const veil = on => {
      dropVeil.hidden = !on || !!document.querySelector("dialog[open]");
    };
    window.addEventListener(
      "dragenter",
      e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth++;
        veil(true);
      },
      true
    );
    window.addEventListener(
      "dragleave",
      e => {
        if (!hasFiles(e)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (!dragDepth) veil(false);
      },
      true
    );
    window.addEventListener(
      "dragover",
      e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
      },
      true
    );
    window.addEventListener(
      "drop",
      e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepth = 0;
        veil(false);
        const files = [...(e.dataTransfer.files || [])];
        if (S.painterDlg && S.painterDlg.open) {
          if (files.length) S.painterImage(files[0]);
          return;
        } // dropped on the picture window: the picture to start from
        if (S.diffDlg.open) {
          if (files.length) S.diffAddFiles(files);
          return;
        } // dropped on Compare: something to compare with
        if (document.querySelector("dialog[open]")) return;
        if (files.length) importDropped(files);
      },
      true
    );
  };
})(globalThis);
