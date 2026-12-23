const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const A=require('../cover_art.js'),N=require('../nam_loader.js'),C=require('../cab_loader.js');
const base=path.join(__dirname,'..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const man=f=>JSON.parse(fs.readFileSync(path.join(base,f)));
const covers=[man('nam_template/multi.json').cover,man('nam_template_eco/multi.json').cover,man('cab_template/cab.json').cover];

test('covers and thumbnails match the Python drawings byte for byte',()=>{
 for(const cov of covers)for(const c of cov.check){
  const px=A.draw(cov,c.name,c.icon);
  assert.equal(sha(A.picture(cov,px)),c.picture,`${cov.kind} picture ${c.name}/${c.icon}`);
  assert.equal(sha(A.thumbnail(px)),c.thumbnail,`${cov.kind} thumbnail ${c.name}/${c.icon}`);
 }
});

test('at least 20 icons; every icon with any name fits the reserved picture area',()=>{
 const names=['','a','WWWWWWWW','MMMMMMMM','88888888','smokey','Z-9_x'];
 for(const cov of covers){
  assert.ok(cov.icons.length>=20,`${cov.kind}: ${cov.icons.length} icons`);
  for(const {id} of cov.icons)for(const n of names)assert.equal(A.picture(cov,A.draw(cov,n,id)).length,cov.capacity);
 }
 assert.throws(()=>A.draw(covers[0],'x','no-such-icon'),/Unknown icon/);
});

test('the name and icon land in the file; nothing else moves',async()=>{
 const m=man('cab_template/cab.json'),t=fs.readFileSync(path.join(base,'cab_template',m.slots[0].file));
 const fit=C.fit((()=>{const x=new Float64Array(600);x[2]=1;return x;})(),{start:'staged'});
 const a=(await C.fillCab(t,m,1,fit,'sm57','skull')).bytes,b=(await C.fillCab(t,m,1,fit,'sm57','heart')).bytes,s=m.slots[0];
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])assert.ok(i>=s.picture_offset&&i<s.picture_offset+m.cover.capacity,`byte ${i} changed outside the picture`);
 assert.deepEqual(Array.from(a.slice(s.picture_offset,s.picture_offset+m.cover.capacity)),Array.from(A.picture(m.cover,A.draw(m.cover,'sm57','skull'))));
});

test('a picture of one\'s own stands where an icon does, keeps every pixel and leaves the knobs alone',()=>{
 const {w,h,x,y}=A.PANEL,lit=Uint8Array.from({length:w*h},(_,i)=>(i*7+(i>>4))%3===0?1:0);
 const art=A.packArt(lit,false);assert.ok(A.isArt(art));assert.ok(!A.isArt('tube'));assert.ok(!A.isArt(null));
 assert.deepEqual([...A.unpackArt(art).lit],[...lit]);assert.equal(A.unpackArt(A.packArt(lit,true)).named,true);
 for(const cov of covers){
  const own=A.draw(cov,'smokey',art),plain=A.draw(cov,'smokey','tube');
  assert.deepEqual([...A.panelOf(own)],[...lit]);
  for(let i=0;i<own.length;i++){const X=i%128,Y=i>>7;if(X<x||X>=x+w||Y<y||Y>=y+h)assert.equal(own[i],plain[i],`${X},${Y} is not the panel's`);}
  // with the name: readable on a white panel too, exactly the letters an icon's cover has
  const white=A.draw(cov,'smokey',A.packArt(lit.map(()=>1),true)),[x0,y0,x1,y1]=cov.name_box;let same=0;
  const dark=A.draw(cov,'smokey',A.packArt(lit.map(()=>0),true));
  for(let Y=y0;Y<=y1;Y++)for(let X=x0;X<=x1;X++)if(!dark[Y*128+X]){same++;assert.equal(white[Y*128+X],0);}
  assert.ok(same>50);assert.ok(white.reduce((a,b)=>a+b)>plain.length*0.05,'the name has a dark ground');
 }
 for(const bad of ['art:','art:1:','art:1:AAAA','art:2:'+art.slice(6),'art:1:%%%'])assert.throws(()=>A.draw(covers[0],'x',bad),/damaged/);
});

test('a drawn picture lands in the cab file as an icon does',async()=>{
 const m=man('cab_template/cab.json'),t=fs.readFileSync(path.join(base,'cab_template',m.slots[0].file)),s=m.slots[0];
 const fit=C.fit((()=>{const x=new Float64Array(600);x[2]=1;return x;})(),{start:'staged'});
 const art=A.packArt(Uint8Array.from({length:A.PANEL.w*A.PANEL.h},(_,i)=>i%5?0:1),true);
 const r=await C.fillCab(t,m,1,fit,'sm57',art),b=(await C.fillCab(t,m,1,fit,'sm57','heart')).bytes;
 assert.equal(r.report.icon,art);
 for(let i=0;i<b.length;i++)if(r.bytes[i]!==b[i])assert.ok(i>=s.picture_offset&&i<s.picture_offset+m.cover.capacity,`byte ${i} changed outside the picture`);
 assert.deepEqual(Array.from(r.bytes.slice(s.picture_offset,s.picture_offset+m.cover.capacity)),Array.from(A.picture(m.cover,A.draw(m.cover,'sm57',art))));
});
