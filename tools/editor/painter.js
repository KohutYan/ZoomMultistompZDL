/* A picture of one's own for a NAM capture, a cab or one of this project's effects: drawn by hand, made from
   an image, or both.

   The window changes one part of the pedal's screen, the one above the knobs. For a capture or a cab that is
   the dark panel (CoverArt.PANEL), and what comes out is text that stands where an icon's id stands
   (CoverArt.packArt), so the file, its thumbnail and the editor's own pictures follow without knowing about
   this window. For an effect it is the whole width above the knobs' names, and the engine keeps the picture
   and puts it into the file when it writes it. `job` holds what differs between the two.

   A file has only so much room for its picture, and the more detail, the more it takes: the meter shows it.

   A picture is a base (the icon it started from, or an image turned to dots) and the drawing over it. They
   stay apart while the window is open, so an image can still be moved or made lighter after drawing on it. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.painter = function (S) {
    const { $, say } = S;
    const { pictureRoom, bitLine, bitRect, bitOval, bitArea, bitsFromGray, bitsOver, bitsFlip } = root.EditorCore;
    const Art = () => root.CoverArt; // loaded after this file

    const CELL_W = 5,
      CELL_H = 7, // the pedal's pixels are 1.4 times as tall as they are wide
      SMALLEST = 0.08; // the closest an image can be looked at: this part of its full view
    const TOOLS = [
      ["pen", "Pen (right button erases)", '<path d="M4 20l4-1L20 7l-3-3L5 16z"/>'],
      ["erase", "Eraser", '<path d="M9 20h11M4 14L13 5l6 6-9 9H8z"/>'],
      ["line", "Line", '<path d="M5 19L19 5"/>'],
      ["rect", "Rectangle", '<path d="M4 6h16v12H4z"/>'],
      ["oval", "Oval", '<circle cx="12" cy="12" r="8"/>'],
      ["fill", "Fill an area", '<path d="M4 12l8-8 8 8-8 8zM4 12h16"/>'],
      ["text", "Text", '<path d="M5 7V4h14v3M12 4v16M9 20h6"/>']
    ];
    const ACTS = [
      ["flip", "Flip left to right", '<path d="M12 3v18M9 7l-5 10h5zM15 7l5 10h-5z"/>'],
      [
        "invert",
        "Swap light and dark",
        '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'
      ],
      ["undo", "Undo", '<path d="M9 7l-5 5 5 5M4 12h10a5 5 0 0 1 0 10"/>'],
      ["redo", "Redo", '<path d="M15 7l5 5-5 5M20 12H10a5 5 0 0 0 0 10"/>'],
      ["clear", "Clear everything", '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>']
    ];
    const SLIDERS = [
      ["zoom", "Zoom"],
      ["brightness", "Brightness"],
      ["contrast", "Contrast"],
      ["dots", "Dots"]
    ];
    const button = ([id, label, icon], attr) =>
      `<button type="button" data-${attr}="${id}" title="${label}" aria-label="${label}"${attr === "tool" ? ' aria-pressed="false"' : ""}>` +
      `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></button>`;

    const dlg = document.createElement("dialog");
    dlg.id = "painterDialog";
    dlg.setAttribute("aria-labelledby", "painterTitle");
    dlg.innerHTML =
      '<h2 id="painterTitle">Screen picture</h2>' +
      '<div class="paint-body">' +
      `<div class="paint-tools" role="toolbar" aria-label="Drawing">${TOOLS.map(t => button(t, "tool")).join("")}<i></i>${ACTS.map(t => button(t, "act")).join("")}</div>` +
      `<canvas id="painterCanvas" width="${128 * CELL_W}" height="${64 * CELL_H}" role="img" aria-label="The picture, enlarged"></canvas>` +
      '<div class="paint-side">' +
      '<canvas id="painterSmall" width="256" height="180" role="img" aria-label="How the pedal\'s screen will show it"></canvas>' +
      '<div class="paint-room"><span>Room in the file</span><b id="painterRoom"></b><i id="painterMeter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-label="Room the picture takes in the file"></i></div>' +
      '<label class="paint-check"><span>Name on top</span><input type="checkbox" id="painterNamed"></label>' +
      '<button type="button" id="painterOriginal" hidden>Original picture</button>' +
      '<div class="paint-text" hidden><input type="text" id="painterText" maxlength="24" placeholder="Text" aria-label="Text to place" autocomplete="off" spellcheck="false">' +
      '<select id="painterTextSize" aria-label="Text size"><option value="1">Small</option><option value="2" selected>Medium</option><option value="3">Large</option></select></div>' +
      '<div class="paint-tabs" role="group" aria-label="What to add"><button type="button" data-tab="stamps">Stamps</button><button type="button" data-tab="image">Image</button></div>' +
      '<div class="paint-stamps" data-page="stamps"></div>' +
      '<div class="paint-image" data-page="image"><canvas id="painterSource" hidden role="img" aria-label="Your image: drag to choose the part to use"></canvas>' +
      `<div class="paint-sliders" hidden>${SLIDERS.map(([k, t]) => `<label><span>${t}</span><input type="range" min="0" max="100" data-slider="${k}"></label>`).join("")}</div>` +
      '<div class="paint-pick"><button type="button" id="painterPick">Choose an image</button><button type="button" id="painterDrop" hidden>Remove</button></div>' +
      '<p class="hint" id="painterHint">Or drop one here. Simple logos work best.</p><input type="file" id="painterFile" accept="image/*" hidden></div>' +
      "</div></div>" +
      '<div class="paint-end"><span class="hint" id="painterNote" role="status"></span><button type="button" id="painterCancel">Cancel</button><button type="button" class="primary" id="painterUse">Use this picture</button></div>';
    document.body.appendChild(dlg);
    S.painterDlg = dlg;
    const q = s => dlg.querySelector(s),
      qa = s => [...dlg.querySelectorAll(s)];
    const cv = $("painterCanvas"),
      small = $("painterSmall"),
      source = $("painterSource");

    let kind = "nam", // "nam", "cab" or an effect's file: whose picture this is
      job = null, // {area, room, name, draw(lit, named), use(lit, named), original}
      cover = null, // the engine's cover: base picture, icons, letters
      tool = "pen",
      stamp = null, // the icon being placed, as points around its middle
      ghost = null, // where the text or stamp would land
      stroke = null, // the press in progress
      sliding = false,
      undo = [],
      redo = [];
    /* st.start: the base without an image; st.over: the drawing (0 nothing, 1 light, 2 dark); st.ink: what the
       pen puts down, light on a dark ground and dark on a light one; flipped and inverted say what to do to
       the base, the drawing is changed at once. Never changed in place where an undo step may hold it. */
    let st = null;
    const drafts = {}; // what each form's window held, with the choice it belongs to

    /* ---------- The picture ---------- */

    const area = () => job.area;
    const blank = (v = 0) => new Uint8Array(area().w * area().h).fill(v);
    // The shape of the panel as the eye sees it, width by height
    const ratio = () => (area().w * CELL_W) / (area().h * CELL_H);
    const fullWidth = img => Math.max(img.pic.width, img.pic.height * ratio());
    const frameOf = img => {
      const w = fullWidth(img) * Math.pow(SMALLEST, img.zoom / 100);
      return { w, h: w / ratio(), x: img.x - w / 2, y: img.y - w / ratio() / 2 };
    };

    let sampled = { key: null, bits: null };
    function imageBits(img) {
      const { w, h } = area(),
        key = [img.no, img.x, img.y, img.zoom, img.brightness, img.contrast, img.dots].join();
      if (sampled.key === key) return sampled.bits;
      // Four samples a pixel each way, then their average: fine detail turns to gray instead of noise
      const c = document.createElement("canvas"),
        f = frameOf(img),
        sx = (w * 4) / f.w,
        sy = (h * 4) / f.h;
      c.width = w * 4;
      c.height = h * 4;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.fillStyle = img.ground;
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = "high";
      g.drawImage(img.pic, -f.x * sx, -f.y * sy, img.pic.width * sx, img.pic.height * sy);
      const d = g.getImageData(0, 0, c.width, c.height).data,
        gray = new Float64Array(w * h);
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          const i = 4 * (y * c.width + x);
          gray[(y >> 2) * w + (x >> 2)] += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 16;
        }
      sampled = { key, bits: bitsFromGray(gray, w, h, img) };
      return sampled.bits;
    }
    function picture(over = st.over) {
      let base = st.img ? imageBits(st.img) : st.start;
      if (st.inverted) base = base.map(b => 1 - b);
      if (st.flipped) base = bitsFlip(base, area().w);
      return bitsOver(base, over);
    }
    const withPoints = (over, points, v) => {
      const { w, h } = area(),
        out = over.slice();
      for (const [x, y] of points) if (x >= 0 && y >= 0 && x < w && y < h) out[y * w + x] = v;
      return out;
    };

    /* ---------- Showing it ---------- */

    const color = (name, fallback) =>
      getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    function paint(canvas, px, w, h) {
      const g = canvas.getContext("2d");
      g.fillStyle = color("--screen-bg", "#c6d9ec");
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = color("--screen-fg", "#1f2e40");
      for (let y = 0; y < 64; y++) {
        const top = Math.round(y * h),
          tall = Math.round((y + 1) * h) - top;
        for (let x = 0; x < 128; x++) if (px[y * 128 + x]) g.fillRect(x * w, top, w, tall);
      }
      return g;
    }
    function render() {
      const { x, y, w, h } = area();
      const over = ghost ? withPoints(st.over, ghost, st.ink) : st.over;
      const px = job.draw(picture(over), st.named);
      const g = paint(cv, px, CELL_W, CELL_H);
      // The rest of the screen belongs to the knobs: it is shown, and dimmed
      g.save();
      g.globalAlpha = 0.5;
      g.fillStyle = color("--surface", "#b8d4ef");
      g.beginPath();
      g.rect(0, 0, cv.width, cv.height);
      g.rect(x * CELL_W, y * CELL_H, w * CELL_W, h * CELL_H);
      g.fill("evenodd");
      g.globalAlpha = 0.14;
      g.fillStyle = "#8fa6bd";
      for (let i = 1; i < w; i++) g.fillRect((x + i) * CELL_W, y * CELL_H, 1, h * CELL_H);
      for (let i = 1; i < h; i++) g.fillRect(x * CELL_W, (y + i) * CELL_H, w * CELL_W, 1);
      g.restore();

      const done = job.draw(picture(), st.named);
      paint(small, done, 2, 180 / 64);
      const room = pictureRoom(Art().encode(done).length, job.room);
      $("painterRoom").textContent = room.percent + "%";
      $("painterMeter").setAttribute("aria-valuenow", String(Math.min(100, room.percent)));
      $("painterMeter").style.setProperty("--p", String(Math.min(1, room.percent / 100)));
      q(".paint-room").classList.toggle("over", !room.fits);
      $("painterNote").textContent = room.fits
        ? ""
        : st.img
          ? "Too detailed for the pedal's file. Turn Dots down, or zoom in on less."
          : "Too detailed for the pedal's file. Larger plain shapes take less room.";
      $("painterUse").disabled = !room.fits;
      q('[data-act="undo"]').disabled = !undo.length;
      q('[data-act="redo"]').disabled = !redo.length;
    }
    function renderSource() {
      const img = st.img;
      source.hidden = q(".paint-sliders").hidden = $("painterDrop").hidden = !img;
      $("painterHint").hidden = !!img;
      $("painterPick").textContent = img ? "Change" : "Choose an image";
      if (!img) return;
      for (const el of qa("[data-slider]")) {
        el.value = String(img[el.dataset.slider]);
        el.style.setProperty("--p", String(img[el.dataset.slider] / 100));
      }
      source.width = 448;
      source.height = 250;
      const f = frameOf(img),
        { width, height } = img.pic,
        k = Math.min(source.width / Math.max(width, f.w), source.height / Math.max(height, f.h)),
        left = (source.width - width * k) / 2,
        top = (source.height - height * k) / 2;
      source.dataset.scale = String(k);
      const g = source.getContext("2d");
      g.fillStyle = img.ground;
      g.fillRect(0, 0, source.width, source.height);
      g.drawImage(img.pic, left, top, width * k, height * k);
      const box = [left + f.x * k, top + f.y * k, f.w * k, f.h * k];
      g.fillStyle = "rgba(10, 18, 28, 0.55)";
      g.beginPath();
      g.rect(0, 0, source.width, source.height);
      g.rect(...box);
      g.fill("evenodd");
      g.strokeStyle = "#ff3b30";
      g.lineWidth = 4;
      g.strokeRect(...box);
    }
    const show = () => {
      $("painterNamed").checked = st.named;
      renderSource();
      render();
    };

    /* ---------- Steps back and forward ---------- */

    const keep = () => {
      undo.push(st);
      if (undo.length > 100) undo.shift();
      redo = [];
      st = { ...st, img: st.img && { ...st.img } };
    };
    function step(from, to) {
      if (!from.length) return;
      to.push(st);
      st = from.pop();
      show();
    }

    /* ---------- Drawing ---------- */

    const cell = e => {
      const r = cv.getBoundingClientRect(),
        side = cv.clientLeft;
      return [
        Math.floor(((e.clientX - r.left - side) / cv.clientWidth) * 128) - area().x,
        Math.floor(((e.clientY - r.top - side) / cv.clientHeight) * 64) - area().y
      ];
    };
    function textPoints(text, size, cx, cy) {
      const wide = 3 * size + 1,
        out = [],
        chars = [...text.toUpperCase()],
        left = cx - Math.floor((chars.length * wide - 1) / 2),
        top = cy - Math.floor((5 * size) / 2);
      chars.forEach((ch, i) =>
        (cover.font[ch] || []).forEach((row, y) => {
          for (let x = 0; x < row.length; x++)
            if (row[x] === "1")
              for (let a = 0; a < size; a++)
                for (let b = 0; b < size; b++) out.push([left + i * wide + x * size + a, top + y * size + b]);
        })
      );
      return out;
    }
    const placing = () => tool === "stamp" || tool === "text";
    const placed = ([x, y]) =>
      tool === "stamp"
        ? stamp.map(([a, b]) => [a + x, b + y])
        : textPoints($("painterText").value, +$("painterTextSize").value, x, y);

    cv.addEventListener("contextmenu", e => e.preventDefault());
    cv.addEventListener("pointerdown", e => {
      if (stroke || (e.button !== 0 && e.button !== 2)) return;
      e.preventDefault();
      try {
        cv.setPointerCapture(e.pointerId);
      } catch (_) {}
      const at = cell(e);
      if (placing()) {
        if (e.button !== 0) return;
        stroke = { id: e.pointerId };
        ghost = placed(at);
        return render();
      }
      const v = tool === "erase" || e.button === 2 ? 3 - st.ink : st.ink;
      if (tool === "fill") {
        const points = bitArea(picture(), area().w, area().h, ...at);
        if (!points.length) return;
        keep();
        st.over = withPoints(st.over, points, v);
        return render();
      }
      keep();
      stroke = { id: e.pointerId, from: at, last: at, v, before: st.over };
      draw(at);
    });
    function draw(at) {
      const shape = { line: bitLine, rect: bitRect, oval: bitOval }[tool];
      if (shape) st.over = withPoints(stroke.before, shape(...stroke.from, ...at), stroke.v);
      else st.over = withPoints(st.over, bitLine(...stroke.last, ...at), stroke.v);
      stroke.last = at;
      render();
    }
    cv.addEventListener("pointermove", e => {
      if (stroke && e.pointerId !== stroke.id) return;
      if (placing()) {
        if (!stroke && e.pointerType === "touch") return;
        ghost = placed(cell(e));
        return render();
      }
      if (stroke) draw(cell(e));
    });
    const lift = (e, put) => {
      if (!stroke || e.pointerId !== stroke.id) return;
      stroke = null;
      if (!placing()) return;
      const points = ghost || [];
      if (put && points.length) {
        keep();
        st.over = withPoints(st.over, points, st.ink);
      }
      ghost = null;
      render();
    };
    cv.addEventListener("pointerup", e => lift(e, true));
    cv.addEventListener("pointercancel", e => lift(e, false));
    cv.addEventListener("pointerleave", () => {
      if (stroke || !ghost) return;
      ghost = null;
      render();
    });

    function setTool(next, which = null) {
      tool = next;
      ghost = null;
      for (const b of qa("[data-tool]")) b.setAttribute("aria-pressed", String(b.dataset.tool === tool));
      for (const b of qa("[data-stamp]")) b.setAttribute("aria-pressed", String(b.dataset.stamp === which));
      q(".paint-text").hidden = tool !== "text";
    }
    q(".paint-tools").addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b || stroke) return;
      if (b.dataset.tool) {
        setTool(b.dataset.tool);
        if (tool === "text") $("painterText").focus();
        return;
      }
      const act = b.dataset.act;
      if (act === "undo") return step(undo, redo);
      if (act === "redo") return step(redo, undo);
      keep();
      if (act === "flip") {
        st.flipped = !st.flipped;
        st.over = bitsFlip(st.over, area().w);
      } else if (act === "invert") {
        st.inverted = !st.inverted;
        st.ink = 3 - st.ink;
        st.over = st.over.map(v => (v ? 3 - v : 0));
      } else st = { ...st, start: blank(st.ink - 1), over: blank(), img: null, flipped: false, inverted: false };
      show();
    });
    $("painterNamed").onchange = e => {
      keep();
      st.named = e.target.checked;
      render();
    };

    $("painterOriginal").onclick = () => {
      keep();
      st = fresh(job.original, false);
      show();
    };

    /* ---------- Stamps: the ready icons ---------- */

    function stampPoints(id) {
      const { w, h } = Art().PANEL,
        with_ = Art().draw(cover, "", id),
        without = Art().draw(cover, "", Art().packArt(new Uint8Array(w * h), false)),
        // what every icon's cover has is not the icon: the dotted line and the engine's tag
        other = Art().draw(cover, "", cover.icons.find(i => i.id !== id).id);
      const points = [];
      for (let i = 0; i < with_.length; i++)
        if (!with_[i] && without[i] && (other[i] || i % 128 < 48)) points.push([i % 128, i >> 7]);
      const xs = points.map(p => p[0]),
        ys = points.map(p => p[1]),
        cx = Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
        cy = Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
      return points.map(([x, y]) => [x - cx, y - cy]);
    }
    function buildStamps() {
      const box = q(".paint-stamps");
      box.textContent = "";
      for (const { id, label } of Art().icons(cover)) {
        const points = stampPoints(id),
          b = document.createElement("button"),
          c = document.createElement("canvas");
        b.type = "button";
        b.dataset.stamp = id;
        b.title = label + ": click it, then the picture";
        b.setAttribute("aria-label", label);
        b.setAttribute("aria-pressed", "false");
        c.width = 88;
        c.height = 88;
        const g = c.getContext("2d");
        g.fillStyle = color("--screen-bg", "#c6d9ec");
        for (const [x, y] of points) g.fillRect(43 + x * 2, Math.round(43 + y * 2.8), 2, 3);
        b.append(c);
        b.onclick = () => {
          stamp = points;
          setTool("stamp", id);
        };
        box.append(b);
      }
    }

    /* ---------- An image ---------- */

    function setTab(tab) {
      for (const b of qa("[data-tab]")) b.setAttribute("aria-pressed", String(b.dataset.tab === tab));
      for (const p of qa("[data-page]")) p.hidden = p.dataset.page !== tab;
    }
    for (const b of qa("[data-tab]")) b.onclick = () => setTab(b.dataset.tab);

    let imageNo = 0;
    async function openImage(file) {
      const url = URL.createObjectURL(file),
        el = new Image();
      try {
        await new Promise((ok, no) => {
          el.onload = ok;
          el.onerror = () => no(new Error(`${file.name || "This file"} is not an image the browser can open.`));
          el.src = url;
        });
        const wide = el.naturalWidth || 512,
          high = el.naturalHeight || 512,
          k = Math.min(1, 1024 / Math.max(wide, high)),
          pic = document.createElement("canvas");
        pic.width = Math.max(1, Math.round(wide * k));
        pic.height = Math.max(1, Math.round(high * k));
        const g = pic.getContext("2d", { willReadFrequently: true });
        g.imageSmoothingQuality = "high";
        g.drawImage(el, 0, 0, pic.width, pic.height);
        // Around a cut-out picture goes what sets it off: black behind a light one, white behind a dark one
        const d = g.getImageData(0, 0, pic.width, pic.height).data;
        let sum = 0,
          solid = 0;
        for (let i = 0; i < d.length; i += 4) {
          sum += ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * d[i + 3]) / 255;
          solid += d[i + 3] / 255;
        }
        return {
          no: ++imageNo,
          pic,
          ground: solid && sum / solid < 128 && solid < (d.length / 4) * 0.98 ? "#fff" : "#000"
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    S.painterImage = async file => {
      let img;
      try {
        img = await openImage(file);
      } catch (err) {
        $("painterNote").textContent = err.message;
        return;
      }
      if (!dlg.open) return;
      keep();
      const { width, height } = img.pic,
        full = Math.max(width, height * ratio());
      // At first the panel is as wide as the image, or as tall when the image is the wider one
      const w = Math.min(width, height * ratio());
      st.img = {
        ...img,
        x: width / 2,
        y: height / 2,
        zoom: Math.max(0, Math.min(100, (100 * Math.log(w / full)) / Math.log(SMALLEST))),
        brightness: 50,
        contrast: 50,
        dots: job.original ? 0 : 70 // an effect's file has room for plain shapes, hardly ever for dots
      };
      st.flipped = st.inverted = false;
      st.named = false; // an image has the panel to itself until the name is asked for
      setTab("image");
      show();
    };
    $("painterPick").onclick = () => $("painterFile").click();
    $("painterFile").onchange = e => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) S.painterImage(file);
    };
    $("painterDrop").onclick = () => {
      keep();
      st.img = null;
      show();
    };
    for (const el of qa("[data-slider]")) {
      el.addEventListener("input", () => {
        if (!sliding) keep(); // one step for the whole move
        sliding = true;
        st.img[el.dataset.slider] = +el.value;
        show();
      });
      el.addEventListener("change", () => (sliding = false));
    }
    let hold = null;
    source.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !st.img) return;
      e.preventDefault();
      try {
        source.setPointerCapture(e.pointerId);
      } catch (_) {}
      keep();
      const k = +source.dataset.scale * (source.clientWidth / source.width);
      hold = { id: e.pointerId, x: e.clientX, y: e.clientY, k, fx: st.img.x, fy: st.img.y };
    });
    source.addEventListener("pointermove", e => {
      if (!hold || e.pointerId !== hold.id) return;
      const { width, height } = st.img.pic;
      st.img.x = Math.max(0, Math.min(width, hold.fx + (e.clientX - hold.x) / hold.k));
      st.img.y = Math.max(0, Math.min(height, hold.fy + (e.clientY - hold.y) / hold.k));
      show();
    });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"])
      source.addEventListener(t, () => (hold = null));
    dlg.addEventListener("paste", e => {
      const file = [...((e.clipboardData && e.clipboardData.files) || [])].find(f => /^image\//.test(f.type));
      if (!file) return;
      e.preventDefault();
      S.painterImage(file);
    });

    /* ---------- The window ---------- */

    const fresh = (lit, named) => {
      const light = lit.reduce((n, v) => n + v, 0);
      return {
        start: lit,
        over: blank(),
        img: null,
        flipped: false,
        inverted: false,
        named,
        ink: light * 2 > lit.length ? 2 : 1
      };
    };
    // A capture's or a cab's picture goes into its form
    async function formJob(which) {
      const from = await E.fsArtStart(which),
        own = Art().isArt(from.icon) ? Art().unpackArt(from.icon) : null;
      return {
        cover: from.cover,
        key: from.icon,
        area: Art().PANEL,
        room: from.cover.capacity,
        title: "Screen picture",
        done: "Use this picture",
        named: own ? own.named : true,
        lit: own ? own.lit : Art().panelOf(Art().draw(from.cover, "", from.icon)),
        draw: (lit, named) => Art().draw(from.cover, from.name, Art().packArt(lit, named)),
        use(lit, named) {
          const art = Art().packArt(lit, named);
          E.fsUseArt(which, art);
          return art;
        }
      };
    }
    // An effect's is kept by the engine; `then` is what the page does next (write it to the pedal, or not)
    async function effectJob(file, done, then) {
      const { cover, name, pic, own } = await E.fsPicStart(file),
        original = Art().panelOf(pic.pixels, pic.area),
        lit = own || original;
      return {
        cover,
        key: Art().packBits(lit),
        area: pic.area,
        room: pic.room,
        title: "Screen picture: " + name,
        done,
        named: false,
        lit,
        original,
        draw: lit => Art().onScreen(pic.pixels, pic.area, lit),
        use(lit) {
          const same = lit.every((v, i) => v === original[i]);
          E.fsPicSave(file, pic.area, same ? null : lit);
          setTimeout(() => then(!same), 0); // after the window has closed
          return Art().packBits(lit);
        }
      };
    }
    async function open(which, making) {
      let next;
      try {
        next = await making;
      } catch (err) {
        say(err.message);
        return false;
      }
      if (dlg.open) return false;
      kind = which;
      job = next;
      cover = job.cover;
      undo = [];
      redo = [];
      stroke = hold = null;
      sliding = false;
      const draft = drafts[kind];
      st = draft && draft.key === job.key ? draft.st : fresh(job.lit, job.named);
      drafts[kind] = { key: job.key, st };
      $("painterTitle").textContent = job.title;
      $("painterUse").textContent = job.done;
      $("painterNamed").closest("label").hidden = !!job.original; // an effect's name is part of its picture
      $("painterOriginal").hidden = !job.original;
      $("painterHint").textContent = job.original
        ? "Or drop one here. Only simple logos fit in an effect's file; photos hardly ever do."
        : "Or drop one here. Simple logos work best.";
      buildStamps();
      setTool("pen");
      setTab(st.img ? "image" : "stamps");
      dlg.showModal();
      q('[data-tool="pen"]').focus({ focusVisible: false });
      show();
      return true;
    }
    S.paintEffect = (file, done, then) => open(file, effectJob(file, done, then));
    // Closed by mistake, the drawing is still there next time, as long as the form's choice is the same
    dlg.addEventListener("close", () => {
      stroke = hold = ghost = null;
      drafts[kind].st = st;
    });
    dlg.addEventListener("keydown", e => {
      const key = e.key.toLowerCase();
      if (!(e.metaKey || e.ctrlKey) || (key !== "z" && key !== "y")) return;
      e.stopPropagation(); // the patch's own undo is behind this window
      if (e.target.matches('input[type="text"]')) return;
      e.preventDefault();
      if (stroke) return;
      if (key === "y" || e.shiftKey) step(redo, undo);
      else step(undo, redo);
    });
    $("painterCancel").onclick = () => dlg.close();
    $("painterUse").onclick = () => {
      try {
        // The drawing goes with its key at once: the window's close event can come late, in a hidden page
        // much later, and the next opening would show the old drawing as the saved one
        drafts[kind] = { key: job.use(picture(), st.named), st };
      } catch (err) {
        $("painterNote").textContent = err.message;
        return;
      }
      dlg.close();
    };

    for (const [which, pre] of [
      ["nam", "fxNam"],
      ["cab", "fxCab"]
    ]) {
      const icon = $(pre + "Icon"),
        preview = $(pre + "Preview");
      if (!icon || !preview) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.id = pre + "Draw";
      b.textContent = "Draw a picture";
      b.title = "Draw what the pedal's screen shows, or make it from an image";
      b.onclick = () => open(which, formJob(which));
      icon.closest("label").after(b);
      preview.title = b.title;
      preview.addEventListener("click", () => open(which, formJob(which)));
    }
  };
})(globalThis);
