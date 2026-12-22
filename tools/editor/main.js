/* The editor shell's entry point: one shared object for what its parts hand each other, the parts run in
   order, then the wiring that ties them to the engine's events. */
(function(root){
'use strict';
const Shell=root.EditorShell=root.EditorShell||{parts:{}};
// S carries what more than one part needs: the page frame's elements, each part's entry points, and which
// slot or routing node is selected. A part reads another's function from S when it calls it, never earlier.
Shell.arrange=function(){
  const $=id=>document.getElementById(id);
  const S={$,say:msg=>{if(typeof banner==="function")banner(msg);},selectedSlot:0,selectedMstNode:null,showMod:false};
  for(const part of ["layout","drop","diff","blocks","routing","inspector","chain","fxbrowser"])Shell.parts[part](S);

  // Keep drawers/dialogs visible outside #pe
  const pe=$("pe");pe.hidden=false;
  for(const n of [...pe.children])if(!(n.tagName==="DIALOG"||n.id==="noticeBar"))n.hidden=true;

  Shell.parts.theme(S);

  // A slot's On/Off lands a moment after the click and fires no render event: follow the card's
  // own state so the LED on the chain never lags behind it.
  let slotStatePending=false;
  new MutationObserver(()=>{
    if(slotStatePending)return;
    slotStatePending=true;
    requestAnimationFrame(()=>{slotStatePending=false;S.renderLcdChain();});
  }).observe(S.slotsEl,{attributes:true,attributeFilter:["class"],subtree:true});

  window.addEventListener("pe:render",()=>{S.syncInspectorCards();S.renderLcdChain();S.renderRouteInspector();S.renderFxBrowser();});
  window.addEventListener("pe:mst",()=>{S.renderLcdChain();S.renderRouteInspector();});

  // Auto-load demo patch when opened offline without a #patch= link, so the Signal Chain is immediately alive
  if((typeof patch==="undefined"||!patch)&&!(location.hash&&location.hash.includes("patch="))&&typeof window.loadDemoPatch==="function"){
    window.loadDemoPatch();
  }else{
    try{if(typeof render==="function")render();}catch(e){}
  }

  const model=$("mwModel");
  const syncModel=()=>{try{const on=!!midiOut&&midiOut.state!=="disconnected";
    model.textContent=PEDAL_ID?PEDAL_ID.model+(PEDAL_ID.fw?" · "+(typeof fwLabel==="function"?fwLabel(PEDAL_ID):PEDAL_ID.fw):"")+(READ_ONLY?" · read-only":""):on?"Connecting…":"";
    model.hidden=!model.textContent;
    S.shell.classList.toggle("mw-online",on);
    const cs=$("connectionState"),cb=$("connect");
    if(cs&&cb)cb.title=(cs.textContent||"").replace(/^[●○]\s*/,"");
    S.lcdChain.classList.toggle("offline-demo",!on&&!PEDAL_ID);
    S.applyPedalTheme(true);}catch(e){}};
  syncModel();setInterval(syncModel,2000);
};
})(globalThis);
