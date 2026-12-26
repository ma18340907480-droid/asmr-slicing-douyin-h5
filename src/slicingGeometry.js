import * as THREE from 'three';
const EPS=1e-7, WELD=1e-5; // match Float32 clipping precision and the geometric validation tolerance
const key=p=>[p.x,p.y,p.z].map(v=>Math.round(v/WELD)).join(',');
function build(values,surfaceVertexCount){
 const vertices=[],buckets=new Map(),faces=[],seen=new Set();let surfaceIndexCount=0;
 const cell=(x,y,z)=>`${x},${y},${z}`;
 const vertexId=p=>{
  const cx=Math.floor(p.x/WELD),cy=Math.floor(p.y/WELD),cz=Math.floor(p.z/WELD),limit=WELD*WELD;
  let best=-1,bestD=limit;
  // Search adjacent spatial-hash cells: rounding alone misses close points
  // whenever they fall on opposite sides of a quantization boundary.
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
   const ids=buckets.get(cell(cx+x,cy+y,cz+z));if(!ids)continue;
   for(const id of ids){const dx=p.x-vertices[id*3],dy=p.y-vertices[id*3+1],dz=p.z-vertices[id*3+2],d=dx*dx+dy*dy+dz*dz;if(d<=bestD){best=id;bestD=d;}}
  }
  if(best>=0)return best;
  const id=vertices.length/3;vertices.push(...p.toArray());const k=cell(cx,cy,cz);
  if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(id);return id;
 };
 for(let i=0;i<values.length;i+=9){
  const tri=[];
  for(let j=0;j<9;j+=3){const p=new THREE.Vector3(...values.slice(i+j,i+j+3));tri.push(vertexId(p));}
  if(new Set(tri).size!==3)continue;
  const a=new THREE.Vector3(...vertices.slice(tri[0]*3,tri[0]*3+3)),b=new THREE.Vector3(...vertices.slice(tri[1]*3,tri[1]*3+3)),c=new THREE.Vector3(...vertices.slice(tri[2]*3,tri[2]*3+3));
  // Keep small but valid surface triangles: dropping them opens tiny holes along the cut rim.
  if(new THREE.Vector3().crossVectors(b.sub(a),c.sub(a)).lengthSq()<1e-24)continue;
  const f=[...tri].sort((x,y)=>x-y).join(':');if(seen.has(f))continue;seen.add(f);faces.push(...tri);if(i<surfaceVertexCount*3)surfaceIndexCount+=3;
 }
 const used=[...new Set(faces)],remap=new Map(used.map((v,i)=>[v,i])),pos=[];for(const id of used)pos.push(...vertices.slice(id*3,id*3+3));
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(faces.map(i=>remap.get(i)));g.clearGroups();if(surfaceIndexCount)g.addGroup(0,surfaceIndexCount,0);if(faces.length>surfaceIndexCount)g.addGroup(surfaceIndexCount,faces.length-surfaceIndexCount,1);g.computeVertexNormals();g.computeBoundingSphere();return g;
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
 const cleanedSurface=build(pos,pos.length/3),cleanValues=[];
 const cleanIndex=cleanedSurface.index.array,cleanPosition=cleanedSurface.attributes.position;
 for(let i=0;i<cleanIndex.length;i++){
  const id=cleanIndex[i];cleanValues.push(cleanPosition.getX(id),cleanPosition.getY(id),cleanPosition.getZ(id));
 }
 cleanedSurface.dispose();pos.length=0;pos.push(...cleanValues);
 // Derive the cap contour from the actual clipped surface boundary, not a
 // second, independently reconstructed set of triangle-plane intersections.
 // This guarantees cap edges reuse the same Float32 coordinates as the shell.
 segments.length=0;points.clear();
 const boundary=new Map();
 for(let i=0;i<pos.length;i+=9){
  const tri=[0,1,2].map(k=>new THREE.Vector3(pos[i+k*3],pos[i+k*3+1],pos[i+k*3+2]));
  for(let e=0;e<3;e++){
   const a=tri[e],b=tri[(e+1)%3];
   if(Math.abs(plane.distanceToPoint(a))>EPS*4||Math.abs(plane.distanceToPoint(b))>EPS*4||a.distanceToSquared(b)<=EPS*EPS)continue;
   const ka=key(a),kb=key(b),edge=ka<kb?ka+'|'+kb:kb+'|'+ka;
   const item=boundary.get(edge);
   if(item)item.count++;
   else boundary.set(edge,{ka,kb,count:1});
   points.set(ka,a);points.set(kb,b);
  }
 }
 // A cut-plane edge shared by two clipped surface triangles is internal,
 // so cancel even incidences. Only edges appearing once form the cap rim.
 for(const {ka,kb,count} of boundary.values())if(count===1)segments.push([ka,kb]);
 if(pos.length<9||neg.length<9||segments.length<3){if(src!==input)src.dispose();return fail('empty half or fewer than three cap boundary edges');}
 const adj=new Map();for(const [a,b] of segments){if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());adj.get(a).add(b);adj.get(b).add(a);}if([...adj.values()].some(x=>x.size!==2)){if(src!==input)src.dispose();return fail('cap boundary vertex degree is not two');}
 const start=adj.keys().next().value,loop=[start];let prev=null,cur=start;for(let i=0;i<=adj.size;i++){const next=[...adj.get(cur)].find(x=>x!==prev);if(!next||next===start)break;if(loop.includes(next)){if(src!==input)src.dispose();return fail('cap boundary revisits a vertex before closing');}loop.push(next);prev=cur;cur=next;}if(loop.length!==adj.size||!adj.get(cur).has(start)){if(src!==input)src.dispose();return fail('cap boundary is not one closed loop');}
 const n=plane.normal.clone().normalize(),ref=Math.abs(n.y)<.9?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0),u=new THREE.Vector3().crossVectors(ref,n).normalize(),vaxis=new THREE.Vector3().crossVectors(n,u).normalize(),p3=loop.map(k=>points.get(k)),center=p3.reduce((a,b)=>a.add(b),new THREE.Vector3()).multiplyScalar(1/p3.length),contour=p3.map(x=>new THREE.Vector2(x.clone().sub(center).dot(u),x.clone().sub(center).dot(vaxis)));
 let area=0;for(let i=0;i<contour.length;i++){const a=contour[i],b=contour[(i+1)%contour.length];area+=a.x*b.y-b.x*a.y;}if(Math.abs(area)<EPS){if(src!==input)src.dispose();return fail('cap contour area below tolerance');}if(area<0){contour.reverse();p3.reverse();}
 // Triangulate the complete contour, including concave polygons. The
 // triangulator returns indices into the original contour, so cap vertices
 // are reused exactly rather than reconstructed from a second polygon.
 const triangles=THREE.ShapeUtils.triangulateShape(contour,[]);
 if(!triangles.length){if(src!==input)src.dispose();return fail('constrained cap triangulation produced no faces');}
 // Require every original rim edge to be present in the triangulation. If a
 // triangulator ever drops a collinear boundary point, reject rather than
 // silently creating a T-junction between shell and cap.
 const capEdges=new Set();
 for(const tri of triangles)for(let e=0;e<3;e++){
  const a=tri[e],b=tri[(e+1)%3],edge=a<b?`${a}:${b}`:`${b}:${a}`;
  capEdges.add(edge);
 }
 for(let i=0;i<contour.length;i++){
  const j=(i+1)%contour.length,edge=i<j?`${i}:${j}`:`${j}:${i}`;
  if(!capEdges.has(edge)){if(src!==input)src.dispose();return fail('cap triangulation omitted a boundary edge');}
 }
 const cap=[];
 for(const tri of triangles){
  const a=p3[tri[0]],b=p3[tri[1]],c=p3[tri[2]];
  const signed=(contour[tri[1]].x-contour[tri[0]].x)*(contour[tri[2]].y-contour[tri[0]].y)-(contour[tri[1]].y-contour[tri[0]].y)*(contour[tri[2]].x-contour[tri[0]].x);
  if(Math.abs(signed)<=EPS)continue;
  if(signed>0)cap.push(...a.toArray(),...b.toArray(),...c.toArray());
  else cap.push(...a.toArray(),...c.toArray(),...b.toArray());
 }
 if(cap.length<9){if(src!==input)src.dispose();return fail('cap triangulation produced no valid faces');}
 const make=(surface,rev)=>{const a=surface.slice();for(let i=0;i<cap.length;i+=9){if(rev)a.push(...cap.slice(i,i+3),...cap.slice(i+6,i+9),...cap.slice(i+3,i+6));else a.push(...cap.slice(i,i+9));}return build(a,surface.length/3);};
 const out={positive:make(pos,true),negative:make(neg,false),center,normal:n};if(src!==input)src.dispose();return out;
}