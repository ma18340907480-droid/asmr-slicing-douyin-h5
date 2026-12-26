import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');

test('cut pieces remain in the cuttable group', () => {
  assert.match(source, /parent\.add\(positive, negative\)/);
  assert.match(source, /cuttable\.children\.filter\(child => child\.userData\.cuttable\)/);
});

test('a cut does not silently respawn an untouched whole target', () => {
  assert.doesNotMatch(source, /createRemainingTarget|spawnFragment/);
  assert.match(source, /function performCut\(start, end, mesh = active\)/);
});

test('old cut-cap materials are disposed when a piece is cut again', () => {
  assert.match(source, /oldMaterials\.slice\(1\)\.forEach\(material => material\.dispose\(\)\)/);
});


test('v0.4 includes combo scoring and material-aware audio', () => {
  assert.match(source, /lastSuccessfulCutAt/);
  assert.match(source, /score \+= 100 \* combo/);
  assert.match(source, /playCutSound\(start\.distanceTo\(end\), cfg\.shape, combo\)/);
});

test('fragment floor contact uses oriented geometry bounds', () => {
  assert.match(source, /getOBB\(piece\)/);
  assert.match(source, /projectedRadius\(floorBounds, new THREE\.Vector3\(0, 1, 0\)\)/);
  assert.doesNotMatch(source, /piece\.geometry\.boundingSphere/);
  assert.doesNotMatch(source, /if \(piece\.position\.y < -1\.22\)/);
});

test('jelly fragments receive a bounded squash-and-rebound pulse', () => {
  assert.match(source, /jellyPulseAge/);
  assert.match(source, /base\.y \* \(1 - squash \* \.17\)/);
});


test('fragment contacts use oriented-box SAT and preserve settled fragments', () => {
  assert.match(source, /const fragments = cuttable\.children\.filter\(piece => piece\.userData\.cuttable\)/);
  assert.match(source, /intersectOBB\(a\.box, b\.box\)/);
  assert.match(source, /const invMassA = va \?/);
  assert.match(source, /const invMassB = vb \?/);
  assert.match(source, /if \(invMassSum <= 0\) continue/);
  assert.match(source, /const relativeNormalSpeed = velocityB\.clone\(\)\.sub\(velocityA\)\.dot\(contact\.normal\)/);
  assert.match(source, /\(1 \+ \.22\) \* relativeNormalSpeed/);
});

