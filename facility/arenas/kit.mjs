// Parts kit: everything here is a real Roblox primitive, so the picture and the built arena are the same thing.
// Local frame: centre of the field at 0,0,0 (world -262.8, 821.4, 114.5). Field is |x|<120, |z|<94.5. Field walls end at y 20.5.
export const V={add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul:(a,s)=>[a[0]*s,a[1]*s,a[2]*s],dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
 cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len:a=>Math.hypot(...a),unit:a=>{const l=Math.hypot(...a)||1;return[a[0]/l,a[1]/l,a[2]/l]},lerp:(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)}
const rad=d=>d*Math.PI/180
// columns X,Y,Z -> Roblox row-major components
const M=(x,y,z)=>[x[0],y[0],z[0],x[1],y[1],z[1],x[2],y[2],z[2]]
export function eul(rx=0,ry=0,rz=0){rx=rad(rx);ry=rad(ry);rz=rad(rz);const[a,b,c,d,e,f]=[Math.cos(rx),Math.sin(rx),Math.cos(ry),Math.sin(ry),Math.cos(rz),Math.sin(rz)]
 // Ry*Rx*Rz
 return[c*e+d*b*f,-c*f+d*b*e,d*a, a*f,a*e,-b, -d*e+c*b*f,d*f+c*b*e,c*a]}
