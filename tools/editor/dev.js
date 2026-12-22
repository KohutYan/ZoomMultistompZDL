/* Development aid (localhost only): pick up edits to editor/editor.css without reloading, so a connected
   pedal stays connected while the look is being worked on. Changes to the page or its scripts cannot be
   applied live; the status bar then says a reload is needed. */
(function (root) {
  "use strict";
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    const text = async url => {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(url);
      return r.text();
    };
    const link = document.getElementById("shellCss"),
      cssUrl = link.getAttribute("href");
    let css = null,
      code = null,
      stale = false;
    setInterval(async () => {
      if (document.hidden) return;
      try {
        const nowCss = await text(cssUrl);
        const nowCode = (await Promise.all([location.pathname, ...root.EditorShell.modules].map(text))).join("\n");
        if (css === null) {
          css = nowCss;
          code = nowCode;
          return;
        }
        if (nowCss !== css) {
          css = nowCss;
          link.href = cssUrl + "?v=" + Date.now().toString(36);
          link.addEventListener("load", () => window.dispatchEvent(new Event("resize")), { once: true }); // chain wires are measured from the layout
        }
        if (nowCode !== code && !stale) {
          stale = true;
          const n = document.getElementById("footNotice");
          if (n) n.textContent = "The editor's page or scripts changed: reload to apply them.";
        }
      } catch (e) {}
    }, 1200);
  }
})(globalThis);
