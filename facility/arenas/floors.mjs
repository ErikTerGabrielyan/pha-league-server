// Entrance, floors and ladders: what turns a picture of an arena into one you can walk round.
const H=0.5
const aabb=p=>{const R=p.R,s=p.size,e=[0,1,2].map(i=>(Math.abs(R[i*3])*s[0]+Math.abs(R[i*3+1])*s[1]+Math.abs(R[i*3+2])*s[2])/2);return[0,1,2].map(i=>[p.pos[i]-e[i],p.pos[i]+e[i]])}
const square=R=>R.every(v=>Math.abs(v)<1e-3||Math.abs(Math.abs(v)-1)<1e-3)
// cuts a box-shaped hole; whole objects (k.obj) that reach into it go, square blocks are cut to fit
export function carve(k,bx){const I=[1,0,0,0,1,0,0,0,1],hit=b=>b.every((r,i)=>r[1]>bx[i][0]+.05&&r[0]<bx[i][1]-.05)
 const dead=new Set(k.p.filter(p=>p.obj&&hit(aabb(p))).map(p=>p.obj));const out=[];let cut=0,gone=0
 for(const p of k.p){if(p.obj&&dead.has(p.obj)){gone++;continue}const b=aabb(p);if(p.g==='WallSkin'||!hit(b)){out.push(p);continue}
  if(p.sh!=='Block'||!square(p.R)||p.sign){gone++;continue}cut++;let r=b.map(q=>[...q])
  for(let i=0;i<3;i++){
   for(const s of[0,1]){const lo=s?bx[i][1]:r[i][0],hi=s?r[i][1]:bx[i][0];if(hi-lo<=.25)continue
    const q=r.map(v=>[...v]);q[i]=[lo,hi];if(p.g!=='Seats'||i===0)out.push({...p,pos:q.map(v=>(v[0]+v[1])/2),size:q.map(v=>v[1]-v[0]),R:I})}
   r[i]=[Math.max(r[i][0],bx[i][0]),Math.min(r[i][1],bx[i][1])]}}
 k.p=out;return[cut,gone]}
// the way in: fans walk in from z -170, referees and media arrive at z -147, and everyone looks out over the field
export function gate(k,{w=34,top=76,back=156,front=126,c,m,wall,wm,rail,glass,cols=1,roof=1}){
 carve(k,[[-w,w],[50,top],[-back,-front+.6]]);const d=170-front
 k.g='Ground';k.bb(0,50,-(front+d/2),2*w,8.6,d,c,{m});k.g='Shell'
 k.bb(0,58.6,-(front+.3),2*w-2,3.2,.5,glass,{m:'Glass',t:.85});k.bb(0,61.8,-(front+.3),2*w-2,.5,.9,rail,{m:'Metal'})
 if(!roof)for(const q of[-1,1]){k.bb(q*(w-.3),58.6,-(front+(back-front)/2),.5,3.2,back-front,glass,{m:'Glass',t:.85});k.bb(q*(w-.3),61.8,-(front+(back-front)/2),.9,.5,back-front,rail,{m:'Metal'})}
 else{k.bb(0,top,-(front+back)/2,2*w+4,2,back-front+1,wall,{m:wm});for(const q of[-1,1]){k.bb(q*(w+.5),58.2,-(front+back)/2,1.6,top-58.2,back-front,wall,{m:wm});if(cols)for(const z of[front+2,front+22])k.cyl(q*(w-4),58.6,-z,1.5,top-58.6,rail,{m:'Metal'})}}
 if(roof)k.sign(0,top+(-3.2),-(back+.9),30,6,180,'word',{th:.6})
 for(const q of[-1,1]){k.bb(q*(w*.53),58.6,-(front+5),w*.45,3,3,wall,{m:wm})}}