const I=[1,0,0,0,1,0,0,0,1]
export class Kit{
 constructor(seed=1){this.p=[];this.L=[];this.g='Shell';this.s=seed}
 rnd(a=1,b){this.s=(this.s*16807)%2147483647;const v=(this.s-1)/2147483646;return b===undefined?v*a:a+v*(b-a)}
 pick(a){return a[Math.floor(this.rnd(a.length))%a.length]}
 put(sh,pos,size,R,c,o={}){this.p.push({sh,pos,size:size.map(v=>Math.max(.05,Math.abs(v))),R,c,m:o.m||'SmoothPlastic',t:o.t||0,nc:o.nc?1:0,g:o.g||this.g,sign:o.sign,obj:this.obj});return this.p.at(-1)}
 box(x,y,z,sx,sy,sz,c,o={}){return this.put('Block',[x,y,z],[sx,sy,sz],o.r?eul(...o.r):(o.R||I),c,o)}
 // bottom-based box
 bb(x,y,z,sx,sy,sz,c,o={}){return this.box(x,y+sy/2,z,sx,sy,sz,c,o)}
 wedge(x,y,z,sx,sy,sz,c,o={}){return this.put('Wedge',[x,y,z],[sx,sy,sz],o.r?eul(...o.r):(o.R||I),c,o)}
 ball(x,y,z,r,c,o={}){return this.put('Ball',[x,y,z],[2*r,2*r,2*r],I,c,o)}
 ell(x,y,z,sx,sy,sz,c,o={}){return this.put('Ellip',[x,y,z],[sx,sy,sz],o.r?eul(...o.r):(o.R||I),c,o)}
 cyl(x,y,z,r,h,c,o={}){return this.put('Cylinder',[x,y+h/2,z],[h,2*r,2*r],M([0,1,0],[-1,0,0],[0,0,1]),c,o)}
 frame(a,b,upHint=[0,1,0]){const z=V.unit(V.sub(b,a));let u=Math.abs(V.dot(z,upHint))>.98?[1,0,0]:upHint;const x=V.unit(V.cross(u,z)),y=V.cross(z,x);return{x,y,z}}
 beam(a,b,w,h,c,o={}){const f=this.frame(a,b,o.up);return this.put('Block',V.lerp(a,b,.5),[w,h,V.len(V.sub(b,a))],M(f.x,f.y,f.z),c,o)}
 rod(a,b,r,c,o={}){const f=this.frame(a,b);return this.put('Cylinder',V.lerp(a,b,.5),[V.len(V.sub(b,a)),2*r,2*r],M(f.z,f.y,V.mul(f.x,-1)),c,o)}
 ellb(a,b,w,h,c,o={}){const f=this.frame(a,b,o.up);return this.put('Ellip',V.lerp(a,b,.5),[w,h,V.len(V.sub(b,a))],M(f.x,f.y,f.z),c,o)}
 tri(a,b,c,col,o={}){const th=o.th||.3;let ab=V.sub(b,a),ac=V.sub(c,a),bc=V.sub(c,b);const d1=V.dot(ab,ab),d2=V.dot(ac,ac),d3=V.dot(bc,bc)
  if(d1>d2&&d1>d3)[c,a]=[a,c];else if(d2>d3&&d2>d1)[a,b]=[b,a]
  ab=V.sub(b,a);ac=V.sub(c,a);bc=V.sub(c,b);const r=V.unit(V.cross(ac,ab)),up=V.unit(V.cross(bc,r)),bk=V.unit(bc),h=Math.abs(V.dot(ab,up));if(!(h>.02))return
  const l1=Math.abs(V.dot(ab,bk)),l2=Math.abs(V.dot(ac,bk))
  if(l1>.05)this.put('Wedge',V.lerp(a,b,.5),[th,h,l1],M(r,up,bk),col,o)
  if(l2>.05)this.put('Wedge',V.lerp(a,c,.5),[th,h,l2],M(V.mul(r,-1),up,V.mul(bk,-1)),col,o)}
 quad(a,b,c,d,col,o){this.tri(a,b,c,col,o);this.tri(a,c,d,col,o)}
 ring(c,r,n,a0=0,tilt){return[...Array(n)].map((_,i)=>{const a=rad(a0)+i/n*2*Math.PI;let p=[Math.cos(a)*r,0,Math.sin(a)*r];if(tilt)p=tilt(p);return V.add(c,p)})}
 loft(rings,col,o={}){for(let k=0;k<rings.length-1;k++){const A=rings[k],B=rings[k+1],C=Array.isArray(col)?col[k%col.length]:col;const n=A.length;for(let i=0;i<n;i++){const j=(i+1)%n;if(B.length===1)this.tri(A[i],A[j],B[0],C,o);else this.quad(A[i],A[j],B[j],B[i],C,o)}}}
 cone(x,y,z,r,h,n,col,o={}){this.loft([this.ring([x,y,z],r,n,o.a0||0),[[x+(o.lx||0),y+h,z+(o.lz||0)]]],col,o)}
 hoop(c,r,n,w,h,col,o={}){ // ring of beams; o.axes=[u,v]
  const[u,v]=o.axes||[[1,0,0],[0,0,1]];const pt=i=>{const a=i/n*2*Math.PI;return V.add(c,V.add(V.mul(u,Math.cos(a)*r),V.mul(v,Math.sin(a)*r)))};const nrm=V.unit(V.cross(u,v));
  for(let i=0;i<n;i++)this.beam(pt(i-.02),pt(i+1.02),w,h,Array.isArray(col)?col[i%col.length]:col,{...o,up:nrm})}
 arch(c,u,w,h,t,d,col,o={}){ // pointed (gothic) or round arch, opening centre-bottom c, along unit dir u
  const n=o.n||5,pt=[],H=h*(o.spring??.5);const A=s=>V.add(c,V.add(V.mul(u,s*w/2),[0,0,0]));
  for(const s of[-1,1]){this.beam(A(s),V.add(A(s),[0,H,0]),d,t,col,{...o,up:u});let prev=V.add(A(s),[0,H,0]);for(let i=1;i<=n;i++){const q=i/n;let px,py;if(o.round){px=Math.cos(q*Math.PI/2);py=Math.sin(q*Math.PI/2)}else{const R=1.25,a=q*Math.acos((R-1)/R);px=Math.cos(a)*R-(R-1);py=Math.sin(a)*R/Math.sqrt(R*R-(R-1)**2)}
    const p=V.add(c,V.add(V.mul(u,s*px*w/2),[0,H+py*(h-H),0]));const e=V.unit(V.sub(p,prev));this.beam(V.sub(prev,V.mul(e,t*.42)),V.add(p,V.mul(e,t*.42)),d,t,col,{...o,up:u});prev=p}}}
 sign(x,y,z,w,h,ry,sign,o={}){return this.put('Block',[x,y,z],[w,h,o.th||.4],eul(o.rx||0,ry,0),o.c||'#111111',{...o,nc:1,sign})}
 light(x,y,z,c,i=1,d=90){this.L.push({p:[x,y,z],c,i,d})}
 // seating: segs = d -> [[P,Q],...] inner edge of the row at distance d outward (x,z pairs)
 tier(o){const g=this.g,{segs,rows,y0,rise=1.5,tread=3,seat,step,stepM='Concrete',aisle=3.2,secs=()=>1,fans=.6,fanC,back=true,seatM='SmoothPlastic',bench}=o
  for(let r=0;r<rows;r++){const y=y0+r*rise,S=segs(r*tread,r);S.forEach(([P,Q],si)=>{if(!P)return;const dx=Q[0]-P[0],dz=Q[1]-P[1],L=Math.hypot(dx,dz);if(L<2)return;const u=[dx/L,0,dz/L];let n=[-u[2],0,u[0]];const mx=(P[0]+Q[0])/2,mz=(P[1]+Q[1])/2;if(n[0]*mx+n[2]*mz<0)n=V.mul(n,-1)
    const at=(s,d,yy)=>[mx+u[0]*s+n[0]*d,yy,mz+u[2]*s+n[2]*d],R=M(u[0]*n[2]-u[2]*n[0]>0?u:V.mul(u,-1),[0,1,0],n) // x along row, z outward
    const H=rise*(r?2:1)+.2+(r===0?(o.skirt||0):0)
    this.put('Block',at(0,tread*.5,y+rise-H/2),[L+(o.lap??.05),H,tread*1.04],R,typeof step==='function'?step(r,si):step,{m:stepM,g:'Stands'})
    const ns=secs(si,L),sl=L/ns;for(let k=0;k<ns;k++){const c0=-L/2+(k+.5)*sl,w=sl-aisle;if(w<2)continue;const col=seat(r,si,k,ns)
     if(bench)this.put('Block',at(c0,tread*.66,y+rise+.45),[w,.9,1.3],R,col,{m:seatM,g:'Seats'})
     else{this.put('Block',at(c0,tread*.6,y+rise+.75),[w,.35,1.3],R,col,{m:seatM,g:'Seats',nc:1});if(back)this.put('Block',at(c0,tread*.86,y+rise+1.35),[w,1.9,.35],R,col,{m:seatM,g:'Seats',nc:1})}
     if(fans>0)for(let s=-w/2+1;s<w/2-.8;s+=2.1)if(this.rnd()<fans)this.fan(at(c0+s+this.rnd(-.25,.25),tread*.55,y+rise),R,fanC)}})}}
 fan(p,R,C){const up=this.rnd()<.35,h=up?2.5:1.9,b=up?.9:.6;this.put('Block',[p[0],p[1]+b+h/2-.3,p[2]],[1.35,h,.9],R,this.pick(C),{g:'Crowd',nc:1});this.put('Ball',[p[0],p[1]+b+h+.25,p[2]],[1.05,1.05,1.05],I,this.pick(['#f0c8a0','#d9a577','#a8744a','#6f4a2f','#f7dcc0','#3a2a20']),{g:'Crowd',nc:1})
  if(up&&this.rnd()<.3)this.put('Block',[p[0],p[1]+b+h+1.7,p[2]],[1.9,.8,.12],R,this.pick(C),{g:'Crowd',nc:1})}
}
// straight sides / arcs for seating
export const side=(sgn,x0,x1,z0,grow=0)=>d=>[[[x0-d*grow,sgn*(z0+d)],[x1+d*grow,sgn*(z0+d)]]]
export const end=(sgn,z0,z1,x0)=>d=>[[[sgn*(x0+d),z0],[sgn*(x0+d),z1]]]
export const arc=(cx,cz,r0,a0,a1,n)=>d=>[...Array(n)].map((_,i)=>{const f=k=>{const a=rad(a0+(a1-a0)*k/n);return[cx+Math.cos(a)*(r0+d),cz+Math.sin(a)*(r0+d)]};return[f(i),f(i+1)]})