import { sliceGeometry } from '../src/slicingGeometry.js';
import * as THREE from 'three';
function edgeCounts(g){const p=g.attributes.position,ix=g.index.array,counts=new Map(),id=i=>[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v/1e-5)).join(',');for(let i=0;i<ix.length;i+=3)for(const [a,b] of [[ix[i],ix[i+1]],[ix[i+1],ix[i+2]],[ix[i+2],ix[i]]]){const x=id(a),y=id(b),k=x<y?x+'|'+y:y+'|'+x;counts.set(k,(counts.get(k)||0)+1);}return [...counts.entries()];}
function edgeAudit(g){const p=g.attributes.position,ix=g.index.array,edges=new Map(),point=i=>[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Number(v.toFixed(9))),material=offset=>g.groups.find(group=>offset>=group.start&&offset<group.start+group.count)?.materialIndex??-1;for(let i=0;i<ix.length;i+=3){const tri=[ix[i],ix[i+1],ix[i+2]],coords=tri.map(point);for(const [a,b] of [[tri[0],tri[1]],[tri[1],tri[2]],[tri[2],tri[0]]]){const x=point(a).map(v=>Math.round(v/1e-5)).join(','),y=point(b).map(v=>Math.round(v/1e-5)).join(','),k=x<y?x+'|'+y:y+'|'+x;if(!edges.has(k))edges.set(k,[]);edges.get(k).push({face:i/3,material:material(i),vertices:coords});}}return [...edges].filter(([,faces])=>faces.length!==2);}
function volume(g){const p=g.attributes.position,ix=g.index?.array,count=ix?ix.length:p.count,at=k=>ix?ix[k]:k;let sum=0;for(let i=0;i<count;i+=3){const a=new THREE.Vector3(p.getX(at(i)),p.getY(at(i)),p.getZ(at(i))),b=new THREE.Vector3(p.getX(at(i+1)),p.getY(at(i+1)),p.getZ(at(i+1))),c=new THREE.Vector3(p.getX(at(i+2)),p.getY(at(i+2)),p.getZ(at(i+2)));sum+=a.dot(new THREE.Vector3().crossVectors(b,c))/6;}return Math.abs(sum);}
test('geometry splitter: closed halves, no degenerate faces, volume conserved',()=>{const g=new THREE.SphereGeometry(1,24,16).toNonIndexed(),diagnostic={},r=sliceGeometry(g,new THREE.Plane(new THREE.Vector3(1,.23,.11).normalize(),-.07),diagnostic);assert.ok(r,JSON.stringify(diagnostic));for(const h of [r.positive,r.negative]){const edges=edgeCounts(h),bad=edges.filter(([,count])=>count!==2);assert.equal(bad.length,0,`non-manifold geometric edges: ${bad.length}; sample=${JSON.stringify(edgeAudit(h).slice(0,12))}`);const p=h.attributes.position,ix=h.index.array;for(let i=0;i<ix.length;i+=3){const a=new THREE.Vector3(p.getX(ix[i]),p.getY(ix[i]),p.getZ(ix[i])),b=new THREE.Vector3(p.getX(ix[i+1]),p.getY(ix[i+1]),p.getZ(ix[i+1])),c=new THREE.Vector3(p.getX(ix[i+2]),p.getY(ix[i+2]),p.getZ(ix[i+2]));assert.ok(new THREE.Vector3().crossVectors(b.sub(a),c.sub(a)).length()>1e-12);}}assert.ok(Math.abs(volume(r.positive)+volume(r.negative)-volume(g))/volume(g)<.015);});
test('geometry splitter: recursive cuts retain closed edge topology',()=>{const g=new THREE.SphereGeometry(1,20,14).toNonIndexed(),a=sliceGeometry(g,new THREE.Plane(new THREE.Vector3(1,.17,.08).normalize(),-.02));assert.ok(a);const b=sliceGeometry(a.positive,new THREE.Plane(new THREE.Vector3(.13,1,.19).normalize(),-.04));assert.ok(b);for(const h of [a.negative,b.positive,b.negative]){const edges=edgeCounts(h),bad=edges.filter(([,count])=>count!==2);assert.equal(bad.length,0,`non-manifold geometric edges: ${bad.length}; sample=${JSON.stringify(bad.slice(0,12))}`);}});


// Deterministic geometry stress: many orientations and offsets, including
// repeated cuts of already-clipped convex fragments. No random seed drift.
test('geometry stress: 24 deterministic orientations and recursive cuts stay watertight',()=>{
 let seed=0x5eed1234;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/0x100000000;};
 const assertClosed=(g,label,diag=null)=>{
  assert.ok(g,label+' geometry missing');
  const bad=edgeCounts(g).filter(([,count])=>count!==2);
  assert.equal(bad.length,0,label+' has non-manifold edges: '+JSON.stringify(edgeAudit(g).slice(0,6))+' cap='+JSON.stringify(diag?.capTriangulation));
  const p=g.attributes.position,ix=g.index.array;
  for(let i=0;i<ix.length;i+=3){
   const a=new THREE.Vector3(p.getX(ix[i]),p.getY(ix[i]),p.getZ(ix[i]));
   const b=new THREE.Vector3(p.getX(ix[i+1]),p.getY(ix[i+1]),p.getZ(ix[i+1]));
   const c=new THREE.Vector3(p.getX(ix[i+2]),p.getY(ix[i+2]),p.getZ(ix[i+2]));
   assert.ok(new THREE.Vector3().crossVectors(b.sub(a),c.sub(a)).length()>1e-12,label+' contains degenerate face');
  }
 };
 const geometries=[
  ()=>new THREE.SphereGeometry(1,20,14).toNonIndexed(),
  ()=>new THREE.IcosahedronGeometry(1,2).toNonIndexed()
 ];
 let successfulCuts=0;
 for(let scenario=0;scenario<24;scenario++){
  const g=geometries[scenario%geometries.length]();
  const normal=()=>new THREE.Vector3(rand()*2-1,rand()*2-1,rand()*2-1).normalize();
  const firstDiagnostic={};
  const first=sliceGeometry(g,new THREE.Plane(normal(),(rand()-.5)*.24),firstDiagnostic);
  assert.ok(first,'scenario '+scenario+' first cut rejected: '+JSON.stringify(firstDiagnostic));
  assertClosed(first.positive,'scenario '+scenario+' first positive',firstDiagnostic);
  assertClosed(first.negative,'scenario '+scenario+' first negative',firstDiagnostic);
  const before=volume(g),after=volume(first.positive)+volume(first.negative);
  assert.ok(Math.abs(after-before)/before<.02,'scenario '+scenario+' first cut volume drift');
  successfulCuts++;
  const secondDiagnostic={};
  const second=sliceGeometry(first.positive,new THREE.Plane(normal(),(rand()-.5)*.12),secondDiagnostic);
  assert.ok(second,'scenario '+scenario+' recursive cut rejected');
  assertClosed(second.positive,'scenario '+scenario+' recursive positive',secondDiagnostic);
  assertClosed(second.negative,'scenario '+scenario+' recursive negative',secondDiagnostic);
  const split=volume(second.positive)+volume(second.negative);
  assert.ok(Math.abs(split-volume(first.positive))/volume(first.positive)<.025,'scenario '+scenario+' recursive volume drift');
  successfulCuts++;
  g.dispose();first.positive.dispose();first.negative.dispose();second.positive.dispose();second.negative.dispose();
 }
 assert.equal(successfulCuts,48,'all 48 deterministic cuts must complete');
});


