/* Development aid (localhost only): pick up edits to editor/editor.css without reloading, so a connected
   pedal stays connected while the look is being worked on. Changes to the page or its scripts cannot be
   applied live; the status bar then says a reload is needed.

   It also says when the dev server is down. The service worker then serves the page from its offline
   copy, which looks exactly like the real thing and may be older than the files on disk. */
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
    // The stylesheet's address carries no version, so a plain reload can show the browser's older copy
    link.href = cssUrl + "?v=" + Date.now().toString(36);

    // The page itself can be the browser's older copy too, and then it loads the wrong list of scripts.
    // Compare it with the file once; if they differ, fetch the page past the cache and load it again.
    (async () => {
      try {
        if (sessionStorage.getItem("pe-dev-refreshed")) return sessionStorage.removeItem("pe-dev-refreshed");
        const fresh = await text(location.pathname);
        const listed = fresh.match(/const SHELL_MODULES=(\[[^\]]*\])/);
        if (!listed) return;
        const want = JSON.parse(listed[1]).map(n => "editor/" + n + ".js");
        if (want.join() === root.EditorShell.modules.join()) return;
        await fetch(location.pathname, { cache: "reload" });
        sessionStorage.setItem("pe-dev-refreshed", "1");
        location.reload();
      } catch (e) {}
    })();

    // A HEAD request is not answered from the offline copy, so it fails exactly when the server is down
    const badge = document.createElement("div");
    badge.className = "dev-offline";
    badge.setAttribute("role", "status");
    badge.hidden = true;
    badge.textContent = "Dev server is not answering: this is the offline copy, and may be older than your files";
    document.body.appendChild(badge);
    const serverUp = async () => {
      try {
        return (await fetch(location.pathname, { method: "HEAD", cache: "no-store" })).ok;
      } catch (e) {
        return false;
      }
    };
    const checkServer = async () => {
      const up = await serverUp();
      if (up && !badge.hidden) stale = false; // it is back: let the next round say whether a reload is due
      badge.hidden = up;
      return up;
    };
    checkServer();

    setInterval(async () => {
      if (document.hidden) return;
      if (!(await checkServer())) return; // what the offline copy holds says nothing about the files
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
