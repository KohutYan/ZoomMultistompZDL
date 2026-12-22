/* Visual Patch Diff: two patches side by side, slot by slot. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.diff = function (S) {
    const { $ } = S;
    const { patchesFromBytes, clonePatch, uniqueNameIndex, diffPatches, diffSummary } = root.EditorCore;

    // Visual Patch Diff: any two patches side by side, slot by slot. Sources are the patch being edited, the
    // one stored on the pedal under its number, the pedal's bank, the browser's library and files added here
    // (one patch, or a bank backup with many). Nothing here writes anywhere: it only reads and draws.
    const diffDlg = $("diffDialog"),
      diffFiles = [];
    const decodeRaw = raw => {
      try {
        return raw && raw.length === 146 && E.decodePatch ? clonePatch(E.decodePatch(Array.from(raw))) : null;
      } catch (_) {
        return null;
      }
    };
    function diffSources() {
      const groups = [];
      const cur = E.patch && !E.patch.g1 ? E.patch : null;
      const live = E.midiOut !== undefined && !!E.midiOut;
      const here = [];
      if (cur)
        here.push({ key: "cur", label: "Being edited: " + (cur.name || "Untitled"), get: () => clonePatch(cur) });
      if (live && E.curProg != null && E.libraryRaw[E.curProg])
        here.push({
          key: "stored",
          label: `Stored on the pedal: ${String(E.curProg + 1).padStart(2, "0")} ${(E.library[E.curProg] && E.library[E.curProg].name) || ""}`,
          get: () => decodeRaw(E.libraryRaw[E.curProg])
        });
      if (here.length) groups.push(["This patch", here]);
      if (diffFiles.length)
        groups.push([
          "Added files",
          diffFiles.map((f, i) => ({ key: "file:" + i, label: f.label, get: () => decodeRaw(f.raw) }))
        ]);
      if (E.libraryRaw !== undefined) {
        const n = E.bankSize ? E.bankSize() : 50,
          bank = [];
        for (let i = 0; i < n; i++)
          if (E.libraryRaw[i] && E.libraryRaw[i].length === 146)
            bank.push({
              key: "bank:" + i,
              label: `${String(i + 1).padStart(2, "0")} ${(E.library[i] && E.library[i].name) || ""}`,
              get: () => decodeRaw(E.libraryRaw[i])
            });
        if (bank.length) groups.push(["On the pedal", bank]);
      }
      if (E.LLIB && Array.isArray(E.LLIB.folders) && E.bytesFromB64) {
        const lib = [];
        E.LLIB.folders.forEach((f, fi) =>
          (f.patches || []).forEach((e, k) => {
            if (!e || typeof e.raw !== "string") return;
            lib.push({
              key: `lib:${fi}:${k}`,
              label: `${f.name || "Library"} / ${e.name || "E.patch " + (k + 1)}`,
              get: () => {
                try {
                  return decodeRaw(E.bytesFromB64(e.raw));
                } catch (_) {
                  return null;
                }
              }
            });
          })
        );
        if (lib.length) groups.push(["My library", lib]);
      }
      return groups;
    }
    const DIFF_TAG = {
      same: "Same",
      empty: "Empty",
      changed: "Changed",
      added: "Added",
      removed: "Removed",
      replaced: "Replaced"
    };
    function diffRender() {
      const groups = diffSources(),
        all = groups.flatMap(g => g[1]);
      const fill = (sel, want) => {
        const keep = want || sel.value;
        sel.textContent = "";
        for (const [title, list] of groups) {
          const og = document.createElement("optgroup");
          og.label = title;
          for (const it of list) {
            const o = document.createElement("option");
            o.value = it.key;
            o.textContent = it.label;
            og.appendChild(o);
          }
          sel.appendChild(og);
        }
        if (all.some(x => x.key === keep)) sel.value = keep;
      };
      const A = $("diffA"),
        B = $("diffB");
      fill(A, diffRender.wantA);
      fill(B, diffRender.wantB);
      diffRender.wantA = diffRender.wantB = null;
      const sum = $("diffSum"),
        body = $("diffBody");
      body.textContent = "";
      const sa = all.find(x => x.key === A.value),
        sb = all.find(x => x.key === B.value);
      const pa = sa && sa.get(),
        pb = sb && sb.get();
      if (all.length < 2) {
        sum.textContent =
          "Only one patch to look at so far. Add a file or drop one here, or connect the pedal to compare with what it stores.";
        return;
      }
      if (!pa || !pb) {
        sum.textContent = "One of these could not be read as a patch.";
        return;
      }
      if (sa.key === sb.key) {
        sum.textContent = "Both sides are the same patch. Pick another one on either side.";
        return;
      }
      const d = diffPatches(pa, pb, {
        effectOf: id => (E.BYID !== undefined && E.BYID[id]) || null,
        formatKnobVal: E.formatKnobVal ? E.formatKnobVal : null
      });
      sum.textContent = diffSummary(d);
      const line = (cls, cells) => {
        const r = document.createElement("div");
        r.className = cls;
        for (const c of cells) {
          const x = document.createElement("span");
          if (c && c.cls) x.className = c.cls;
          x.textContent = c && c.cls ? c.t : c;
          r.appendChild(x);
        }
        return r;
      };
      for (const m of d.meta)
        body.appendChild(
          line("diff-row meta changed", [
            { cls: "diff-no", t: m.name },
            { cls: "diff-a", t: m.a },
            { cls: "diff-arrow", t: "→" },
            { cls: "diff-b", t: m.b },
            { cls: "diff-tag", t: "Changed" }
          ])
        );
      for (const r of d.rows) {
        const blk = document.createElement("div");
        blk.className = "diff-slot " + r.kind;
        blk.appendChild(
          line("diff-row " + r.kind, [
            { cls: "diff-no", t: "Slot " + (r.slot + 1) },
            { cls: "diff-a", t: r.a },
            { cls: "diff-arrow", t: r.kind === "same" || r.kind === "empty" ? "=" : "→" },
            { cls: "diff-b", t: r.b },
            { cls: "diff-tag", t: DIFF_TAG[r.kind] }
          ])
        );
        for (const c of r.changes) {
          const row = line("diff-knob", [
            { cls: "diff-kn", t: c.name },
            { cls: "diff-ka", t: c.a }
          ]);
          const bar = document.createElement("span");
          bar.className = "diff-bar";
          if (c.pa != null) {
            bar.style.setProperty("--lo", String(Math.min(c.pa, c.pb)));
            bar.style.setProperty("--hi", String(Math.max(c.pa, c.pb)));
            bar.style.setProperty("--a", String(c.pa));
            bar.style.setProperty("--b", String(c.pb));
            bar.append(document.createElement("i"), document.createElement("u"), document.createElement("b"));
          } else bar.classList.add("none");
          row.appendChild(bar);
          const kb = document.createElement("span");
          kb.className = "diff-kb";
          kb.textContent = c.b;
          row.appendChild(kb);
          blk.appendChild(row);
        }
        body.appendChild(blk);
      }
    }
    function openDiff() {
      const keys = diffSources()
        .flatMap(g => g[1])
        .map(x => x.key);
      const hasStored = keys.includes("stored");
      // The patch number can be unknown (shown as "--") while the buffer has edits: then the bank patch that
      // carries the same name, if there is exactly one, is the likely "before".
      let twin = null;
      if (!hasStored && E.patch && E.library !== undefined) {
        const at = uniqueNameIndex(
          E.patch.name,
          E.library.map((p, i) => (p && E.libraryRaw[i] ? p.name : null))
        );
        if (at >= 0 && keys.includes("bank:" + at)) twin = "bank:" + at;
      }
      diffRender.wantA = hasStored ? "stored" : twin || keys.find(k => k !== "cur") || keys[0];
      diffRender.wantB = keys.includes("cur") ? "cur" : keys[1];
      diffRender();
      if (!diffDlg.open) diffDlg.showModal();
    }
    async function diffAddFiles(files) {
      let added = 0,
        last = null;
      for (const f of files) {
        let list = [];
        try {
          list = patchesFromBytes(new Uint8Array(await f.arrayBuffer()));
        } catch (_) {}
        list.forEach((raw, i) => {
          const p = decodeRaw(raw);
          if (!p) return;
          diffFiles.push({
            label:
              list.length > 1 ? `${f.name} · ${String(i + 1).padStart(2, "0")} ${p.name}` : `${f.name} · ${p.name}`,
            raw
          });
          added++;
          if (last == null) last = "file:" + (diffFiles.length - 1);
        });
      }
      if (!added) {
        $("diffSum").textContent =
          "No patch found in " +
          (files.length === 1 ? files[0].name : "those files") +
          ". A patch file or a bank backup is expected.";
        return;
      }
      diffRender.wantA = last;
      diffRender.wantB = $("diffB").value || "cur";
      diffRender();
    }
    $("diffBtn").onclick = openDiff;
    $("diffDialogClose").onclick = () => diffDlg.close();
    diffDlg.addEventListener("click", e => {
      if (e.target === diffDlg) diffDlg.close();
    });
    $("diffA").onchange = diffRender;
    $("diffB").onchange = diffRender;
    $("diffSwap").onclick = () => {
      diffRender.wantA = $("diffB").value;
      diffRender.wantB = $("diffA").value;
      diffRender();
    };
    $("diffFileBtn").onclick = () => $("diffFile").click();
    $("diffFile").onchange = ev => {
      const fs = [...ev.target.files];
      ev.target.value = "";
      if (fs.length) diffAddFiles(fs);
    };
    if ($("editStatus")) {
      $("editStatus").title = "Show what changed";
      $("editStatus").setAttribute("role", "button");
      $("editStatus").tabIndex = 0;
      $("editStatus").onclick = openDiff;
      $("editStatus").onkeydown = e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDiff();
        }
      };
    }

    Object.assign(S, { diffAddFiles, diffDlg });
  };
})(globalThis);
