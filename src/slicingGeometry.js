import * as THREE from 'three';
const EPS=1e-7, WELD=1e-5; // match Float32 clipping precision and the geometric validation tolerance
const key=p=>[p.x,p.y,p.z].map(v=>Math.round(v/WELD)).join(',');
function build(values,surfaceVertexCount){
 const vertices=[],buckets=new Map(),rawFaces=[],rawSeen=new Set(),materialVertexIds=[new Set(),new Set()];
 const cell=(x,y,z)=>`${x},${y},${z}`;
 const vertexId=p=>{
  const cx=Math.floor(p.x/WELD),cy=Math.floor(p.y/WELD),cz=Math.floor(p.z/WELD),limit=WELD*WELD;
  let best=-1,bestD=limit;
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
   const ids=buckets.get(cell(cx+x,cy+y,cz+z));if(!ids)continue;
   for(const id of ids){const dx=p.x-vertices[id*3],dy=p.y-vertices[id*3+1],dz=p.z-vertices[id*3+2],d=dx*dx+dy*dy+dz*dz;if(d<=bestD){best=id;bestD=d;}}
  }
  if(best>=0)return best;
  const id=vertices.length/3;vertices.push(p.x,p.y,p.z);const k=cell(cx,cy,cz);
  if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(id);return id;
 };
 // First pass: weld every input vertex before testing any edge for T-junctions.
 for(let i=0;i<values.length;i+=9){
  const tri=[0,1,2].map(k=>vertexId(new THREE.Vector3(values[i+k*3],values[i+k*3+1],values[i+k*3+2])));
  if(new Set(tri).size!==3)continue;
  const a=new THREE.Vector3(...vertices.slice(tri[0]*3,tri[0]*3+3)),b=new THREE.Vector3(...vertices.slice(tri[1]*3,tri[1]*3+3)),c=new THREE.Vector3(...vertices.slice(tri[2]*3,tri[2]*3+3));
  const ab=b.clone().sub(a),ac=c.clone().sub(a);
  // Preserve every non-degenerate clipped surface face. Removing small but
  // valid triangles here opens holes in the shell; the resulting false rim
  // edges are then incorrectly consumed by cap triangulation. Only reject
  // faces that are numerically zero-area at Float32 precision.
  if(new THREE.Vector3().crossVectors(ab,ac).lengthSq()<1e-24)continue;
  const rawKey=[...tri].sort((a,b)=>a-b).join(':');
  if(rawSeen.has(rawKey))continue;rawSeen.add(rawKey);
  const material=i<surfaceVertexCount*3?0:1;for(const id of tri)materialVertexIds[material].add(id);rawFaces.push({tri,material});
 }
 const faces=[[],[]],seen=new Set(),edgeTol=EPS*4,tol2=edgeTol*edgeTol;
 // Conform triangle edges only to vertices that are numerically on the segment.
 // WELD is intentionally reserved for vertex identity: using it as a distance
 // tolerance here falsely snaps nearby, off-edge contour points onto long edges,
 // creating overlapping cap faces and non-manifold edge incidence.
 for(const {tri,material} of rawFaces){
  // Cap faces are already boundary-conformed when the polygon triangulation is expanded.
  if(material===1){const key=[...tri].sort((a,b)=>a-b).join(':');if(!seen.has(key)){seen.add(key);faces[1].push(...tri);}continue;}
  const boundary=[];let subdivided=false,candidateIds=materialVertexIds[0];
  for(let e=0;e<3;e++){
   const ia=tri[e],ib=tri[(e+1)%3],a=new THREE.Vector3(...vertices.slice(ia*3,ia*3+3)),b=new THREE.Vector3(...vertices.slice(ib*3,ib*3+3)),ab=b.clone().sub(a),len2=ab.lengthSq();
   const on=[];
   for(const id of candidateIds){
    if(id===ia||id===ib)continue;
    const q=new THREE.Vector3(...vertices.slice(id*3,id*3+3)),t=q.clone().sub(a).dot(ab)/len2;
    if(t<=edgeTol/Math.sqrt(len2)||t>=1-edgeTol/Math.sqrt(len2))continue;
    const closest=a.clone().addScaledVector(ab,t);
    if(q.distanceToSquared(closest)<=tol2)on.push({id,t});
   }
   on.sort((x,y)=>x.t-y.t);
   if(on.length)subdivided=true;
   if(!boundary.length)boundary.push(ia);
   for(const item of on)if(boundary.at(-1)!==item.id)boundary.push(item.id);
   if(boundary.at(-1)!==ib)boundary.push(ib);
  }
  if(!subdivided){
   const key=[...tri].sort((a,b)=>a-b).join(':');if(!seen.has(key)){seen.add(key);faces[material].push(...tri);}
   continue;
  }
  const center=new THREE.Vector3();
  for(const id of tri)center.add(new THREE.Vector3(...vertices.slice(id*3,id*3+3)));
  center.multiplyScalar(1/3);
  const centerId=vertices.length/3;vertices.push(center.x,center.y,center.z);
  for(let i=0;i<boundary.length;i++){
   const a=boundary[i],b=boundary[(i+1)%boundary.length];
   if(a===b)continue;
   const key=[centerId,a,b].sort((x,y)=>x-y).join(':');if(seen.has(key))continue;seen.add(key);
   faces[material].push(centerId,a,b);
  }
 }
 const used=[...new Set([...faces[0],...faces[1]])],remap=new Map(used.map((v,i)=>[v,i])),pos=[];
 for(const id of used)pos.push(...vertices.slice(id*3,id*3+3));
 const indices=[...faces[0],...faces[1]].map(i=>remap.get(i));
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(indices);g.clearGroups();
 if(faces[0].length)g.addGroup(0,faces[0].length,0);if(faces[1].length)g.addGroup(faces[0].length,faces[1].length,1);
 g.computeVertexNormals();g.computeBoundingSphere();return g;
}
export function sliceGeometry(input,plane,diagnostics=null){
 const fail=reason=>{if(diagnostics)diagnostics.reason=reason;return null;};
 const src=input.index?input.toNonIndexed():input,p=src.attributes.position,pos=[],neg=[],points=new Map(),segments=[];
 const cross=(a,b,da,db)=>a.clone().lerp(b,THREE.MathUtils.clamp(da/(da-db),0,1));
 const clip=(v,d,sign,out)=>{const q=[];for(let i=0;i<3;i++){const j=(i+1)%3,A=d[i]*sign,B=d[j]*sign,ia=A>=-EPS,ib=B>=-EPS;if(ia&&ib)q.push(v[j].clone());else if(ia&&!ib)q.push(cross(v[i],v[j],d[i],d[j]));else if(!ia&&ib)q.push(cross(v[i],v[j],d[i],d[j]),v[j].clone());}const a=[];for(const x of q)if(!a.length||x.distanceToSquared(a.at(-1))>EPS*EPS)a.push(x);if(a.length>1&&a[0].distanceToSquared(a.at(-1))<EPS*EPS)a.pop();for(let i=1;i+1<a.length;i++)out.push(...a[0].toArray(),...a[i].toArray(),...a[i+1].toArray());};
 for(let i=0;i<p.count;i+=3){const v=[0,1,2].map(k=>new THREE.Vector3(p.getX(i+k),p.getY(i+k),p.getZ(i+k)));
  // Primitive generators such as ConeGeometry emit zero-area apex triangles.
  // They have no surface and must not be interpreted as cut contours. Keep
  // arbitrarily small valid faces; reject only numerically zero-area input.
  if(new THREE.Vector3().crossVectors(v[1].clone().sub(v[0]),v[2].clone().sub(v[0])).lengthSq()<1e-24)continue;
  const d=v.map(x=>plane.distanceToPoint(x));if(d.some(x=>x>EPS)&&d.some(x=>x< -EPS)){const h=[];for(let e=0;e<3;e++){const j=(e+1)%3;if(d[e]*d[j]<-EPS*EPS)h.push(cross(v[e],v[j],d[e],d[j]));else if(Math.abs(d[e])<=EPS)h.push(v[e].clone());}const u=new Map(h.map(x=>[key(x),x]));if(u.size!==2){if(src!==input)src.dispose();return fail('triangle-plane intersection did not yield exactly two unique points');}const ks=[...u.keys()];for(const [k,x] of u)points.set(k,x);segments.push(ks);}clip(v,d,1,pos);clip(v,d,-1,neg);}
 // Canonicalize the clipped shell before extracting its rim. The previous
 // order extracted boundary edges from raw clipped triangles, then build()
 // could weld vertices, discard degenerate faces, or remove duplicate faces.
 // That made the cap follow edges which no longer existed in the final shell.
 const cleanedSurface=build(pos,pos.length/3),cleanIndex=cleanedSurface.index.array,cleanPosition=cleanedSurface.attributes.position,cleanValues=[];
 for(let i=0;i<cleanIndex.length;i++){
  const id=cleanIndex[i];cleanValues.push(cleanPosition.getX(id),cleanPosition.getY(id),cleanPosition.getZ(id));
 }
 pos.length=0;pos.push(...cleanValues);
 // Discard the preliminary raw-intersection segments: the authoritative
 // contour below is rebuilt from the canonical welded shell only.
 segments.length=0;points.clear();
 // Extract the cut rim using canonical welded vertex IDs, not rounded
 // coordinate strings. Quantized coordinate keys can merge distinct points
 // or split a shared point at cell boundaries, changing the contour graph.
 const boundary=new Map();
 for(let i=0;i<cleanIndex.length;i+=3){
  const tri=[cleanIndex[i],cleanIndex[i+1],cleanIndex[i+2]];
  for(let e=0;e<3;e++){
   const ia=tri[e],ib=tri[(e+1)%3];
   const a=new THREE.Vector3(cleanPosition.getX(ia),cleanPosition.getY(ia),cleanPosition.getZ(ia));
   const b=new THREE.Vector3(cleanPosition.getX(ib),cleanPosition.getY(ib),cleanPosition.getZ(ib));
   if(Math.abs(plane.distanceToPoint(a))>EPS*4||Math.abs(plane.distanceToPoint(b))>EPS*4||ia===ib)continue;
   const lo=Math.min(ia,ib),hi=Math.max(ia,ib),edge=lo+':'+hi;
   const item=boundary.get(edge);
   if(item)item.count++;
   else boundary.set(edge,{a:lo,b:hi,count:1});
   points.set(ia,a);points.set(ib,b);
  }
 }
 for(const {a,b,count} of boundary.values())if(count===1)segments.push([a,b]);
 cleanedSurface.dispose();
 if(pos.length<9||neg.length<9||segments.length<3){if(src!==input)src.dispose();return fail('empty half or fewer than three cap boundary edges');}
 const adj=new Map();for(const [a,b] of segments){if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());adj.get(a).add(b);adj.get(b).add(a);}if([...adj.values()].some(x=>x.size!==2)){if(src!==input)src.dispose();return fail('cap boundary vertex degree is not two');}
 const start=adj.keys().next().value,loop=[start];let prev=null,cur=start;for(let i=0;i<=adj.size;i++){const next=[...adj.get(cur)].find(x=>x!==prev);if(!next||next===start)break;if(loop.includes(next)){if(src!==input)src.dispose();return fail('cap boundary revisits a vertex before closing');}loop.push(next);prev=cur;cur=next;}if(loop.length!==adj.size||!adj.get(cur).has(start)){if(src!==input)src.dispose();return fail('cap boundary is not one closed loop');}
 const n=plane.normal.clone().normalize(),ref=Math.abs(n.y)<.9?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0),u=new THREE.Vector3().crossVectors(ref,n).normalize(),vaxis=new THREE.Vector3().crossVectors(n,u).normalize(),p3=loop.map(k=>points.get(k)),center=p3.reduce((a,b)=>a.add(b),new THREE.Vector3()).multiplyScalar(1/p3.length),contour=p3.map(x=>new THREE.Vector2(x.clone().sub(center).dot(u),x.clone().sub(center).dot(vaxis)));
 let area=0;for(let i=0;i<contour.length;i++){const a=contour[i],b=contour[(i+1)%contour.length];area+=a.x*b.y-b.x*a.y;}if(Math.abs(area)<EPS){if(src!==input)src.dispose();return fail('cap contour area below tolerance');}if(area<0){contour.reverse();p3.reverse();}
 // Remove numerically collinear contour vertices before triangulation. Earcut can
 // emit zero-area ears for long straight runs (common on subdivided box faces).
 // Their omitted boundary points are restored by splitting the adjacent cap
 // triangle edges below, so the shell/cap rim remains exactly conforming.
 const contourIds=Array.from({length:contour.length},(_,i)=>i);
 let simplified=true;
 while(simplified&&contourIds.length>3){
  simplified=false;
  for(let k=0;k<contourIds.length;k++){
   const prev=contourIds[(k+contourIds.length-1)%contourIds.length],cur=contourIds[k],next=contourIds[(k+1)%contourIds.length];
   const ab=contour[cur].clone().sub(contour[prev]),bc=contour[next].clone().sub(contour[cur]),ac=contour[next].clone().sub(contour[prev]);
   const cross=ab.x*bc.y-ab.y*bc.x,scale=Math.max(ab.lengthSq(),bc.lengthSq(),ac.lengthSq());
   if(scale>0&&Math.abs(cross)<=1e-8*scale){contourIds.splice(k,1);simplified=true;break;}
  }
 }
 const simpleContour=contourIds.map(i=>contour[i]),simpleTriangles=THREE.ShapeUtils.triangulateShape(simpleContour,[]);
 if(!simpleTriangles.length){if(src!==input)src.dispose();return fail('constrained cap triangulation produced no faces');}
 const edgeKey=(a,b)=>a<b?`${a}:${b}`:`${b}:${a}`,boundaryChains=new Map(),boundaryKeys=new Set();
 for(let i=0;i<contourIds.length;i++){
  const a=contourIds[i],b=contourIds[(i+1)%contourIds.length],chain=[a];let j=(a+1)%contour.length;
  while(j!==b){chain.push(j);j=(j+1)%contour.length;}
  chain.push(b);const key=edgeKey(a,b);boundaryChains.set(key,chain);boundaryKeys.add(edgeKey(i,(i+1)%contourIds.length));
 }
 // Validate the simplified polygon triangulation before expanding its boundary.
 const capEdgeCounts=new Map();
 for(const tri of simpleTriangles)for(let e=0;e<3;e++){
  const key=edgeKey(tri[e],tri[(e+1)%3]);capEdgeCounts.set(key,(capEdgeCounts.get(key)||0)+1);
 }
 for(let i=0;i<contourIds.length;i++){
  const key=edgeKey(i,(i+1)%contourIds.length),count=capEdgeCounts.get(key)||0;
  if(count!==1){if(src!==input)src.dispose();return fail(count===0?'cap triangulation omitted a simplified boundary edge':'cap triangulation used a simplified boundary edge more than once');}
 }
 for(const [key,count] of capEdgeCounts)if(!boundaryKeys.has(key)&&count!==2){
  if(src!==input)src.dispose();return fail('cap triangulation has an invalid internal edge incidence');
 }
 if(diagnostics)diagnostics.capTriangulation={plane:{normal:plane.normal.toArray(),constant:plane.constant},contour:p3.map(x=>x.toArray()),contourIds:contourIds.slice(),triangles:simpleTriangles.map(x=>x.map(i=>contourIds[i]))};
 const cap=[];
 for(const simpleTri of simpleTriangles){
  const tri=simpleTri.map(i=>contourIds[i]);
  const ab=contour[tri[1]].clone().sub(contour[tri[0]]),ac=contour[tri[2]].clone().sub(contour[tri[0]]),bc=contour[tri[2]].clone().sub(contour[tri[1]]);
  const signed=ab.x*ac.y-ab.y*ac.x,maxEdgeSq=Math.max(ab.lengthSq(),ac.lengthSq(),bc.lengthSq());
  if(Math.abs(signed)<=1e-8*maxEdgeSq)continue;
  const oriented=signed>0?tri:[tri[0],tri[2],tri[1]],expanded=[];
  for(let e=0;e<3;e++){
   const a=oriented[e],b=oriented[(e+1)%3],chain=boundaryChains.get(edgeKey(a,b));
   const ordered=chain?(chain[0]===a?chain:chain.slice().reverse()):[a,b];
   expanded.push(...ordered.slice(0,-1));
  }
  if(expanded.length===3){
   cap.push(...p3[oriented[0]].toArray(),...p3[oriented[1]].toArray(),...p3[oriented[2]].toArray());
  }else{
   const center=p3[oriented[0]].clone().add(p3[oriented[1]]).add(p3[oriented[2]]).multiplyScalar(1/3);
   for(let i=0;i<expanded.length;i++)cap.push(...center.toArray(),...p3[expanded[i]].toArray(),...p3[expanded[(i+1)%expanded.length]].toArray());
  }
 }
 if(cap.length<9){if(src!==input)src.dispose();return fail('cap triangulation produced no valid faces');}
 const make=(surface,rev)=>{const a=surface.slice();for(let i=0;i<cap.length;i+=9){if(rev)a.push(...cap.slice(i,i+3),...cap.slice(i+6,i+9),...cap.slice(i+3,i+6));else a.push(...cap.slice(i,i+9));}return build(a,surface.length/3);};
 const out={positive:make(pos,true),negative:make(neg,false),center,normal:n};if(src!==input)src.dispose();return out;
}