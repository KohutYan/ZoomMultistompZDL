/* The question on the way in: connect the pedal, or look around with the demo patch. It is asked in the
   window that then shows the connection's progress (#connectDialog, see loaderOpen in patch_editor.html).

   It is not asked when the pedal was connected before a reload (the engine reconnects by itself), when the
   demo was already chosen in this tab, when a link brought a patch, or where the browser has no MIDI. A
   reconnect that finds no pedal ends here too. The rule itself is startPlan in core.js. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.start = function (S) {
    const { $ } = S;
    const DEMO_KEY = "pe-start-demo-v1", // this tab chose the demo
      AUTO_KEY = "pe-autoconnect-v1"; // the engine's: the pedal was connected when the page went away
    const dialog = $("connectDialog"),
      title = $("connectTitle"),
      canvas = $("connectCanvas");
    if (!dialog || !title || !canvas) return;

    const session = {
      get: k => {
        try {
          return sessionStorage.getItem(k);
        } catch (_) {
          return null;
        }
      },
      set: (k, v) => {
        try {
          if (v == null) sessionStorage.removeItem(k);
          else sessionStorage.setItem(k, v);
        } catch (_) {
          // storage is off: the question comes back after a reload
        }
      }
    };
    // Read before the engine takes its mark away, a moment after the page starts
    const link = location.hash.includes("patch=");
    const plan = root.EditorCore.startPlan({
      midi: !!navigator.requestMIDIAccess,
      link,
      connected: session.get(AUTO_KEY) === "1",
      demo: session.get(DEMO_KEY) === "1"
    });

    const text = document.createElement("p");
    text.className = "start-text";
    const actions = document.createElement("div"),
      connectBtn = document.createElement("button"),
      demoBtn = document.createElement("button");
    actions.className = "start-actions";
    connectBtn.type = demoBtn.type = "button";
    connectBtn.className = "primary";
    actions.append(connectBtn, demoBtn);
    title.after(text, actions);

    const online = () => !!E.midiOut && E.midiOut.state !== "disconnected";
    // Until something is chosen, the patch behind the window is the demo; later it may be anyone's
    let first = !link && (plan === "ask" || plan === "reconnect");
    let state = "", // "ask", "wait" while the browser and the pedal are being asked, "" when it is not this window's turn
      watch = null; // MIDI ports, looked at only when the browser already allows it

    /* ---------- The one-bit picture: a pedal, a computer and the cable between them ---------- */

    function picture(joined) {
      const g = canvas.getContext("2d"),
        look = getComputedStyle(document.documentElement);
      const box = (x, y, w, h) => {
        g.fillRect(x, y, w, 1);
        g.fillRect(x, y + h - 1, w, 1);
        g.fillRect(x, y, 1, h);
        g.fillRect(x + w - 1, y, 1, h);
      };
      g.fillStyle = look.getPropertyValue("--screen-bg").trim();
      g.fillRect(0, 0, 128, 64);
      g.fillStyle = look.getPropertyValue("--screen-fg").trim();
      box(18, 15, 22, 34);
      box(22, 19, 14, 9);
      box(26, 36, 6, 6);
      box(84, 19, 28, 20);
      box(80, 42, 36, 3);
      for (let x = 40; x < 84; x++) if (joined || ((x < 54 || x > 69) && x % 4 < 2)) g.fillRect(x, 30, 1, 1);
    }

    /* ---------- The window ---------- */

    function show(heading, line, { joined = false, busy = false, connect = "Connect" } = {}) {
      state = busy ? "wait" : "ask";
      title.textContent = heading;
      text.textContent = line;
      connectBtn.textContent = connect;
      demoBtn.textContent = first ? "Try the demo" : "Not now";
      connectBtn.disabled = demoBtn.disabled = busy;
      dialog.classList.add("asking");
      if (!dialog.open) dialog.showModal();
      picture(joined);
      // Enter connects, but nothing was pressed yet: no focus ring on the way in
      if (!busy) connectBtn.focus({ focusVisible: false });
    }
    const ask = found =>
      found
        ? show("Your pedal is plugged in", "Connect to read it, or look around with a demo patch.", {
            joined: true
          })
        : show("Connect your pedal?", "Plug it in by USB, or look around with a demo patch first.");
    function done() {
      state = "";
      if (watch) watch.onstatechange = null;
      watch = null;
      dialog.classList.remove("asking");
    }
    function demo() {
      done();
      first = false;
      session.set(DEMO_KEY, "1");
      if (dialog.open) dialog.close();
    }

    async function permission() {
      try {
        return (await navigator.permissions.query({ name: "midi", sysex: true })).state;
      } catch (_) {
        return "";
      }
    }
    // Is a Zoom pedal plugged in? Only where MIDI is already allowed: asking must not raise the browser's prompt
    async function lookForPedal() {
      if ((await permission()) !== "granted" || state !== "ask") return;
      try {
        const access = await navigator.requestMIDIAccess({ sysex: true });
        if (state !== "ask") return;
        const found = () => [...access.outputs.values()].some(p => /zoom/i.test(p.name) && p.state !== "disconnected");
        let was = false;
        const look = () => {
          if (state !== "ask" || found() === was) return;
          was = !was;
          ask(was);
        };
        watch = access;
        access.onstatechange = look;
        look();
      } catch (_) {
        // the plain question stands
      }
    }

    async function connect() {
      if (state !== "ask") return;
      if (watch) watch.onstatechange = null;
      watch = null;
      show("Connecting", "If the browser asks, allow it to use MIDI devices.", { busy: true, joined: true });
      await E.connectPedal();
      if (!online()) {
        // pe:connectfailed has said why, unless another operation was in the way and nothing was tried
        if (E.linkState) {
          // Cut off half-way: the band over the chain says so, and it goes on by itself when the pedal is back
          done();
          if (dialog.open) dialog.close();
        } else if (state === "wait") ask(false);
        return;
      }
      first = false;
      // The progress took the window over and has closed it
      done();
      session.set(DEMO_KEY, null);
    }
    // However it was started (here, the top bar, after a reload), a connection that finds no pedal ends here
    const FAILED = {
      none: ["No pedal found", "Check that it is on and plugged in by USB, and that Zoom's Effect Manager is closed."],
      silent: [
        "The pedal does not answer",
        "It is plugged in but silent. Turn it off and on again, and close Zoom's Effect Manager and other tabs with this editor."
      ],
      "silent-chrome": [
        "Chrome heard nothing back from the pedal",
        "Chrome 152 has a known MIDI bug: it sends to the pedal but hears nothing back. Update Chrome (menu > Help > About Google Chrome) and restart it. If that changes nothing, close Zoom's Effect Manager and turn the pedal off and on."
      ],
      denied: [
        "The browser blocked MIDI",
        "Allow MIDI devices for this page in the browser's site settings, then try again."
      ]
    };
    window.addEventListener("pe:connectfailed", e => {
      if (e.quick && link) return; // the patch from the link is what this visit is about: the status bar is enough
      e.preventDefault();
      const key = root.EditorCore.chromeSilentMidi({
        why: e.why,
        rxCount: e.rxCount,
        ua: navigator.userAgent,
        brands: navigator.userAgentData && navigator.userAgentData.brands
      })
        ? "silent-chrome"
        : e.why;
      const [heading, line] = FAILED[key] || FAILED.none;
      show(heading, line, { connect: "Try again", joined: e.why === "silent" });
      if (e.why === "none" && !E.linkState) lookForPedal(); // one that is only away comes back by itself
    });

    // The pedal came back while the patch here has edits it does not know (linkReturn in patch_editor.html)
    let answer = null;
    window.addEventListener("pe:linkchoice", e => {
      e.preventDefault();
      answer = e.answer;
      show("The pedal is back", `${JSON.stringify(e.patchName)} has changes here that the pedal does not have.`, {
        joined: true,
        connect: "Keep my changes"
      });
      demoBtn.textContent = "Use the pedal's";
    });
    window.addEventListener("pe:link", () => {
      if (E.linkState || state !== "ask" || answer) return;
      done();
      if (dialog.open) dialog.close();
    });
    function choose(which) {
      const reply = answer;
      answer = null;
      done();
      if (dialog.open) dialog.close();
      reply(which);
    }

    connectBtn.onclick = () => (answer ? choose("mine") : connect());
    demoBtn.onclick = () => (answer ? choose("pedal") : demo());
    // Escape: the demo is what is behind the window. While connecting there is nothing to choose yet
    dialog.addEventListener("cancel", e => {
      if (!state) return;
      e.preventDefault();
      if (answer) choose("pedal");
      else if (state === "ask") demo();
    });

    S.askStart = function () {
      if (plan === "ask") {
        ask(false);
        lookForPedal();
      } else if (plan === "reconnect")
        window.addEventListener(
          "pe:reconnect",
          () => {
            // A failed attempt has opened the window already; this is one that was never made (no permission)
            if (online() || state || link) return;
            ask(false);
            lookForPedal();
          },
          { once: true }
        );
      else if (plan === "no-midi")
        S.say(
          "This browser cannot reach a pedal. Use Edge or Opera on a computer; here is a demo patch to look around with."
        );
    };
    // Connected from the top bar: after this the demo is no longer what the tab was left on
    S.syncStart = () => {
      if (online() && session.get(DEMO_KEY)) session.set(DEMO_KEY, null);
    };
  };
})(globalThis);
