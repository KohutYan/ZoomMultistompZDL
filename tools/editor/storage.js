/* The Effects page's three views. "Library" is shop.js: what can be put on the pedal. "NAM / Cab" is the
   engine's card for amp captures and cabinets. "On the pedal" is here:
   how full the pedal is, every effect on it with its size and the stored patches that use it, and removing
   several at once. Reading, writing and every check are the engine's; its rarer tools (Zoom's updater, a
   file, the clash check, a restore) are the column beside the list, as Share is on the Patches page. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.storage = function (S) {
    const { $ } = S;
    const { effectUse } = root.EditorCore;
    const { CAT_META, catKeyFor, svgIcon } = root.EditorCategories;
    const view = $("viewEffects"),
      page = view && view.querySelector(".tab-page"),
      shop = $("shopPanel");
    if (!page || !shop) return;

    /* ---------- The switch ---------- */

    const MODE_KEY = "pe-effects-mode-v1";
    const seg = document.createElement("div");
    seg.className = "fxp-modes";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Effects page");
    seg.innerHTML =
      '<button type="button" data-mode="library">Library</button><button type="button" data-mode="pedal">On the pedal</button>' +
      '<button type="button" data-mode="nam">NAM / Cab</button>';
    shop.before(seg);
    const setMode = mode => {
      view.dataset.mode = mode;
      for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
      try {
        localStorage.setItem(MODE_KEY, mode);
      } catch (_) {}
    };
    seg.onclick = ev => {
      const b = ev.target.closest("button");
      if (b) setMode(b.dataset.mode);
    };

    /* ---------- The card ---------- */

    const card = document.createElement("section");
    card.id = "fxPedal";
    card.className = "pp-col fxp";
    card.innerHTML =
      '<div class="pp-head"><h3>On the pedal</h3><span class="pp-count" id="fxpCount"></span>' +
      '<span class="pp-tools" id="fxpTools"></span></div>' +
      '<div class="fxp-room" id="fxpRoom" hidden><span id="fxpBlocks"></span>' +
      '<span class="fxp-bar" role="meter" aria-label="Pedal storage" aria-valuemin="0"><i></i></span><span id="fxpFiles"></span></div>' +
      '<div class="fxp-filters" id="fxpFilters" role="group" aria-label="Show"></div>' +
      '<div class="fxp-sel" id="fxpSel"></div>' +
      '<div class="pp-list" id="fxpList"></div>';
    const cols = document.createElement("div");
    cols.id = "fxPedalPage";
    cols.className = "pp fxp-page";
    cols.appendChild(card);
    shop.after(cols);
    // The engine's save link and status line belong to this view; its progress bar shows in both
    for (const id of ["fxSave", "fxStatus"]) if ($(id)) card.appendChild($(id));

    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    };

    /* ---------- The column of tools: the engine's own boxes, one open at a time ---------- */

    const tools = el("section", "pp-col fxp-tools");
    tools.id = "fxTools";
    const toolsHead = el("div", "pp-head");
    toolsHead.appendChild(el("h3", "", "Add and restore"));
    tools.appendChild(toolsHead);
    for (const [inside, title, note, icon] of [
      [
        "fxUpdater",
        "Zoom's own effects",
        "Put them back from Zoom's updater",
        '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'
      ],
      ["fxFile", "Install a file", "A .zdl from your computer", '<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6"/>'],
      [
        "fxCheckFiles",
        "Check files",
        "See clashes before installing",
        '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4"/>'
      ],
      ["fxRestoreFile", "Restore a backup", "Put back the effects you saved", '<path d="M4 12a8 8 0 1 0 3-6M4 4v4h4"/>']
    ]) {
      const box = $(inside) && $(inside).closest("details");
      if (!box) continue;
      box.classList.add("fxp-tool");
      box.name = "fxp-tool";
      const text = el("span", "fxp-tool-txt");
      text.append(el("b", "", title), el("small", "", note));
      const head = box.querySelector("summary");
      head.innerHTML = svgIcon(icon);
      head.append(text);
      head.insertAdjacentHTML("beforeend", svgIcon('<path d="M9 6l6 6-6 6"/>'));
      tools.appendChild(box);
    }
    cols.appendChild(el("div", "pp-side")).appendChild(tools);

    const proxy = (id, text, title) => {
      const b = el("button", "", text);
      b.type = "button";
      b.title = title;
      b.dataset.engine = id;
      b.onclick = () => $(id) && $(id).click();
      $("fxpTools").appendChild(b);
    };
    proxy("fxUpdateAll", "Update all", "Update every effect of this project that has a newer build");
    proxy("fxScan", "Read again", "Read the pedal's file list again");
    proxy(
      "fxBackup",
      "Back up all files",
      "Read every file from the pedal into a zip: what to restore from if anything goes wrong"
    );

    const FILTERS = [
      ["all", "All", () => true],
      ["unused", "Unused", r => r.known && !r.patches.length],
      ["custom", "Custom", r => r.kind !== "zoom"],
      ["zoom", "Zoom", r => r.kind === "zoom"]
    ];
    let filter = "all",
      drawn = "";
    const selected = new Set(); // file names

    // One row per effect file: what it is, what uses it, whether it can be removed here
    function rows() {
      const files = E.midiOut && E.fsFiles ? E.fsFiles.files : [];
      const n = E.bankSize ? E.bankSize() : 50;
      const bank = (E.library || []).slice(0, n);
      const known = bank.filter(Boolean).length === n; // with patches unread, nothing can be called unused
      const use = effectUse(bank, E.patch);
      const custom = new Set(((E.DB && E.DB.custom) || []).map(e => e.id >>> 0));
      return files
        .filter(f => /\.ZDL$/i.test(f.name))
        .map(f => {
          const id = f.info ? E.fsPatchId(f.info) : 0;
          const zoom = f.info ? E.fsZoomOf(f.name, f.info) : null;
          const ours = !!f.info && E.fsOurs(f.name, f.info);
          const e = zoom || (id && E.BYID && E.BYID[id]) || null;
          return {
            file: f.name,
            name: e ? e.name : f.name.replace(/\.ZDL$/i, ""),
            cat: e ? catKeyFor({ ...e, _custom: !zoom && custom.has(id) }) : null,
            blocks: E.fsBlocks(f.size),
            kind: zoom ? "zoom" : ours ? "ours" : "other",
            removable: !!zoom || ours,
            known: known && !!id,
            patches: use.get(id) || []
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    }
    const useText = r => {
      if (!r.known) return "";
      const stored = r.patches.filter(p => p >= 0).map(p => p + 1);
      if (!r.patches.length) return "unused";
      if (!stored.length) return "in the patch being edited";
      return stored.length > 4
        ? `in ${stored.length} patches`
        : `in patch${stored.length > 1 ? "es" : ""} ${stored.map(p => String(p).padStart(2, "0")).join(", ")}`;
    };

    function draw() {
      const all = rows();
      const writable = !!E.midiOut && !E.READ_ONLY;
      const room = E.midiOut && E.fsRoom ? E.fsRoom() : null;
      for (const name of [...selected]) if (!all.some(r => r.file === name && r.removable)) selected.delete(name);
      for (const b of $("fxpTools").children) {
        const src = $(b.dataset.engine);
        b.disabled = !E.midiOut || !!(src && src.disabled);
        if (b.dataset.engine === "fxUpdateAll") b.hidden = !src || src.hidden;
      }
      // Without a pedal the list says so itself: no tools that cannot work, and not the same words twice
      card.classList.toggle("offline", !E.midiOut);
      const line = $("fxStatus");
      if (line) line.classList.toggle("idle", !E.midiOut && /^Connect, then read/.test(line.textContent));
      const sig = JSON.stringify([all, writable, room, filter, [...selected], !!E.midiOut]);
      if (sig === drawn) return;
      drawn = sig;

      $("fxpCount").textContent = !E.midiOut ? "" : all.length ? `${all.length} effects` : "not read yet";
      $("fxpRoom").hidden = !room;
      if (room) {
        $("fxpBlocks").textContent = `${room.used} of ${room.blocks} blocks used`;
        $("fxpFiles").textContent = `${room.files} of ${room.maxFiles} files`;
        const bar = card.querySelector(".fxp-bar");
        bar.setAttribute("aria-valuemax", room.blocks);
        bar.setAttribute("aria-valuenow", room.used);
        bar.firstChild.style.width = Math.min(100, (room.used / room.blocks) * 100) + "%";
        bar.classList.toggle("full", room.used / room.blocks > 0.93);
      }

      const filters = $("fxpFilters");
      filters.textContent = "";
      filters.hidden = !all.length;
      for (const [key, label, test] of FILTERS) {
        const b = el("button", "", label);
        b.type = "button";
        b.append(el("small", "", String(all.filter(test).length)));
        b.setAttribute("aria-pressed", String(key === filter));
        b.onclick = () => {
          filter = key;
          draw();
        };
        filters.appendChild(b);
      }

      const shown = all.filter(FILTERS.find(f => f[0] === filter)[2]);
      const can = shown.filter(r => r.removable);
      const picked = all.filter(r => selected.has(r.file));
      const sel = $("fxpSel");
      sel.textContent = "";
      sel.hidden = !can.length || !writable;
      const every = el("label", "fxp-every");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = can.length > 0 && can.every(r => selected.has(r.file));
      box.indeterminate = !box.checked && can.some(r => selected.has(r.file));
      box.onchange = () => {
        for (const r of can)
          if (box.checked) selected.add(r.file);
          else selected.delete(r.file);
        draw();
      };
      every.append(box, "Select all shown");
      sel.appendChild(every);
      if (picked.length) {
        const used = new Set(picked.flatMap(r => r.patches.filter(p => p >= 0)));
        const blocks = picked.reduce((t, r) => t + r.blocks, 0);
        sel.append(el("span", "fxp-sum", `${picked.length} selected · frees ${blocks} blocks`));
        if (used.size)
          sel.append(el("span", "fxp-warn", `${used.size} ${used.size > 1 ? "patches use" : "patch uses"} them`));
        const b = el("button", "danger", `Remove ${picked.length}`);
        b.type = "button";
        b.title = "Remove the selected effects from the pedal. It asks first, and needs a power-cycle afterwards";
        b.onclick = () =>
          E.midiAction(() =>
            E.fsRemoveMany(
              picked.map(r => r.file),
              { mixed: true }
            )
          )();
        sel.append(b);
      }

      const list = $("fxpList"),
        scroll = list.scrollTop;
      list.textContent = "";
      if (!E.midiOut) {
        const none = el("div", "fxp-none");
        const go = el("button", "primary", "Connect");
        go.type = "button";
        go.onclick = () => $("connect") && $("connect").click();
        none.append(el("p", "", "Connect a pedal to see its effects and free space."), go);
        list.appendChild(none);
      } else if (!shown.length)
        list.appendChild(
          el(
            "p",
            "pp-empty",
            !all.length
              ? "The pedal's files have not been read yet."
              : filter === "unused"
                ? all.some(r => r.known)
                  ? "Every effect on the pedal is used by a patch."
                  : "Read all the pedal's patches first (Patches page): until then nothing can be called unused."
                : "None."
          )
        );
      for (const r of shown) {
        const row = el("label", "pp-row fxp-row");
        const tick = document.createElement("input");
        tick.type = "checkbox";
        tick.checked = selected.has(r.file);
        tick.disabled = !r.removable || !writable;
        tick.setAttribute("aria-label", "Select " + r.name);
        tick.onchange = () => {
          if (tick.checked) selected.add(r.file);
          else selected.delete(r.file);
          draw();
        };
        const dot = el("i", "pp-dot");
        if (r.cat && CAT_META[r.cat]) dot.style.setProperty("--c", CAT_META[r.cat].color);
        row.append(tick, dot, el("b", "", r.name));
        if (r.kind === "zoom") row.append(el("span", "shop-chip", "Zoom"));
        if (r.kind === "other") {
          row.append(el("span", "shop-chip", "Other maker"));
          row.title =
            "Another maker's effect: remove it with the tool that installed it. The editor could not put it back";
        }
        row.append(el("span", "fxp-use" + (r.known && !r.patches.length ? " none" : ""), useText(r)));
        row.append(el("span", "fxp-size", `${r.blocks} bl.`));
        list.appendChild(row);
      }
      list.scrollTop = scroll;
    }

    let saved = "library";
    try {
      const last = localStorage.getItem(MODE_KEY);
      if (last === "pedal" || last === "nam") saved = last;
    } catch (_) {}
    view.classList.add("fxp-on");
    setMode(saved);
    draw();
    Object.assign(S, { syncStorage: draw, setEffectsMode: setMode });
  };
})(globalThis);
