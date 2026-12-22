/* The page frame: top bar with tabs and the theme switch, the sidebar toggle, the patch row with the bank
   dialog, the four tab views built from the engine's drawers, and the status bar. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.layout = function (S) {
    const { $ } = S;
    const { svgIcon } = root.EditorCategories;

    document.documentElement.removeAttribute("data-theme");
    const theme = $("theme");
    if (theme) {
      const d = theme.closest("details");
      (d || theme.closest("label") || theme).hidden = true;
    }
    if ($("motionwrap")) $("motionwrap").hidden = true;

    // Row 1: Top bar — Left (Connect + Status), Center (Nav), Right (Undo/Redo, Theme, Settings)
    const topLeft = $("mwTopLeft");
    for (const id of ["connect", "connectionState"]) if ($(id)) topLeft.appendChild($(id));

    const nav = $("mwNav");
    const navTabs = { grid: $("navGrid") };
    for (const [key, label] of [
      ["patches", "Patches"],
      ["effects", "Effects"],
      ["nam", "NAM / Cab"]
    ]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.id = "nav" + key[0].toUpperCase() + key.slice(1);
      nav.appendChild(b);
      navTabs[key] = b;
    }
    for (const id of ["openLibrary", "openEffects", "openNamCab"]) if ($(id)) $(id).hidden = true;

    const topRight = $("mwTopRight");
    for (const [id, txt, ttl] of [
      ["undoBtn", '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', "Undo (Cmd/Ctrl+Z)"],
      ["redoBtn", '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>', "Redo (Cmd/Ctrl+Shift+Z)"]
    ]) {
      const b = $(id);
      if (b) {
        b.innerHTML = svgIcon(txt);
        b.className = "icon-btn";
        b.title = ttl;
        b.setAttribute("aria-label", ttl);
        topRight.appendChild(b);
      }
    }
    // Theme switcher: Auto plus three miniature pedals. The select stays as the hidden model the rest of the code reads.
    const THEMES = [
      ["auto", "Auto"],
      ["ms70cdr", "MS-70CDR"],
      ["ms50g", "MS-50G"],
      ["ms60b", "MS-60B"]
    ];
    const themeSel = document.createElement("select");
    themeSel.id = "pedalThemeSel";
    themeSel.hidden = true;
    const themePick = document.createElement("div");
    themePick.className = "pedal-pick";
    themePick.setAttribute("role", "radiogroup");
    themePick.setAttribute("aria-label", "Pedal theme");
    for (const [val, lbl] of THEMES) {
      const o = document.createElement("option");
      o.value = val;
      o.textContent = lbl;
      themeSel.appendChild(o);
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.theme = val;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", lbl + " theme");
      if (val === "auto") {
        b.className = "pedal-auto";
        b.textContent = "Auto";
        b.title = "Auto: match the connected pedal";
      } else {
        b.className = "pedal-mini";
        b.title = lbl;
      }
      b.onclick = () => {
        themeSel.value = val;
        themeSel.onchange();
      };
      themePick.appendChild(b);
    }
    const syncThemePick = (pref, applied) => {
      for (const b of themePick.children) {
        b.setAttribute("aria-checked", String(b.dataset.theme === pref));
        b.classList.toggle("cur", pref === "auto" && b.dataset.theme === applied);
      }
    };
    topRight.append(themeSel, themePick);
    if ($("openSettings")) {
      $("openSettings").innerHTML = svgIcon(
        '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'
      );
      $("openSettings").className = "icon-btn";
      $("openSettings").title = "Settings";
      $("openSettings").setAttribute("aria-label", "Settings");
      topRight.appendChild($("openSettings"));
    }

    const sw = $("editorSwitch");
    if (sw) {
      sw.textContent = "You're using MultiStomp Studio. ";
      const a = document.createElement("a");
      a.href = "patch_editor.html";
      a.textContent = "Switch to classic editor";
      sw.append(a, ".");
    }
    const toolbar = $("mainToolbar");
    if (toolbar) toolbar.hidden = true;

    // Sidebar toggle (collapses column on desktop; opens floating drawer on <=960px split-screen)
    const shell = $("mwShell");
    const toggleSide = () => {
      if (window.innerWidth <= 960) shell.classList.toggle("side-open-mobile");
      else shell.classList.toggle("side-collapsed");
    };
    $("toggleSideBtn").onclick = toggleSide;
    // The drawer's dimmed backdrop is drawn by the shell itself, so a click that lands on the shell closes it
    shell.addEventListener("click", e => {
      if (e.target === shell) shell.classList.remove("side-open-mobile");
    });
    document.addEventListener("keydown", e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSide();
      }
    });

    // Bank Popover Dialog
    const bankDlg = $("bankDialog");
    $("bankDialogClose").onclick = () => bankDlg.close();
    bankDlg.addEventListener("click", e => {
      if (e.target === bankDlg) bankDlg.close();
    });
    const sideTools = $("mwSideTools");
    for (const id of ["readall", "reread"]) if ($(id)) sideTools.appendChild($(id));
    if ($("bankFilter")) bankDlg.appendChild($("bankFilter"));
    bankDlg.appendChild($("librows"));
    $("librows").addEventListener("click", e => {
      if (e.target.closest(".nm")) bankDlg.close();
    });
    if ($("pedalTab")) {
      $("pedalTab").hidden = true;
      $("browserTab").click();
      $("browserTab").hidden = true;
    }

    // Main Workspace: 4 true full-page tab views (#viewGrid, #viewPatches, #viewEffects, #viewNamCab)
    const m = $("mwMain");
    m.textContent = "";
    const viewGrid = document.createElement("div");
    viewGrid.id = "viewGrid";
    viewGrid.className = "tab-view";
    const presetStrip = document.createElement("div");
    presetStrip.className = "preset-strip";
    const presetBar = document.createElement("div");
    presetBar.className = "preset-bar-top";
    presetBar.id = "presetBar";
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.textContent = "◀";
    prevBtn.title = "Previous patch";
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "preset-pick";
    pickBtn.title = "Browse all 50 patches";
    pickBtn.append(
      $("currentPatch"),
      Object.assign(document.createElement("span"), { textContent: "▾", style: "opacity:.5;font-size:11px" })
    );
    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.textContent = "▶";
    nextBtn.title = "Next patch";
    const stepPatch = dir => {
      const rows = [...document.querySelectorAll("#librows .librow")];
      if (!rows.length) {
        bankDlg.showModal();
        return;
      }
      const cur = rows.findIndex(r => r.classList.contains("cur"));
      const idx = cur < 0 ? 0 : (cur + dir + rows.length) % rows.length;
      const nm = rows[idx] && rows[idx].querySelector(".nm");
      if (nm) nm.click();
    };
    prevBtn.onclick = () => stepPatch(-1);
    nextBtn.onclick = () => stepPatch(1);
    pickBtn.onclick = () => {
      bankDlg.showModal();
      if ($("bankFilter")) $("bankFilter").focus();
    };
    presetBar.append(prevBtn, pickBtn, nextBtn);

    const stripActs = document.createElement("div");
    stripActs.className = "strip-actions";
    const viewBtn = document.createElement("button");
    viewBtn.id = "toggleViewBtn";
    viewBtn.type = "button";
    viewBtn.title = "Switch between Spacious Inspector and 6-Column Grid";
    stripActs.appendChild(viewBtn);
    const diffBtn = document.createElement("button");
    diffBtn.id = "diffBtn";
    diffBtn.type = "button";
    diffBtn.textContent = "Compare";
    diffBtn.title = "Compare this patch with the stored one, another patch or a file";
    stripActs.appendChild(diffBtn);
    for (const id of ["allSlotsOff", "store", "storebtn"]) if ($(id)) stripActs.appendChild($(id));
    presetStrip.append(presetBar);
    if ($("editStatus")) presetStrip.appendChild($("editStatus"));
    presetStrip.append(stripActs);
    viewGrid.appendChild(presetStrip);

    // Signal Chain Stage (Helix Path Split + square icon nodes on wire)
    const lcdChain = document.createElement("section");
    lcdChain.className = "chain-stage";
    lcdChain.id = "lcdChain";
    lcdChain.setAttribute("aria-label", "Signal chain");
    viewGrid.appendChild(lcdChain);

    // Unified Routing Node Inspector (shown when IN / ROUTE / MIX / OUT is selected)
    const routeInsp = document.createElement("section");
    routeInsp.id = "routeInspector";
    routeInsp.hidden = true;
    viewGrid.appendChild(routeInsp);

    for (const id of ["emptyEditor", "slots", "modPanel", "mstRouting"]) if ($(id)) viewGrid.appendChild($(id));
    m.appendChild(viewGrid);

    // Mount the contents of the 3 drawers as true full-page workspace views
    const mountDrawerToTab = (viewId, title, sub, drawerId) => {
      const wrap = document.createElement("div");
      wrap.id = viewId;
      wrap.className = "tab-view";
      wrap.hidden = true;
      const page = document.createElement("div");
      page.className = "tab-page";
      const head = document.createElement("div");
      head.className = "tab-page-head";
      head.innerHTML = `<h2>${title}</h2><span class="hint">${sub}</span>`;
      page.appendChild(head);
      const dlg = $(drawerId);
      if (dlg) {
        for (const ch of [...dlg.children]) {
          if (ch.classList && ch.classList.contains("drawer-head")) continue;
          page.appendChild(ch);
        }
      }
      wrap.appendChild(page);
      m.appendChild(wrap);
      return wrap;
    };
    const tabViews = {
      grid: viewGrid,
      patches: mountDrawerToTab(
        "viewPatches",
        "Patch Library",
        "Manage local patches, import/export .syx, and share links",
        "libraryDrawer"
      ),
      effects: mountDrawerToTab(
        "viewEffects",
        "Effects on the Pedal",
        "Install, update, and remove custom & stock .ZDL effects over USB",
        "effectsDrawer"
      ),
      nam: mountDrawerToTab(
        "viewNamCab",
        "NAM / Cab IR Loader",
        "Load neural amp captures (.nam) and cabinet impulse responses (.wav)",
        "namCabDrawer"
      )
    };
    const setTab = key => {
      if (!tabViews[key]) return;
      for (const [k, v] of Object.entries(tabViews)) v.hidden = k !== key;
      for (const [k, b] of Object.entries(navTabs)) {
        b.classList.toggle("active", k === key);
        b.setAttribute("aria-selected", String(k === key));
      }
      shell.classList.toggle("full-page", key !== "grid");
      $("toggleSideBtn").style.visibility = key === "grid" ? "visible" : "hidden";
      m.scrollTop = 0;
    };
    for (const [k, b] of Object.entries(navTabs)) b.onclick = () => setTab(k);

    // Loading a patch via Paste Hex returns cleanly to Grid view
    if ($("pastehex")) $("pastehex").addEventListener("click", () => setTab("grid"), true);

    // Keep Modulation collapsed by default so Grid + Inspector fit in 1 viewport
    S.showMod = false;
    if ($("modPanel")) $("modPanel").hidden = true;

    // Row 3: Cortex-Style Bottom Utility Bar (Tuner | Tempo & Tap | DSP | Status)
    const footL = $("mwFootLeft");
    const sep = () => Object.assign(document.createElement("span"), { className: "foot-sep" });
    if ($("tunerOn")) {
      $("tunerOn").textContent = "Tuner";
      footL.appendChild($("tunerOn"));
    }
    if ($("tunerOff")) {
      $("tunerOff").textContent = "Resume";
      footL.appendChild($("tunerOff"));
    }
    footL.appendChild(sep());

    const bpmPill = document.createElement("span");
    bpmPill.className = "bpm-inline";
    bpmPill.id = "bpmPill";
    const bpmLbl0 = document.createElement("span");
    bpmLbl0.textContent = "TEMPO";
    const bpmInput = document.createElement("input");
    bpmInput.id = "bpmInput";
    bpmInput.type = "number";
    bpmInput.min = "40";
    bpmInput.max = "250";
    bpmInput.value = "120";
    bpmInput.setAttribute("aria-label", "Patch BPM");
    const bpmLbl1 = document.createElement("span");
    bpmLbl1.textContent = "BPM";
    const bpmTap = document.createElement("button");
    bpmTap.id = "bpmTap";
    bpmTap.type = "button";
    bpmTap.textContent = "TAP";
    bpmInput.onchange = () => {
      if (E.setPatchTempo) E.setPatchTempo(+bpmInput.value);
    };
    let tapTimes = [];
    bpmTap.onclick = () => {
      const now = performance.now();
      tapTimes = tapTimes.filter(t => now - t < 2200);
      tapTimes.push(now);
      if (tapTimes.length >= 2) {
        const avg = (tapTimes[tapTimes.length - 1] - tapTimes[0]) / (tapTimes.length - 1);
        const bpm = Math.max(40, Math.min(250, Math.round(60000 / avg)));
        bpmInput.value = String(bpm);
        if (E.setPatchTempo) E.setPatchTempo(bpm);
      }
      if ($("tapTempo") && !$("tapTempo").hidden) $("tapTempo").click();
    };
    bpmPill.append(bpmLbl0, bpmInput, bpmLbl1, bpmTap);
    footL.append(bpmPill, sep());
    if ($("dspmeter")) {
      $("dspmeter").onclick = () => {
        if ($("settingsDrawer")) $("settingsDrawer").showModal();
        if ($("dspBudgetSel")) $("dspBudgetSel").focus();
      };
      footL.appendChild($("dspmeter"));
    }

    // Mirror #noticeText into #footNotice cleanly
    const footNotice = $("footNotice"),
      noticeText = $("noticeText");
    if (noticeText && footNotice) {
      const syncNotice = () => {
        footNotice.textContent = noticeText.textContent || "Ready.";
      };
      new MutationObserver(syncNotice).observe(noticeText, { childList: true, characterData: true, subtree: true });
      syncNotice();
    }

    Object.assign(S, { lcdChain, routeInsp, setTab, shell, syncThemePick, themeSel, viewBtn, bpmInput });
  };
})(globalThis);
