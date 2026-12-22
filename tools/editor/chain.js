/* The signal chain on the LCD: slot nodes on a wire, or two buses for Parallel and Split. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.chain = function (S) {
    const { $, say } = S;
    const { CAT_META, catKeyFor, svgIcon } = root.EditorCategories;

    function makeChainNode(s, nSlots, isSplit) {
      const f = E.patch.fx[s];
      const eid = f[1],
        on = !!f[0];
      const e = eid && E.BYID !== undefined ? E.BYID[eid] : null;
      const isCust = e && E.DB.custom && E.DB.custom.some(x => x.id === e.id);
      const ck = e ? catKeyFor({ ...e, _custom: isCust }) : null;
      const meta = ck ? CAT_META[ck] : null;

      const node = document.createElement("div");
      node.className =
        "chain-node" +
        (eid ? "" : " empty") +
        (on ? "" : " off") +
        (s === S.selectedSlot && !S.selectedMstNode ? " sel" : "");
      if (meta) node.style.setProperty("--c", meta.color);
      node.draggable = true;
      node.dataset.slot = String(s);
      node.title = e
        ? `Slot ${s + 1}: ${e.name} — click to edit, drag to swap or move bus`
        : `Slot ${s + 1}: Empty — click or drop effect here`;
      node.ondragstart = ev => {
        ev.dataTransfer.setData("text/plain", "S" + s);
        ev.dataTransfer.effectAllowed = "move";
      };
      node.ondragover = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        node.classList.add("drag-over");
      };
      node.ondragleave = () => node.classList.remove("drag-over");
      node.ondrop = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        node.classList.remove("drag-over");
        const t = ev.dataTransfer.getData("text/plain") || "";
        if (t.startsWith("S")) {
          const from = +t.slice(1);
          if (from !== s && E.slotSwap) E.slotSwap(from, s);
        } else if (t.startsWith("FX:")) {
          const id = +t.slice(3);
          if (E.BYID !== undefined && E.BYID[id] && E.setSlotEffect) {
            S.selectedMstNode = null;
            S.selectedSlot = s;
            E.setSlotEffect(s, E.BYID[id]);
          }
        } else if (t.startsWith("FAV:")) {
          const b = S.favList().find(x => x.key === t.slice(4));
          if (b) S.placeBlock(s, b);
        }
      };
      node.onclick = () => {
        S.selectedMstNode = null;
        S.selectedSlot = s;
        S.syncInspectorCards();
        renderLcdChain();
        S.renderFxBrowser();
        if (E.setActiveSlot)
          try {
            E.setActiveSlot(s, false);
          } catch (_) {}
      };
      const box = document.createElement("div");
      box.className = "chain-box";
      box.innerHTML = meta ? svgIcon(meta.svg) : svgIcon('<path d="M12 6v12M6 12h12"/>');
      if (eid) {
        const led = document.createElement("button");
        led.type = "button";
        led.className = "chain-led" + (on ? " on" : "");
        led.title = on ? "Bypass slot" : "Enable slot";
        led.setAttribute("aria-label", `Toggle slot ${s + 1}`);
        led.onclick = ev => {
          ev.stopPropagation();
          const t = S.slotsEl.querySelectorAll(".slot .toggle")[s];
          if (t) t.click();
        };
        box.appendChild(led);
      }
      const caps = document.createElement("div");
      caps.className = "chain-captions";
      const lbl = document.createElement("div");
      lbl.className = "chain-node-lbl";
      lbl.textContent = e ? e.name : eid ? "0x" + (eid >>> 0).toString(16) : "Empty";
      const sub = document.createElement("div");
      sub.className = "chain-node-sub";
      sub.textContent = e && Number.isFinite(e.cost) ? `${Math.round(e.cost)} DSP` : `Slot ${s + 1}`;
      caps.append(lbl, sub);
      node.append(box, caps);
      return node;
    }

    let drawWiresNow = null;
    let lastChainViewKey = "",
      lastChainSig = "";
    const scheduleWireDraw = () => {
      if (typeof drawWiresNow === "function") requestAnimationFrame(drawWiresNow);
    };
    if (window.ResizeObserver) {
      new ResizeObserver(scheduleWireDraw).observe(S.lcdChain);
    }
    window.addEventListener("resize", scheduleWireDraw);

    // Render Signal Chain Canvas (SVG-wired Serial wire OR Parallel/Split 2-bus loop)
    function renderLcdChain() {
      const hasP = E.patch !== undefined && !!E.patch;
      S.lcdChain.hidden = !hasP;
      if (!hasP) {
        drawWiresNow = null;
        return;
      }
      const bpm = E.patch.tempo || 120;
      if (document.activeElement !== S.bpmInput) S.bpmInput.value = String(bpm);
      const nSlots = E.patch.g1 ? 5 : 6;
      if (S.selectedSlot >= nSlots) S.selectedSlot = 0;
      const mv = S.curMstVal(),
        zones = S.curMstZones();
      const isPar = mv.mode === 1 || mv.mode === 2;
      const live = S.isLiveMst();
      const stereoIn = !live || (E.mstStereo && E.mstStereo());
      const inputSel = live ? document.querySelector("#mstRouting .mst-setup select") : null;
      // Elements are rebuilt only when the layout changes. Selection, bypass, mode and mute states are
      // patched in place: recreating the node under the cursor drops its hover and replays the CSS
      // transition, which showed as a flicker on every click.
      const sendTxt = E.mstPan ? E.mstPan(mv.send) : "AB";
      const xfTxt = E.mstPan ? E.mstPan(mv.xf) : "AB";
      const fxNow = E.patch.fx.slice(0, nSlots);
      const structSig = JSON.stringify([
        nSlots,
        fxNow.map(f => {
          const e = f[1] && E.BYID !== undefined ? E.BYID[f[1]] : null;
          return [f[1], e ? e.name : "", e ? e.cost : 0];
        }),
        isPar,
        isPar ? [zones, sendTxt, xfTxt] : 0
      ]);
      const headSig = [live, stereoIn, !!inputSel].join();
      const viewKey = [
        mv.mode,
        S.selectedMstNode || "",
        S.selectedSlot,
        E.patch.fx[S.selectedSlot] ? E.patch.fx[S.selectedSlot][1] : 0,
        isPar ? zones.join(",") : ""
      ].join("|");
      const revealSel = viewKey !== lastChainViewKey;
      lastChainViewKey = viewKey;
      const reveal = wrap => {
        if (!revealSel || !wrap) return;
        const sel = wrap.querySelector(".chain-node.sel, .chain-io.sel, .helix-diamond.sel");
        if (!sel) return;
        const wr = wrap.getBoundingClientRect(),
          sr = sel.getBoundingClientRect(),
          pad = 24;
        if (sr.left < wr.left + pad) wrap.scrollLeft -= wr.left + pad - sr.left;
        else if (sr.right > wr.right - pad) wrap.scrollLeft += sr.right - (wr.right - pad);
      };
      const patchState = () => {
        const m = S.curMstVal();
        S.lcdChain.querySelectorAll(".chain-node[data-slot]").forEach(n => {
          const sl = +n.dataset.slot,
            on = !!E.patch.fx[sl][0];
          n.classList.toggle("sel", sl === S.selectedSlot && !S.selectedMstNode);
          n.classList.toggle("off", !on);
          const led = n.querySelector(".chain-led");
          if (led) {
            led.classList.toggle("on", on);
            led.title = on ? "Bypass slot" : "Enable slot";
          }
        });
        S.lcdChain
          .querySelectorAll("[data-node]")
          .forEach(el => el.classList.toggle("sel", S.selectedMstNode === el.dataset.node));
        S.lcdChain.querySelectorAll(".mode-seg button").forEach((bt, i) => bt.classList.toggle("on", m.mode === i));
        S.lcdChain.querySelectorAll(".helix-bus[data-mute]").forEach(bus => {
          bus.classList.toggle("muted", !!m[bus.dataset.mute]);
          const mb = bus.querySelector('[data-ms="m"]'),
            sb = bus.querySelector('[data-ms="s"]');
          if (mb) mb.classList.toggle("on", !!m[bus.dataset.mute]);
          if (sb) sb.classList.toggle("on", m.solo === +sb.dataset.solo);
        });
        const st = S.lcdChain.querySelector(".chain-head-status");
        if (st)
          st.textContent = S.selectedMstNode
            ? `INSPECTING ${S.selectedMstNode.toUpperCase()}`
            : `SLOT ${S.selectedSlot + 1} OF ${nSlots}`;
        const mb = S.lcdChain.querySelector(".chain-mod-btn");
        if (mb) mb.textContent = S.showMod ? "Hide LFO" : "Modulation";
      };
      let head = S.lcdChain.querySelector(".chain-stage-head");
      const oldScroll = S.lcdChain.querySelector(".chain-scroll");
      if (structSig === lastChainSig && head && head.dataset.sig === headSig && oldScroll) {
        patchState();
        if (typeof drawWiresNow === "function") drawWiresNow();
        reveal(oldScroll);
        return;
      }
      lastChainSig = structSig;
      const prevScrollLeft = oldScroll ? oldScroll.scrollLeft : 0;
      const settleScroll = wrap => {
        wrap.scrollLeft = prevScrollLeft;
        patchState();
        reveal(wrap);
      };

      if (oldScroll) oldScroll.remove();
      if (!head || head.dataset.sig !== headSig) {
        S.lcdChain.innerHTML = "";
        head = document.createElement("div");
        head.className = "chain-stage-head";
        head.dataset.sig = headSig;
        const hL = document.createElement("div");
        hL.className = "chain-head-left";
        const tag = document.createElement("span");
        tag.className = "live-tag";
        tag.textContent = "SIGNAL CHAIN";
        const seg = document.createElement("div");
        seg.className = "mode-seg";
        seg.setAttribute("role", "group");
        seg.setAttribute("aria-label", "Routing mode");
        [
          ["Serial", 0],
          ["Parallel", 1],
          ["Split", 2]
        ].forEach(([lbl, idx]) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = lbl;
          const blocked = idx === 2 && !stereoIn;
          if (blocked) {
            b.classList.add("needs-stereo");
            b.title = "Split sends L to Bus A and R to Bus B, so it needs stereo input";
          }
          b.onclick = () => {
            if (blocked) {
              if (E.banner)
                E.banner(
                  "Split needs stereo input: set SETTINGS > INPUT to Stereo on the pedal, then switch IN: MONO to IN: STEREO next to the mode buttons."
                );
              return;
            }
            S.setRoutingParam("mode", idx, false);
          };
          seg.appendChild(b);
        });
        hL.append(tag, seg);
        if (live && inputSel) {
          // Mirrors the pedal's SETTINGS > INPUT (it cannot be read over USB); Mode is scaled to it.
          const inBtn = document.createElement("button");
          inBtn.type = "button";
          inBtn.className = "chain-in-mode";
          inBtn.textContent = stereoIn ? "In: Stereo" : "In: Mono";
          inBtn.title = "Must match SETTINGS > INPUT on the pedal. Split is offered only with Stereo. Click to switch.";
          inBtn.onclick = () => {
            inputSel.value = stereoIn ? "mono" : "stereo";
            inputSel.dispatchEvent(new Event("change"));
            renderLcdChain();
            S.renderRouteInspector();
          };
          hL.appendChild(inBtn);
        }

        const hR = document.createElement("div");
        hR.className = "chain-head-right";
        const modBtn = document.createElement("button");
        modBtn.type = "button";
        modBtn.className = "chain-mod-btn";
        modBtn.style.cssText = "min-height:24px;padding:0 9px;font-size:10px";
        modBtn.onclick = () => {
          S.showMod = !S.showMod;
          if ($("modPanel")) $("modPanel").hidden = !S.showMod;
          renderLcdChain();
        };
        hR.append(Object.assign(document.createElement("span"), { className: "chain-head-status" }), modBtn);
        head.append(hL, hR);
        S.lcdChain.appendChild(head);
      }

      const scrollWrap = document.createElement("div");
      scrollWrap.className = "chain-scroll";
      const body = document.createElement("div");
      body.className = "chain-body";
      scrollWrap.appendChild(body);
      const SVGNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(SVGNS, "svg");
      svg.setAttribute("class", "chain-svg");
      svg.setAttribute("aria-hidden", "true");
      body.appendChild(svg);

      const makeIo = (lbl, key) => {
        const el = document.createElement("div");
        el.className = "chain-io" + (S.selectedMstNode === key ? " sel" : "");
        el.dataset.node = key;
        el.textContent = lbl;
        el.title = `Click to inspect ${lbl} level`;
        el.onclick = () => {
          S.selectedMstNode = S.selectedMstNode === key ? null : key;
          S.syncInspectorCards();
          renderLcdChain();
          S.renderRouteInspector();
        };
        return el;
      };

      if (!isPar) {
        const wire = document.createElement("div");
        wire.className = "chain-wire-wrap";
        const inEl = makeIo("IN", "in"),
          outEl = makeIo("OUT", "out");
        wire.appendChild(inEl);
        for (let s = 0; s < nSlots; s++) wire.appendChild(makeChainNode(s, nSlots, false));
        wire.appendChild(outEl);
        body.appendChild(wire);
        S.lcdChain.appendChild(scrollWrap);
        settleScroll(scrollWrap);
        drawWiresNow = () => {
          const br = body.getBoundingClientRect();
          if (!br.width) return;
          const ir = inEl.getBoundingClientRect(),
            or = outEl.getBoundingClientRect();
          const y = ((ir.top + ir.bottom) / 2 - br.top).toFixed(1);
          const x1 = (ir.right - br.left).toFixed(1),
            x2 = (or.left - br.left).toFixed(1);
          svg.innerHTML = `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="var(--line-hover)" stroke-width="2.2" stroke-linecap="round"/>`;
        };
        drawWiresNow();
        return;
      }

      // Helix Path Split view: IN -> [Pre] -> <ROUTE> -> (Bus A / Bus B) -> <MIX> -> [Post] -> OUT
      const hWrap = document.createElement("div");
      hWrap.className = "helix-wrap";
      const makeDiamond = (lbl, sub, key) => {
        const w = document.createElement("div");
        w.className = "helix-diamond-wrap";
        const d = document.createElement("div");
        d.className = "helix-diamond" + (S.selectedMstNode === key ? " sel" : "");
        d.dataset.node = key;
        d.title = `Click to inspect ${lbl} settings`;
        d.innerHTML = `<span class="helix-diamond-in">${lbl}<small>${sub}</small></span>`;
        d.onclick = () => {
          S.selectedMstNode = S.selectedMstNode === key ? null : key;
          S.syncInspectorCards();
          renderLcdChain();
          S.renderRouteInspector();
        };
        w.appendChild(d);
        return { wrap: w, diamond: d };
      };
      const pickEmptyIntoZone = z => {
        const emptyIdx = E.patch.fx.findIndex((f, i) => i < nSlots && !f[1]);
        if (emptyIdx >= 0) {
          S.selectedMstNode = null;
          S.selectedSlot = emptyIdx;
          S.moveSlotToZone(emptyIdx, z);
          S.syncInspectorCards();
          renderLcdChain();
          const card = S.slotsEl.querySelectorAll(".slot")[emptyIdx];
          const sel = card && (card.querySelector(".sel-row>select") || card.querySelector("select"));
          if (sel && E.openFxPicker) E.openFxPicker(emptyIdx, sel);
        }
      };
      const bindZoneDrop = (el, z) => {
        el.ondragover = ev => {
          ev.preventDefault();
          el.classList.add("drag-over");
        };
        el.ondragleave = () => el.classList.remove("drag-over");
        el.ondrop = ev => {
          ev.preventDefault();
          el.classList.remove("drag-over");
          const t = ev.dataTransfer.getData("text/plain") || "";
          if (t.startsWith("S")) {
            S.moveSlotToZone(+t.slice(1), z);
          } else if (t.startsWith("FAV:")) {
            say("Drop a favorite block onto a slot: it replaces what is there.");
          } else if (t.startsWith("FX:")) {
            const id = +t.slice(3);
            const emptyIdx = E.patch.fx.findIndex((f, i) => i < nSlots && !f[1]);
            // No free slot: refuse instead of silently replacing whichever slot happens to be selected.
            if (emptyIdx < 0) {
              const zn = ["Pre", "Bus A", "Bus B", "Post"][z];
              if (E.banner) E.banner(`No free slot for ${zn} — drop the effect onto a slot to replace it.`);
              return;
            }
            const target = emptyIdx;
            if (E.BYID !== undefined && E.BYID[id] && E.setSlotEffect) {
              S.selectedMstNode = null;
              S.selectedSlot = target;
              E.setSlotEffect(target, E.BYID[id]);
              S.moveSlotToZone(target, z);
            }
          }
        };
      };
      const zoneSlots = z =>
        Array.from({ length: nSlots }, (_, i) => i).filter(i => E.patch.fx[i][1] && (zones[i] & 3) === z);
      const hasFreeSlot = E.patch.fx.some((f, i) => i < nSlots && !f[1]);
      const makePlus = z => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "helix-drop-plus";
        b.textContent = "+";
        b.title = `Add or drop an effect into ${["Pre", "Bus A", "Bus B", "Post"][z]}`;
        b.onclick = () => pickEmptyIntoZone(z);
        return b;
      };

      const preEl = document.createElement("div");
      preEl.className = "helix-zone";
      preEl.innerHTML = '<span class="helix-zone-lbl">PRE</span>';
      const preList = zoneSlots(0);
      if (preList.length) preList.forEach(s => preEl.appendChild(makeChainNode(s, nSlots, true)));
      else if (hasFreeSlot) preEl.appendChild(makePlus(0));
      bindZoneDrop(preEl, 0);

      const buses = document.createElement("div");
      buses.className = "helix-buses";
      const makeBus = (z, name, color, muteKey, soloIdx) => {
        const bus = document.createElement("div");
        bus.className = "helix-bus" + (mv[muteKey] ? " muted" : "");
        bus.style.setProperty("--bus-c", color);
        bus.dataset.mute = muteKey;
        const bh = document.createElement("div");
        bh.className = "helix-bus-head";
        const ms = document.createElement("span");
        ms.className = "helix-bus-ms";
        if (hasFreeSlot) {
          const ab = document.createElement("button");
          ab.type = "button";
          ab.textContent = "+";
          ab.title = `Add effect to ${name}`;
          ab.onclick = e => {
            e.stopPropagation();
            pickEmptyIntoZone(z);
          };
          ms.appendChild(ab);
        }
        const mb = document.createElement("button");
        mb.type = "button";
        mb.textContent = "M";
        mb.title = `Mute ${name}`;
        if (mv[muteKey]) mb.classList.add("on");
        mb.dataset.ms = "m";
        mb.onclick = e => {
          e.stopPropagation();
          S.setRoutingParam(muteKey, S.curMstVal()[muteKey] ? 0 : 1, false);
        };
        const sb = document.createElement("button");
        sb.type = "button";
        sb.textContent = "S";
        sb.title = `Solo ${name}`;
        if (mv.solo === soloIdx) sb.classList.add("on");
        sb.dataset.ms = "s";
        sb.dataset.solo = String(soloIdx);
        sb.onclick = e => {
          e.stopPropagation();
          S.setRoutingParam("solo", S.curMstVal().solo === soloIdx ? 0 : soloIdx, false);
        };
        ms.append(mb, sb);
        bh.append(Object.assign(document.createElement("span"), { textContent: name }), ms);
        bus.appendChild(bh);
        const list = zoneSlots(z);
        if (list.length) list.forEach(s => bus.appendChild(makeChainNode(s, nSlots, true)));
        else if (hasFreeSlot) bus.appendChild(makePlus(z));
        bindZoneDrop(bus, z);
        return bus;
      };
      const busAEl = makeBus(1, "BUS A", "var(--cat-reverb)", "muteA", 1);
      const busBEl = makeBus(2, "BUS B", "var(--cat-delay)", "muteB", 2);
      buses.append(busAEl, busBEl);

      const postEl = document.createElement("div");
      postEl.className = "helix-zone";
      postEl.innerHTML = '<span class="helix-zone-lbl">POST</span>';
      const postList = zoneSlots(3);
      if (postList.length) postList.forEach(s => postEl.appendChild(makeChainNode(s, nSlots, true)));
      else if (hasFreeSlot) postEl.appendChild(makePlus(3));
      bindZoneDrop(postEl, 3);

      const inEl = makeIo("IN", "in"),
        outEl = makeIo("OUT", "out");
      const routeObj = makeDiamond("ROUTE", sendTxt, "route"),
        mixObj = makeDiamond("MIX", xfTxt, "mix");
      hWrap.append(inEl, preEl, routeObj.wrap, buses, mixObj.wrap, postEl, outEl);
      body.appendChild(hWrap);
      S.lcdChain.appendChild(scrollWrap);
      settleScroll(scrollWrap);

      drawWiresNow = () => {
        const br = body.getBoundingClientRect();
        if (!br.width) return;
        const ir = inEl.getBoundingClientRect(),
          or = outEl.getBoundingClientRect();
        const rr = routeObj.diamond.getBoundingClientRect(),
          mr = mixObj.diamond.getBoundingClientRect();
        const mainY = (ir.top + ir.bottom) / 2 - br.top;
        const busCenterY = bus => {
          const target = bus.querySelector(".chain-box, .helix-drop-plus");
          if (target) {
            const r = target.getBoundingClientRect();
            return (r.top + r.bottom) / 2 - br.top;
          }
          const r = bus.getBoundingClientRect(),
            cs = getComputedStyle(bus);
          const pt = parseFloat(cs.paddingTop) || 30,
            pb = parseFloat(cs.paddingBottom) || 36;
          return r.top - br.top + pt + (r.height - pt - pb) / 2;
        };
        const ay = busCenterY(busAEl),
          by = busCenterY(busBEl);
        const ar = busAEl.getBoundingClientRect();
        const bx1 = ar.left - br.left,
          bx2 = ar.right - br.left;
        const rx1 = rr.left - br.left + 2,
          rx2 = rr.right - br.left - 2;
        const mx1 = mr.left - br.left + 2,
          mx2 = mr.right - br.left - 2;
        const ix2 = ir.right - br.left,
          ox1 = or.left - br.left;
        const dL = Math.max(14, (bx1 - rx2) * 0.5),
          dR = Math.max(14, (mx1 - bx2) * 0.5);
        const mw = S.curMstVal();
        const muteA = !!mw.muteA || mw.solo === 2,
          muteB = !!mw.muteB || mw.solo === 1;
        const pathA = `M ${rx2.toFixed(1)} ${mainY.toFixed(1)} C ${(rx2 + dL).toFixed(1)} ${mainY.toFixed(1)}, ${(bx1 - dL).toFixed(1)} ${ay.toFixed(1)}, ${bx1.toFixed(1)} ${ay.toFixed(1)} L ${bx2.toFixed(1)} ${ay.toFixed(1)} C ${(bx2 + dR).toFixed(1)} ${ay.toFixed(1)}, ${(mx1 - dR).toFixed(1)} ${mainY.toFixed(1)}, ${mx1.toFixed(1)} ${mainY.toFixed(1)}`;
        const pathB = `M ${rx2.toFixed(1)} ${mainY.toFixed(1)} C ${(rx2 + dL).toFixed(1)} ${mainY.toFixed(1)}, ${(bx1 - dL).toFixed(1)} ${by.toFixed(1)}, ${bx1.toFixed(1)} ${by.toFixed(1)} L ${bx2.toFixed(1)} ${by.toFixed(1)} C ${(bx2 + dR).toFixed(1)} ${by.toFixed(1)}, ${(mx1 - dR).toFixed(1)} ${mainY.toFixed(1)}, ${mx1.toFixed(1)} ${mainY.toFixed(1)}`;
        svg.innerHTML =
          `<line x1="${ix2.toFixed(1)}" y1="${mainY.toFixed(1)}" x2="${rx1.toFixed(1)}" y2="${mainY.toFixed(1)}" stroke="var(--line-hover)" stroke-width="2.2" stroke-linecap="round"/>` +
          `<path d="${pathA}" fill="none" stroke="var(--cat-reverb)" stroke-width="${muteA ? 1.8 : 2.4}" stroke-opacity="${muteA ? 0.3 : 0.85}" ${muteA ? 'stroke-dasharray="5 5"' : ""} stroke-linecap="round"/>` +
          `<path d="${pathB}" fill="none" stroke="var(--cat-delay)" stroke-width="${muteB ? 1.8 : 2.4}" stroke-opacity="${muteB ? 0.3 : 0.85}" ${muteB ? 'stroke-dasharray="5 5"' : ""} stroke-linecap="round"/>` +
          `<line x1="${mx2.toFixed(1)}" y1="${mainY.toFixed(1)}" x2="${ox1.toFixed(1)}" y2="${mainY.toFixed(1)}" stroke="var(--line-hover)" stroke-width="2.2" stroke-linecap="round"/>`;
      };
      drawWiresNow();
    }

    Object.assign(S, { renderLcdChain });
  };
})(globalThis);
