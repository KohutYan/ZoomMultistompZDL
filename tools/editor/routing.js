/* MIDISTOMP routing values, with a stand-in so Parallel and Split can be explored offline. */
(function(root){
'use strict';
const Shell=root.EditorShell=root.EditorShell||{parts:{}};
Shell.parts.routing=function(S){
  const {}=S;

  // Offline demo routing fallback so Helix Path Split works even without a connected pedal
  let demoMst={mode:0,send:50,in:100,ra:100,rb:100,xf:50,master:100,curve:1,ma:100,mb:100,phase:0,inR:100,mR:100,out:0,muteA:0,muteB:0,solo:0};
  let demoZones=[0,1,2,3,3,3];
  const isLiveMst=()=>typeof mstOn==="function"&&mstOn();
  const curMstVal=()=>(isLiveMst()&&typeof mstVal!=="undefined"&&mstVal)?mstVal:demoMst;
  const curMstZones=()=>(isLiveMst()&&typeof mstZones!=="undefined"&&mstZones)?mstZones:demoZones;
  const setRoutingParam=(k,v,soon=false)=>{
    if(isLiveMst()&&typeof mstSet==="function"){mstSet(k,v,{soon});}
    else{demoMst[k]=v;}
    S.renderLcdChain();S.renderRouteInspector();
  };
  const moveSlotToZone=(s,z)=>{
    if(isLiveMst()&&typeof mstMove==="function"){mstMove(s,z);}
    else{demoZones[s]=z;S.renderLcdChain();}
  };

  Object.assign(S,{curMstVal,curMstZones,isLiveMst,moveSlotToZone,setRoutingParam});
};
})(globalThis);
