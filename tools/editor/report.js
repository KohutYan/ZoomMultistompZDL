/* Settings > Diagnostics > Compatibility report: how much of the editor works with the pedal that is connected,
   as a short text to copy. The checks only read from the pedal (compatChecks in the engine), and the text goes
   nowhere by itself. */
(function (root) {
  "use strict";
  const Shell = (root.EditorShell = root.EditorShell || { parts: {} });
  const E = root.EditorEngine;
  Shell.parts.report = function (S) {
    const { $ } = S;
    const { compatText } = root.EditorCore;
    if (!$("diagnosticTools")) return;

    const open = document.createElement("button");
    open.type = "button";
    open.id = "compatOpen";
    open.textContent = "Compatibility report";
    open.title = "Check what works with your pedal. It only reads, and gives a short text to share";
    $("diagnosticTools").prepend(open);

    const dlg = document.createElement("dialog");
    dlg.id = "compatDialog";
    dlg.setAttribute("aria-labelledby", "compatTitle");
    dlg.innerHTML =
      '<div class="bank-head"><h2 id="compatTitle">Compatibility report</h2><button type="button" id="compatClose" aria-label="Close">✕</button></div>' +
      '<p class="hint">Checks what works with your pedal, in a few seconds. It only reads: nothing on the pedal changes. ' +
      "The text has the model, the firmware, the browser and the timings, but no patch names. It is not sent anywhere: copy it and paste it where you like.</p>" +
      '<textarea id="compatText" readonly rows="10" spellcheck="false" aria-label="The report" hidden></textarea>' +
      '<p id="compatNote" role="status"></p>' +
      '<div class="card-acts"><button type="button" class="primary" id="compatRun">Run the checks</button>' +
      '<button type="button" id="compatCopy" hidden>Copy</button>' +
      '<a id="compatIssue" href="https://github.com/KohutYan/multistomp-studio/issues/new?template=compat-report.yml" target="_blank" rel="noopener" hidden>Post it on GitHub ↗</a></div>';
    document.body.appendChild(dlg);

    const say = text => ($("compatNote").textContent = text);
    const showText = text => {
      $("compatText").value = text;
      for (const id of ["compatText", "compatCopy", "compatIssue"]) $(id).hidden = !text;
    };
    let running = false;
    async function run() {
      if (running) return;
      if (!E.midiOut) return say("Connect the pedal first.");
      running = true;
      $("compatRun").disabled = true;
      showText("");
      const output = E.midiOut;
      let checks = null;
      try {
        const done = await E.midiAction(async () => {
          checks = await E.compatChecks(name => say(`Checking: ${name}…`));
          return true;
        })();
        // midiAction says why in the status line: the pedal is busy, or went away
        if (!done || E.midiOut !== output) return say("The checks did not finish. Is the pedal still connected?");
        showText(compatText(E.PEDAL_ID, checks, navigator.userAgent));
        say("");
        $("compatText").focus();
      } finally {
        running = false;
        $("compatRun").disabled = false;
        $("compatRun").textContent = checks ? "Run again" : "Run the checks";
      }
    }
    open.onclick = () => {
      say(E.midiOut ? "" : "Connect the pedal first.");
      dlg.showModal();
    };
    $("compatRun").onclick = run;
    $("compatClose").onclick = () => dlg.close();
    $("compatCopy").onclick = async () => {
      try {
        await navigator.clipboard.writeText($("compatText").value);
        say("Copied.");
      } catch (_) {
        $("compatText").select();
        say("The browser did not allow copying. The text is selected: copy it by hand.");
      }
    };
  };
})(globalThis);