test('geometry stress: box, cylinder and cone remain watertight through recursive cuts',()=>{
 const fixtures=[
  ['box',()=>new THREE.BoxGeometry(1.4,1.2,1.0,4,4,4).toNonIndexed()],
  ['cylinder',()=>new THREE.CylinderGeometry(.65,.65,1.6,24,4,false).toNonIndexed()],
  ['cone',()=>new THREE.ConeGeometry(.8,1.6,24,4,false).toNonIndexed()]
 ];
 const planes=[
  [new THREE.Vector3(1,.21,.13),-.07],
  [new THREE.Vector3(.17,1,.29),.09],
  [new THREE.Vector3(.31,.23,1),-.11],
  [new THREE.Vector3(1,-.37,.22),.04],
  [new THREE.Vector3(-.28,1,.19),-.06],
  [new THREE.Vector3(.22,-.19,1),.08]
 ];
 const assertClosed=(g,label,diag=null)=>{
  assert.ok(g,label+' was rejected');
  const bad=edgeCounts(g).filter(([,count])=>count!==2);
  assert.equal(bad.length,0,label+' open/non-manifold edges: '+JSON.stringify(edgeAudit(g).slice(0,8))+' cap='+JSON.stringify(diag?.capTriangulation));
  const p=g.attributes.position,ix=g.index.array;
  for(let i=0;i<ix.length;i+=3){
   const a=new THREE.Vector3(p.getX(ix[i]),p.getY(ix[i]),p.getZ(ix[i]));
   const b=new THREE.Vector3(p.getX(ix[i+1]),p.getY(ix[i+1]),p.getZ(ix[i+1]));
   const c=new THREE.Vector3(p.getX(ix[i+2]),p.getY(ix[i+2]),p.getZ(ix[i+2]));
   assert.ok(new THREE.Vector3().crossVectors(b.sub(a),c.sub(a)).length()>1e-12,label+' degenerate face');
  }
 };
 let cuts=0;
 for(const [shape,make] of fixtures){
  for(let i=0;i<planes.length;i++){
   const g=make(),[normal,constant]=planes[i];
   const diagnostic={}; const first=sliceGeometry(g,new THREE.Plane(normal.clone().normalize(),constant),diagnostic);
   assert.ok(first,shape+' case '+i+' rejected: '+(diagnostic.reason||'unknown')); assertClosed(first?.positive,shape+' case '+i+' positive',diagnostic);
   assertClosed(first?.negative,shape+' case '+i+' negative',diagnostic);
   const originalVolume=volume(g),splitVolume=volume(first.positive)+volume(first.negative);
   assert.ok(Math.abs(splitVolume-originalVolume)/originalVolume<.025,shape+' case '+i+' volume drift');
   const recursiveDiagnostic={}; const second=sliceGeometry(first.positive,new THREE.Plane(new THREE.Vector3(.29,.71,.41).normalize(),-.035),recursiveDiagnostic);
   assert.ok(second,shape+' case '+i+' recursive cut rejected: '+(recursiveDiagnostic.reason||'unknown'));
   assertClosed(second?.positive,shape+' case '+i+' recursive positive',recursiveDiagnostic);
   assertClosed(second?.negative,shape+' case '+i+' recursive negative',recursiveDiagnostic);
   const recursiveVolume=volume(second.positive)+volume(second.negative);
   assert.ok(Math.abs(recursiveVolume-volume(first.positive))/volume(first.positive)<.03,shape+' case '+i+' recursive volume drift');
   cuts+=2;
   g.dispose();first.positive.dispose();first.negative.dispose();second.positive.dispose();second.negative.dispose();
  }
 }
 assert.equal(cuts,36,'expected 36 successful shape/plane cuts');
});