// every place a player can stand, on a 1 stud grid
const X0=-212,Z0=-202,NX=424,NZ=404,idx=(i,j)=>i*NZ+j
function spans(k,extra=[]){const col=Array.from({length:NX*NZ},()=>[]);const fixed=[[0,-580,1800,820],[0,580,1800,820],[-550,0,700,360],[550,0,700,360]].map(q=>({sh:'Block',pos:[q[0],55.5,q[1]],size:[q[2],2,q[3]],R:[1,0,0,0,1,0,0,0,1]}))
 for(const p of[...k.p,...extra,...fixed]){if(p.nc||p.sh==='Truss')continue;const b=aabb(p);if(b[1][0]>160)continue;const R=p.R,sq=square(R),hs=p.size.map(v=>v/2);
  for(let i=Math.max(0,Math.floor(b[0][0]-X0));i<Math.min(NX,Math.ceil(b[0][1]-X0));i++)for(let j=Math.max(0,Math.floor(b[2][0]-Z0));j<Math.min(NZ,Math.ceil(b[2][1]-Z0));j++){const x=i+X0+H-p.pos[0],z=j+Z0+H-p.pos[2];
   if(sq){if(x+p.pos[0]<b[0][0]||x+p.pos[0]>b[0][1]||z+p.pos[2]<b[2][0]||z+p.pos[2]>b[2][1])continue;col[idx(i,j)].push([b[1][0],b[1][1]]);continue}
   // where a straight up-and-down line meets the (turned) box
   let lo=-1e9,hi=1e9;for(let a=0;a<3;a++){const o=R[a]*x+R[6+a]*z,d=R[3+a];if(Math.abs(d)<1e-6){if(Math.abs(o)>hs[a]){lo=1;hi=0;break}}else{const t1=(-hs[a]-o)/d,t2=(hs[a]-o)/d;lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2))}}
   if(hi>lo)col[idx(i,j)].push([p.pos[1]+lo,p.pos[1]+hi])}}
 return col.map(c=>{c.sort((a,b)=>a[0]-b[0]);const o=[];for(const s of c){const l=o.at(-1);if(l&&s[0]<=l[1]+.1)l[1]=Math.max(l[1],s[1]);else o.push([...s])}return o})}
// kept clear: the field with its walls, and the team boxes at the two ends
const off=(x,z)=>(Math.abs(x)<121.6&&Math.abs(z)<95.6)||(Math.abs(x)<142&&Math.abs(z)<36)
const outside=(x,z)=>Math.abs(x)>199||Math.abs(z)>169
// fills every hole you could fall through, as high as the lowest thing next to it
export function fill(k,c,m){const col=spans(k),hole=new Uint8Array(NX*NZ);for(let i=0;i<NX;i++)for(let j=0;j<NZ;j++){const x=i+X0+H,z=j+Z0+H;if(!off(x,z)&&!col[idx(i,j)].length)hole[idx(i,j)]=1}
 let n=0;k.g='Ground';const seen=new Uint8Array(NX*NZ);for(let i=0;i<NX;i++)for(let j=0;j<NZ;j++){if(!hole[idx(i,j)]||seen[idx(i,j)])continue;const st=[[i,j]],cells=[],nb=[];seen[idx(i,j)]=1
  while(st.length){const[a,b]=st.pop();cells.push([a,b]);for(const[u,v]of[[1,0],[-1,0],[0,1],[0,-1]]){const q=a+u,w=b+v;if(q<0||w<0||q>=NX||w>=NZ)continue;if(hole[idx(q,w)]){if(!seen[idx(q,w)]){seen[idx(q,w)]=1;st.push([q,w])}}else for(const s of col[idx(q,w)])if(s[1]<70)nb.push(s[1])}}
  nb.sort((a,b)=>a-b);const top=cells.some(([a,b])=>Math.abs(a+X0+H)<152&&Math.abs(b+Z0+H)<36)?20.4:Math.min(56.4,Math.max(20,nb[Math.floor(nb.length*.1)]??20));const left=new Set(cells.map(q=>idx(...q)))
  for(const[a,b]of cells.sort((p,q)=>p[0]-q[0]||p[1]-q[1])){if(!left.has(idx(a,b)))continue;let e=b;while(left.has(idx(a,e+1)))e++;let f=a;for(;;){let ok=1;for(let v=b;v<=e&&ok;v++)if(!left.has(idx(f+1,v)))ok=0;if(!ok)break;f++}for(let u=a;u<=f;u++)for(let v=b;v<=e;v++)left.delete(idx(u,v))
   const W=f-a+1,D=e-b+1;k.bb(a+X0+W/2,top-4,b+Z0+D/2,W+.1,4,D+.1,c,{m});n++}}
 k.g='Shell';return n}