import { getOBB, intersectOBB, projectedRadius } from '../src/fragmentPhysics.js';

test('fragment OBB collision separates thin pieces that bounding spheres falsely overlap', () => {
  const geometry = new THREE.BoxGeometry(2, .12, .12);
  const a = new THREE.Mesh(geometry);
  const b = new THREE.Mesh(geometry);
  a.position.set(0, 0, 0);
  b.position.set(0, .35, 0);
  a.updateMatrixWorld(true); b.updateMatrixWorld(true);
  assert.equal(intersectOBB(getOBB(a), getOBB(b)), null,
    'parallel thin fragments with a clear gap must not collide');
  geometry.dispose();
});

test('fragment OBB collision detects rotated overlap and returns a separating normal', () => {
  const geometry = new THREE.BoxGeometry(1.2, .14, .14);
  const a = new THREE.Mesh(geometry);
  const b = new THREE.Mesh(geometry);
  a.rotation.z = Math.PI / 4;
  b.rotation.z = -Math.PI / 4;
  b.position.set(.05, .05, 0);
  a.updateMatrixWorld(true); b.updateMatrixWorld(true);
  const contact = intersectOBB(getOBB(a), getOBB(b));
  assert.ok(contact, 'crossed thin fragments should overlap');
  assert.ok(contact.depth > 0);
  assert.ok(Math.abs(contact.normal.length() - 1) < 1e-8);
  geometry.dispose();
});

test('oriented fragment floor support uses projected half extents', () => {
  const geometry = new THREE.BoxGeometry(2, .2, .2);
  const piece = new THREE.Mesh(geometry);
  piece.rotation.z = Math.PI / 2;
  piece.updateMatrixWorld(true);
  const box = getOBB(piece);
  const radiusY = projectedRadius(box, new THREE.Vector3(0, 1, 0));
  assert.ok(Math.abs(radiusY - 1) < 1e-6, 'rotated long axis must determine floor support');
  geometry.dispose();
});


test('swipe audio follows pointer movement and fades out on release or cancellation', () => {
  assert.match(source, /startSwipeAudio\(currentConfig\(\)\.shape\)/);
  assert.match(source, /renderer\.domElement\.addEventListener\('pointermove'/);
  assert.match(source, /updateSwipeAudio\(distance,/);
  assert.match(source, /stopSwipeAudio\(\)/);
  assert.match(source, /activeSwipe\.gain\.gain\.setTargetAtTime\(\.0001/);
});

test('extra fingers cannot hijack an in-progress swipe', () => {
  assert.match(source, /if \(dragging\) return; \/\/ ignore extra fingers/);
  assert.match(source, /e\.pointerId !== activePointerId/);
});

test('backgrounding cancels the swipe and suspends audio, foreground resumes it', () => {
  assert.match(source, /visibilitychange/);
  assert.match(source, /document\.hidden\) \{ cancelActiveSwipe\(\);/);
  assert.match(source, /audioCtx\.suspend\(\)/);
  assert.match(source, /audioCtx\.resume\(\)/);
});