// follows a player who can walk, jump 6 studs and climb ladders, and adds a ladder wherever they'd be stuck
export function ladders(k,c,add=true){const JUMP=6,ROOM=5;let lads=k.p.filter(p=>p.sh==='Truss').map(p=>({x:p.pos[0],z:p.pos[2],y0:p.pos[1]-p.size[1]/2,y1:p.pos[1]+p.size[1]/2})),n=0,rep
 const col=spans(k),lev=col.map(c=>c.map((s,i)=>[s[1],(c[i+1]?.[0]??1e9)]).filter(s=>s[1]-s[0]>=ROOM&&s[0]<66));const id=[],at=[];lev.forEach((l,q)=>{id.push(at.length);l.forEach(s=>at.push([q,s[0],s[1]]))})
 const ok=q=>{const x=Math.floor(q/NZ)+X0+H,z=q%NZ+Z0+H;return!off(x,z)};const edges=(a,f)=>{const[q,y,c]=at[a],i=Math.floor(q/NZ),j=q%NZ;for(const[u,v]of[[1,0],[-1,0],[0,1],[0,-1]]){const r=i+u,s=j+v;if(r<0||s<0||r>=NX||s>=NZ)continue;const t=idx(r,s);if(!ok(t))continue;lev[t].forEach((l,w)=>f(id[t]+w,l[0],l[1],y,c))}}
 // can you get from a to b: not too high, and room for a body at the higher of the two
 const can=(y,c,y2,c2)=>y2-y<=JUMP&&Math.min(c,c2)-Math.max(y,y2)>=ROOM-.5
 for(let round=0;round<60;round++){
  // back: every spot from which the entrance can be reached
  const good=new Uint8Array(at.length);const start=at.findIndex(a=>Math.floor(a[0]/NZ)===0-X0&&a[0]%NZ===-147-Z0&&Math.abs(a[1]-58.6)<1);if(start<0){console.log('   no floor at the referees');return 0}
  // forward reach too, so sealed rooms nobody can enter don't count
  const reach=new Uint8Array(at.length);const lad=a=>{const[q,y]=at[a],x=Math.floor(q/NZ)+X0+H,z=q%NZ+Z0+H;return lads.filter(l=>Math.abs(l.x-x)<3.2&&Math.abs(l.z-z)<3.2&&y>l.y0-7&&y<l.y1+3)}
  const spots=l=>{const o=[];for(let i=Math.floor(l.x-3-X0);i<=l.x+3-X0;i++)for(let j=Math.floor(l.z-3-Z0);j<=l.z+3-Z0;j++){if(i<0||j<0||i>=NX||j>=NZ)continue;const t=idx(i,j);if(ok(t))lev[t].forEach((v,w)=>{if(v[0]>l.y0-7&&v[0]<l.y1+3)o.push(id[t]+w)})}return o};const LS=lads.map(spots),byspot=new Map();LS.forEach((s,i)=>s.forEach(a=>byspot.set(a,[...(byspot.get(a)||[]),i])))
  const flood=(mark,dir)=>{const st=[start];mark[start]=1;while(st.length){const a=st.pop();for(const l of byspot.get(a)||[])for(const b of LS[l])if(!mark[b]){mark[b]=1;st.push(b)}edges(a,(b,y2,c2,y,c)=>{if(!mark[b]&&(dir?can(y,c,y2,c2):can(y2,c2,y,c))){mark[b]=1;st.push(b)}})}};flood(good,false);flood(reach,true)
  const bad=[];for(let a=0;a<at.length;a++)if(reach[a]&&!good[a])bad.push(a);rep=bad.length;if(!bad.length||!add)break
  // the lowest wall between a stuck spot and a good one gets a ladder
  // biggest stuck area first
  const B=new Set(bad),areas=[];for(const a of bad){if(!B.has(a))continue;B.delete(a);const st=[a],ar=[];while(st.length){const b=st.pop();ar.push(b);edges(b,(e,y2,c2,y,c)=>{if(B.has(e)&&can(y,c,y2,c2)&&can(y2,c2,y,c)){B.delete(e);st.push(e)}})}areas.push(ar)}
  areas.sort((a,b)=>b.length-a.length);let done=0
  for(const ar of areas.slice(0,6)){if(ar.length<3)continue;let best=null;for(const a of ar)edges(a,(b,y2,c2,y,c)=>{if(!good[b]||y2<=y||c-y<y2-y+4||c2-y2<ROOM)return;const q=at[a][0],x=Math.floor(q/NZ)+X0+H,z=q%NZ+Z0+H,s=y2-y+Math.abs(Math.abs(x)-90)*.02;if(!best||s<best.s)best={s,x,z,y,y2,t:at[b][0]}})
   if(!best)continue;const H2=Math.ceil((best.y2-best.y+1.5)/2)*2;const tx=Math.floor(best.t/NZ)+X0+H,tz=best.t%NZ+Z0+H;const px=best.x-(tx-best.x)*.55,pz=best.z-(tz-best.z)*.55;k.put('Truss',[px,best.y+H2/2,pz],[2,H2,2],[1,0,0,0,1,0,0,0,1],c,{m:'Metal'});lads.push({x:px,z:pz,y0:best.y,y1:best.y+H2});n++;done++}
  if(!done)break}
 return[n,rep]}
