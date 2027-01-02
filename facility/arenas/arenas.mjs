import {Kit,V,side,end,arc} from './kit.mjs'
import fs from 'fs'
import {gate,fill,ladders,carve} from './floors.mjs'
let OBJ=0
const obj=(k,f)=>{k.obj=++OBJ;f();k.obj=undefined}
const sgn=[-1,1]
// ---- shared plain pieces -------------------------------------------------------------------------------------------
function plaza(k,c,m,c2){ // everyone walks in from here: fans spawn at 0,59,-280, referees and media at -5,59,-147
 k.g='Plaza';k.bb(0,56.6,-235,110,2,130,c,{m});for(let i=-2;i<=2;i++)k.bb(i*18,58.6,-235,1,.12,128,c2,{m,nc:1});k.g='Shell'}
function faceWalls(k,c,m,trim,glow){ // thin skins over the field walls, no collisions so the ball still hits the real wall
 k.g='WallSkin';for(const s of sgn){ // flush with the real faces (z 94.0, x 119.95): the walls stay where they are and as high as they are
  k.box(0,10.2,s*93.97,238,20.4,.05,c,{m,nc:1});k.box(0,19.6,s*93.95,238,1.2,.05,trim,{nc:1,m:glow?'Neon':'SmoothPlastic'})
  for(const z of sgn)k.box(s*119.92,10.2,z*54,.05,20.4,77,c,{m,nc:1}),k.box(s*119.9,19.6,z*54,.05,1.2,77,trim,{nc:1,m:glow?'Neon':'SmoothPlastic'})}k.g='Shell'}
// walkways round the corners and behind the ends, the same plan as Toronto's
function walks(k,c,d,m,{back=1,cx=[115,149]}={}){k.g='Ground';for(const x of sgn)for(const z of sgn){k.bb(x*140.8,28,z*115,38.4,6,42,c,{m});k.bb(x*119.9,28,z*116,3.8,6,40,c,{m});k.bb(x*178,20,z*140,62,36.6,94,d,{m});if(cx)k.bb(x*(cx[0]+cx[1])/2,28,z*147,cx[1]-cx[0],28.6,42,d,{m})}
 for(const s of sgn){if(back)k.bb(0,54,s*173,304,2.7,16,d,{m});k.bb(s*196,40,0,24,16.6,192,d,{m});k.bb(s*150.5,16,0,17,4.4,74,d,{m});k.bb(s*157.7,18,0,1.6,20.8,190,d,{m})}k.g='Shell'}
const lanternRow=(k,a,b,n,sag,f)=>{let pr=a;for(let i=1;i<=n;i++){const t=i/n,p=V.lerp(a,b,t);p[1]-=Math.sin(Math.PI*t)*sag;k.beam(pr,p,.15,.15,'#20180f',{nc:1});if(i<n)f(p,i);pr=p}}
// ======================= TORONTO WIZARDS : THE SPIRE =================================================================
// Toronto at night: the CN Tower as a wizard's staff behind the scoreboard, the downtown skyline all round, the clock tower of Old
// City Hall (its roof bent like a hat) at the other end, white roof ribs like the dome's, the city hall arches at the gate.
export function TOR(){const k=new Kit(11),P='#4b1f8f',D='#2a1158',S='#4fb4ff',W='#f4f7ff',NV='#101b45',N2='#1c2b66',CON='#aab4cc',C2='#7f8bab',GL='#2f5f9e',WM='#ffc35c',LG='#56b0ff'
 const fanC=[S,S,P,P,W,'#7fd0ff'];faceWalls(k,'#14215a','SmoothPlastic',S,true)
 const PX={T:['111','010','010','010','010'],O:['111','101','101','101','111'],R:['111','101','110','101','101'],N:['1001','1101','1011','1001','1001']}
 // big letters made of blocks, standing on a wall; dir: which way they read along x
 const word=(txt,x0,y,z,u,dir,cols,d)=>{let w=0;for(const c of txt)w+=PX[c][0].length+1;w=(w-1)*u;let a=-w/2;[...txt].forEach((c,ci)=>{const g=PX[c];for(let q=0;q<g[0].length;q++){let r=0;while(r<5){if(g[r][q]!=='1'){r++;continue}let e=r;while(e<4&&g[e+1][q]==='1')e++;const h=(e-r+1)*u,yy=y+(5-e-1)*u+h/2,xx=x0+dir*(a+(q+.5)*u);k.box(xx,yy,z,u*1.02,h,d,'#e9eefb',{m:'Metal'});k.box(xx,yy,z-Math.sign(z)*(d/2+.15),u*.78,h-u*.22,.3,cols[ci%cols.length],{m:'Neon',nc:1});r=e+1}}a+=(g[0].length+1)*u})}
 // a skyscraper: dark glass, thin lit floors, and a top of its own
 const tower=(x,z,w,d,h,o={})=>{const y0=o.y0??40,c=o.c||k.pick([NV,N2,'#22306e','#2b2560','#191f4a']);k.bb(x,y0,z,w,h,d,c,{m:o.m||'SmoothPlastic',nc:o.nc??1,g:'Skyline'});const n=Math.round(h/13);for(let i=1;i<n;i++){if(k.rnd()<.2)continue;const y=y0+i*h/n,f=k.rnd(.35,1),c2=k.pick([WM,WM,'#ffd88a',LG]);for(const q of[0,1]){const L=(q?d:w)*f*.9,sh=((q?d:w)*.9-L)*k.rnd(-.5,.5);if(q)k.box(x,y,z+sh,w+.5,1.5,L,c2,{m:'Neon',nc:1,g:'Skyline'});else k.box(x+sh,y,z,L,1.5,d+.5,c2,{m:'Neon',nc:1,g:'Skyline'})}}
  const t=y0+h;if(o.top==='mast'){k.bb(x,t,z,w*.5,8,d*.5,c,{nc:1,g:'Skyline'});k.bb(x-w*.12,t+8,z,1.2,46,1.2,W,{nc:1,g:'Skyline'});k.bb(x+w*.12,t+8,z,1.2,36,1.2,W,{nc:1,g:'Skyline'});k.ball(x-w*.12,t+55,z,1.6,'#ff4d5e',{m:'Neon',nc:1,g:'Skyline'})}
  else if(o.top==='step'){k.bb(x,t,z,w*.72,16,d*.72,c,{nc:1,g:'Skyline'});k.bb(x,t+16,z,w*.44,13,d*.44,c,{nc:1,g:'Skyline'})}
  else if(o.top==='slope')k.wedge(x,t+w*.3,z,d,w*.6,w,c,{nc:1,g:'Skyline',r:[0,90,0]})
  else k.bb(x,t,z,w+1,1.6,d+1,o.band||S,{m:'Neon',nc:1,g:'Skyline'})}
 for(const s of sgn){
  k.tier({segs:side(s,-118,118,96),rows:9,y0:20.5,seat:(r,si,c)=>(r===4?W:S),step:CON,stepM:'Concrete',secs:()=>7,fanC,skirt:3,fans:.62})
  // glass suites with warm light behind, like a row of downtown lobbies
  k.bb(0,34,s*125,238,17,3,NV,{m:'Metal'});for(let i=-9;i<=9;i++){const x=i*12.4;k.box(x,41.4,s*123.3,10.6,9.6,.5,i%3?WM:LG,{m:'Neon',nc:1});k.box(x,41.4,s*122.95,.5,9.6,.5,NV,{m:'Metal',nc:1});k.box(x,44,s*122.95,10.6,.5,.5,NV,{m:'Metal',nc:1});k.bb(x+6.2,34,s*122.9,1.5,17,1.6,CON,{m:'Concrete'})}
  k.bb(0,50.2,s*124,240,1.6,7,CON,{m:'Concrete'});k.bb(0,50.5,s*120.3,240,1,.5,S,{m:'Neon',nc:1})
  const up={rows:13,y0:50,rise:2,seat:(r,si,c)=>(c+r)%7===0?W:P,step:C2,stepM:'Concrete',fanC,skirt:2,fans:.5}
  if(s>0){k.tier({segs:side(s,-116,116,126),secs:()=>7,...up});k.bb(0,58,s*167,250,26,4,NV,{m:'Metal'})}
  else{ // entrance side: the gate opens into a gallery at ground level, where referees and media also arrive
   for(const q of sgn){k.tier({segs:side(s,Math.min(q*34,q*116),Math.max(q*34,q*116),126),secs:()=>2,...up});k.bb(q*71,58,s*167,108,26,4,NV,{m:'Metal'});k.bb(q*33,58.6,s*141,1.4,20,30,NV,{m:'Metal'});for(const z of[128,146])k.cyl(q*29,58.6,s*z,1.5,18,W,{m:'Concrete'})}
   k.g='Ground';k.bb(0,50,s*147.5,68,8.6,45,CON,{m:'Concrete'});k.g='Shell';k.bb(0,58.6,s*126.2,66,3.2,.5,S,{m:'Glass',t:.85});k.bb(0,61.8,s*126.2,66,.5,.9,W,{m:'Metal'});k.bb(0,76.6,s*140,70,2,32,NV,{m:'Metal'});k.bb(0,78.6,s*140,72,1,34,S,{m:'Neon'});k.sign(0,82.4,s*131,26,6,0,'city',{th:1});k.bb(0,79.6,s*157,46,6,1,NV,{m:'Metal'});k.sign(0,82.6,s*157.8,44,4.6,180,'word',{th:.5})
   for(const q of sgn)k.bb(q*18,58.6,s*131,16,3,3,'#4a2f20',{m:'Wood'})}
  for(const q of[-93,-43,43,93])k.put('Truss',[q,42,s*122.4],[2,18,2],[1,0,0,0,1,0,0,0,1],CON,{m:'Metal'})
  for(const x of[-97,97]){k.bb(x,85,s*164.4,1.6,27,1.6,CON,{m:'Metal'});k.sign(x,99,s*163,19,25,s>0?180:0,'banner')}if(s<0)for(const x of[-76,76])k.sign(x,71,-169.5,17,23,180,'outbanner')
  // the letters from the city hall square, on the back wall of both sides
  if(s>0)word('TORONTO',0,86,s*167,4.6,-s,[S,W,'#9a6bff',S,W,'#9a6bff',S],3)
  k.bb(0,84,s*167,250,1.6,8,CON,{m:'Concrete'});k.bb(0,84.3,s*162.9,250,1,.4,S,{m:'Neon',nc:1})
  // white roof, pulled open: three ribbed shells each side, the glowing edge nearest the sky
  k.g='Roof';const RP=(t,x)=>[x,92+58*Math.sin(t*1.42),s*(176-92*(1-Math.cos(t*1.42)))];
  for(let b=-3;b<=3;b++){const x=b*38;for(let i=0;i<7;i++){const a=RP(i/7,x),e=RP((i+1)/7,x),up=[0,Math.abs(e[2]-a[2]),s*(e[1]-a[1])];k.beam(a,e,3,4,W,{m:'Metal',nc:1,up});if(b<3&&i<6){const A=RP(i/7,x+1.4),B=RP((i+1)/7,x+1.4);const q=[...A],r=[...B];k.beam([x+19,A[1]+1.6,A[2]],[x+19,B[1]+1.6,B[2]],35,.8,i%2?'#dfe6f6':'#cfd9ee',{m:'SmoothPlastic',nc:1,up})}}}
  const ed=RP(6/7,0);k.box(0,ed[1]+1.4,ed[2],232,2.6,2.6,S,{m:'Neon',nc:1});const e2=RP(1,0);k.box(0,e2[1],e2[2],232,2.2,2.2,W,{m:'Metal',nc:1});k.g='Shell'
 }
 for(const s of sgn){for(const z of sgn)k.tier({segs:end(s,Math.min(z*36,z*94),Math.max(z*36,z*94),122),rows:12,y0:20.5,seat:(r)=>r%4===3?W:S,step:CON,stepM:'Concrete',secs:()=>2,fanC,skirt:3})
  k.tier({segs:end(s,-94,94,158),rows:9,y0:39,rise:2,seat:(r,si,c)=>c%2?P:S,step:C2,stepM:'Concrete',secs:()=>6,fanC,skirt:20,fans:.5})
  for(const z of sgn){k.bb(s*193,50,z*83,10,84,12,CON,{m:'Concrete'});k.box(s*187.6,92,z*83,.6,80,3,S,{m:'Neon',nc:1})}
  k.bb(s*196,131,0,9,4,178,CON,{m:'Concrete'});k.box(s*191.2,133,0,.6,1.4,178,S,{m:'Neon',nc:1})}
 k.g='Ground';for(const x of sgn)for(const z of sgn){k.bb(x*140.8,28,z*115,38.4,6,42,CON,{m:'Concrete'});k.bb(x*119.9,28,z*116,3.8,6,40,CON,{m:'Concrete'});k.bb(x*178,20,z*140,62,36.6,94,C2,{m:'Concrete'})}for(const s of sgn){k.bb(0,54,s*173,304,2.7,16,C2,{m:'Concrete'});k.bb(s*196,40,0,24,16.6,192,C2,{m:'Concrete'});k.bb(s*150.5,16,0,17,4.4,74,C2,{m:'Concrete'});k.bb(s*157.7,18,0,1.6,20.8,190,C2,{m:'Concrete'});for(const z of sgn)k.bb(s*132,28,z*147,34,28.6,42,C2,{m:'Concrete'})}k.g='Shell'
 // four downtown towers on the corners, each one different
 const corner=(x,z,c,h,kind)=>{k.g='Corner';const w=36;k.bb(x,18,z,w,h,w,c,{m:'Metal'});for(const q of sgn){for(let i=-2;i<=2;i++){k.bb(x+i*7.6,20,z+q*(w/2+.4),.9,h-4,1,kind===1?W:CON,{m:'Metal',nc:1});k.bb(x+q*(w/2+.4),20,z+i*7.6,1,h-4,.9,kind===1?W:CON,{m:'Metal',nc:1})}for(let y=66;y<h+10;y+=8.4)for(let i=-2;i<2;i++){if(k.rnd()<.28)continue;const cc=k.pick([WM,WM,'#ffd88a',LG]);k.box(x+i*7.6+3.8,y,z+q*(w/2+.15),6,5,.4,cc,{m:'Neon',nc:1});if(k.rnd()<.75)k.box(x+q*(w/2+.15),y,z+i*7.6+3.8,.4,5,6,cc,{m:'Neon',nc:1})}}
  const t=18+h;if(kind===0){k.bb(x,t,z,26,14,26,c,{m:'Metal'});k.bb(x-4,t+14,z,1.6,52,1.6,W,{nc:1});k.bb(x+4,t+14,z,1.6,42,1.6,W,{nc:1});k.ball(x-4,t+67,z,2,'#ff4d5e',{m:'Neon',nc:1});k.box(x,t+14.4,z,27,.9,27,S,{m:'Neon',nc:1})}
  else if(kind===1){for(let i=0;i<4;i++)k.bb(x,t+i*9,z,w-6-i*7,9,w-6-i*7,c,{m:'Metal'});k.box(x,t+36.6,z,10,1,10,S,{m:'Neon',nc:1})}
  else if(kind===2){k.wedge(x,t+13,z,w,26,w,c,{m:'Metal',r:[0,x>0?-90:90,0]});}
  else{k.bb(x,t,z,w+2,3,w+2,CON,{m:'Metal'});k.box(x,t+3.6,z,w+2.6,1.2,w+2.6,S,{m:'Neon',nc:1})}k.g='Shell'}
 corner(168,-134,NV,150,0);corner(168,134,'#1b2760',124,1);corner(-168,-134,'#2b2468',116,2);corner(-168,134,NV,138,3)
 // THE SPIRE: the CN Tower as a wizard's staff, standing behind the board everyone looks at from the seats
 k.g='Spire';{const X=252,Zc=0,Y=(y)=>y;const Rg=(y,r,n=12,a=0)=>k.ring([X,y,Zc],r,n,a)
  // shaft with its three fins
  k.loft([Rg(40,27),Rg(90,19),Rg(140,13.6),Rg(188,10.4)],['#c3cde4','#b6c2de','#c3cde4'],{m:'Concrete',nc:1,th:1})
  for(let i=0;i<3;i++){const a=i/3*6.283+3.1416,c=Math.cos(a),n=Math.sin(a);const q=(r,y)=>[X+c*r,y,Zc+n*r];k.beam(q(38,40),q(23,110),6,16,'#c9d4ec',{m:'Concrete',nc:1});k.beam(q(23,110),q(13,186),5,10,'#dbe4f6',{m:'Concrete',nc:1});k.beam(q(46.4,40),q(28.4,110),1.4,1,S,{m:'Neon',nc:1});k.beam(q(28.4,110),q(18.4,184),1.4,1,S,{m:'Neon',nc:1})}
  // the pod: white ring, purple lights, windows, upper deck
  k.loft([Rg(182,10,20),Rg(189,29,20),Rg(196,34,20)],['#cfd8ec','#e6ecfa'],{m:'SmoothPlastic',nc:1,th:1});k.loft([Rg(196,33.4,20),Rg(200,33.4,20)],'#a64bff',{m:'Neon',nc:1,th:1});k.loft([Rg(200,34,20),Rg(203,34,20)],W,{nc:1,th:1});k.loft([Rg(203,32,20),Rg(209,30,20)],WM,{m:'Neon',nc:1,th:1});k.loft([Rg(209,31.6,20),Rg(212,31,20)],S,{m:'Neon',nc:1,th:1});k.loft([Rg(212,30,20),Rg(218,22,20),Rg(223,12,20)],[W,'#dfe7f8'],{nc:1,th:1})
  k.loft([Rg(222,9.6),Rg(262,6.6)],W,{m:'Concrete',nc:1,th:1});k.loft([Rg(262,7,12),Rg(266,12.6,12),Rg(272,12.6,12),Rg(276,6,12)],[W,S,W],{m:'Neon',nc:1,th:1});k.loft([Rg(276,4.6,8),Rg(318,2.2,8)],W,{nc:1,th:.8})
  for(const y of[288,300,312])k.cyl(X,y,Zc,3.8,2,'#a64bff',{m:'Neon',nc:1})
  // the staff's star and orb
  const c=[X,338,Zc];k.ball(c[0]-3,c[1],c[2],10,S,{m:'Neon',nc:1});k.ball(c[0]-11,c[1]+4,c[2]-3.5,3,W,{m:'Neon',nc:1});
  const pt=(a,r,dx)=>[X+dx,c[1]+Math.sin(a)*r,c[2]+Math.cos(a)*r];for(let i=0;i<8;i++){const a=i*Math.PI/4+Math.PI/2,r=i===0?60:i%4===0?34:i%2===0?42:25,w=.34;k.tri(pt(a,r,2),pt(a+w,11,2),pt(a-w,11,2),W,{m:'Neon',th:3,nc:1});k.tri(pt(a,r+7,5),pt(a+w*1.5,11,5),pt(a-w*1.5,11,5),D,{th:2,nc:1})}
  // magic winding up the staff
  for(const[ph,cl]of[[0,S],[3.1416,'#a64bff']]){let pr=null;for(let i=0;i<=64;i++){const t=i/64,a=ph+t*6.283*3.2,r=(1-t)*34+16-(t>.55&&t<.8?0:0),y=128+t*190;const rr=y>178&&y<226?42:r*.9;const q=[X+Math.cos(a)*rr,y,Zc+Math.sin(a)*rr];if(pr)k.beam(pr,q,1.6+2*Math.sin(t*3.14),1.6,cl,{m:'Neon',nc:1,t:.15});pr=q}}
  for(let i=0;i<46;i++){const a=k.rnd(6.283),r=k.rnd(34,92),y=k.rnd(190,372);k.ball(X+Math.cos(a)*r*.4-6,y,Math.sin(a)*r,k.rnd(.7,1.8),k.pick([W,S,'#d9b3ff']),{m:'Neon',nc:1})}
  k.light(X-70,215,0,'#dfeaff',1.3,220);k.light(X-50,330,0,S,2,180)}
 // the other end: Old City Hall's clock tower, with a roof that leans like a wizard's hat
 k.g='ClockTower';{const X=-236,BR='#b98d74',B2='#8f6654',CU='#4f8f86';k.bb(X,40,0,46,122,46,BR,{m:'Brick',nc:1});for(const y of[100,136,160])k.bb(X,y,0,50,3,50,'#d9c3ae',{m:'Concrete',nc:1});for(const q of[-12,0,12]){k.box(X+23.3,116,q,.6,26,6,WM,{m:'Neon',nc:1});k.arch([X+23.6,102,q],[0,0,1],8,30,1.2,1.2,B2,{m:'Brick',nc:1,round:true,n:4})}
  k.bb(X,163,0,42,36,42,BR,{m:'Brick',nc:1});for(const sx of sgn)for(const z of sgn){k.cyl(X+sx*22,150,z*22,5.4,52,B2,{m:'Brick',nc:1});k.cone(X+sx*22,202,z*22,6.6,20,8,CU,{m:'Metal',nc:1})}
  k.put('Cylinder',[X+21.6,181,0],[1.4,31,31],[1,0,0,0,1,0,0,0,1],CU,{m:'Metal',nc:1});k.put('Cylinder',[X+22.4,181,0],[1.2,27,27],[1,0,0,0,1,0,0,0,1],'#fff1c9',{m:'Neon',nc:1});for(let i=0;i<12;i++){const a=i/12*6.283;k.box(X+23.3,181+Math.cos(a)*11,Math.sin(a)*11,.5,2.6,1,NV,{nc:1,r:[a*57.2958,0,0]})}k.beam([X+23.6,181,0],[X+23.6,189,-5],.5,1.3,NV,{nc:1});k.beam([X+23.6,181,0],[X+23.6,183,11],.5,1,NV,{nc:1})
  const R=(y,r,lz)=>k.ring([X,y,lz],r,10);k.loft([R(199,31,0),R(202,30,0)],P,{m:'Fabric',nc:1,th:1});k.loft([R(202,24,0),R(224,16.5,1),R(242,10,5),R(256,5.4,13),[[X,262,26]]],['#6a35d0','#7a45e6','#7a45e6','#8a58f2'],{m:'SmoothPlastic',nc:1,th:1});k.loft([R(201.5,24.8,0),R(207,23,.2)],S,{m:'Neon',nc:1,th:.8});k.ball(X,261,27,2.8,W,{m:'Neon',nc:1});k.light(X+50,190,0,WM,1.6,140)}
 // downtown, all the way round
 k.g='Skyline';const SK=[[300,-96,44,44,180,'mast'],[306,92,40,46,160,'step'],[352,-40,50,40,214,'band'],[358,48,42,42,196,'slope'],[330,170,48,48,148,'band'],[330,-176,52,46,200,'step'],[402,-118,56,52,246,'mast'],[410,110,52,52,230,'band'],[-310,-92,46,46,150,'band'],[-312,96,44,44,176,'step'],[-356,0,52,52,126,'slope'],[-388,-150,54,50,210,'mast'],[-390,160,50,50,190,'band']];for(const[x,z,w,d,h,t]of SK)tower(x,z,w,d,h,{top:t})
 for(const s of sgn)for(let i=-5;i<=5;i++){if(s<0&&Math.abs(i)<2)continue;tower(i*58+k.rnd(-9,9),s*(s<0?330:262+k.rnd(0,22)),k.rnd(30,46),k.rnd(30,46),k.rnd(88,186),{top:k.pick(['band','step','slope','mast','band'])});if(i%2)tower(i*58+30,s*(360+k.rnd(0,30)),k.rnd(34,50),40,k.rnd(150,236),{top:k.pick(['band','step','mast'])})}
 // a few floating candles, and stars drawn as lines in the sky above the field
 k.g='Sky';for(let i=0;i<34;i++){const x=k.rnd(-140,140),z=k.rnd(-110,110),y=k.rnd(112,146);k.cyl(x,y,z,.7,3.6,W,{nc:1});k.ell(x,y+4.8,z,.9,2.2,.9,'#ffc861',{m:'Neon',nc:1})}
 const con=[[-120,-30],[-84,-6],[-50,-22],[-18,6],[20,-4],[30,34],[-8,44],[-18,6]].map(([x,z],i)=>[x+20,172+(i%3)*7,z]);con.forEach((p,i)=>{k.ball(...p,1.7,W,{m:'Neon',nc:1});if(i)k.beam(con[i-1],p,.35,.35,LG,{m:'Neon',nc:1,t:.25})})
 k.g='Shell';plaza(k,CON,'Concrete',S)
 // the gate: three white arches and a streetcar waiting beside them
 for(const[i,z]of[-180,-192,-204].entries())k.arch([0,58.6,z],[1,0,0],44+i*3,40+i*3,3,3,W,{m:'Concrete',round:true,n:8,spring:.18})
 {const x=40,z=-232,RD='#c8202c';k.g='Streetcar';k.bb(x,61,z,9,11,46,RD,{m:'SmoothPlastic'});k.bb(x,65.2,z,9.3,4.6,42,'#1a2238',{m:'Glass'});k.box(x,67.4,z,9.5,.5,42,W,{nc:1});for(let i=-4;i<=4;i++)k.bb(x,65.2,z+i*5.2,9.5,4.6,.8,RD,{nc:1});k.bb(x,72,z,8,1.4,44,W,{});for(const q of[-16,0,16])k.bb(x,58.6,z+q,7.6,2.6,7,'#23283a',{m:'Metal'});for(const q of sgn){k.ball(x-3,62.6,z+q*23,.7,WM,{m:'Neon',nc:1});k.ball(x+3,62.6,z+q*23,.7,WM,{m:'Neon',nc:1});k.box(x,70.4,z+q*23.1,6,1.5,.3,WM,{m:'Neon',nc:1})}k.beam([x,73.4,z+6],[x,82,z-4],.4,.4,NV,{nc:1});for(const q of[-2,2])k.bb(x+q,58.6,z,.5,.2,128,'#7a8296',{m:'Metal',nc:1});k.g='Shell'}
 return{k,name:'Toronto Wizards',code:'TOR',title:'THE SPIRE',env:{top:'#0a0d33',mid:'#2b2a78',hor:'#8a5cc4',stars:1,sun:'#c9d4ff',sunI:1.25,sunP:[-120,240,-110],hemiS:'#93a4ff',hemiG:'#38406a',hemiI:1.25,ground:'#232a45',gm:'Concrete',fog:'#2c2f78',flood:1.5},colors:{post:'#55aaff',a:'#55aaff',b:'#aa55ff',wall:'#3d4a8c',box:'#14215a'},cams:{seat:[[-112,58,-108],[60,96,16],74],field:[[-62,6,40],[150,110,-10],80]}}}
// ======================= PHILADELPHIA PHANTOMS : THE HAUNTED OPERA HOUSE =============================================
export function PHI(){const k=new Kit(23),O='#ff6a00',B='#17130f',IR='#2b2622',BR='#5a2c1e',W='#f3ece2',CR='#7a1f12',G='#b8863b';const fanC=[O,O,O,B,B,W]
 faceWalls(k,'#1e1815','Brick',O,true)
 for(const s of sgn){
  k.tier({segs:side(s,-119,119,96),rows:10,y0:20.5,seat:(r,si,c)=>c===3?W:O,step:IR,stepM:'Cobblestone',secs:()=>7,fanC,skirt:3,fans:.62})
  k.bb(0,20,s*152,262,92,5,BR,{m:'Brick'})
  // three stacked opera balconies, each leaning over the one below, with gothic arches behind
  for(let b=0;b<3;b++){const y=39+b*20,z0=127+b*3;k.tier({segs:side(s,-116,116,z0),rows:5,y0:y,rise:1.9,seat:(r,si,c)=>b===1?W:O,step:IR,stepM:'WoodPlanks',secs:()=>9,fanC,skirt:3.5,fans:.5})
   k.bb(0,y-1.4,s*(z0-.6),236,5.2,1,B,{m:'Metal'});k.bb(0,y+3.4,s*(z0-.9),238,.7,1.6,G,{m:'Metal'})
   for(let i=-5;i<=4;i++){const x=i*25.6+12.8;k.sign(x,y+1,s*(z0-1.3),12,3.6,s>0?180:0,'phiswag',{th:.2})}
   for(let i=-5;i<=5;i++){const x=i*23.4;k.bb(x,y-16+ (b?0:3),s*(z0+2),1.8,(b?16:13),1.8,IR,{m:'Metal'});if(b<2&&i<5)k.arch([x+11.7,y+6,s*(z0+5.5)],[1,0,0],20,13.5,1,1,IR,{m:'Metal',nc:1,n:3,spring:.35});
    k.ell(x,y+6.6,s*(z0-1),1.5,3.2,1.5,O,{m:'Neon',nc:1});k.bb(x,y+3.8,s*(z0-1),.8,1.6,.8,G,{m:'Metal',nc:1})}}
  // tall windows and roof line with pinnacles
  for(let i=-4;i<=4;i++){const x=i*26;k.box(x,98,s*149,11,22,.8,'#ff8b2a',{m:'Neon',nc:1});k.arch([x,86,s*148.6],[1,0,0],13,32,1.6,1.6,IR,{m:'Slate',nc:1,n:4});k.beam([x,86,s*148.3],[x,117,s*148.3],.8,.8,B,{nc:1});for(const q of[94,102])k.beam([x-6,q,s*148.3],[x+6,q,s*148.3],.8,.8,B,{nc:1})}
  for(const x of[-65,-13,13,65])k.sign(x,99,s*149.2,10,15,s>0?180:0,'banner');k.bb(0,112,s*152,264,5,8,IR,{m:'Slate'});for(let i=-5;i<=5;i++){const x=i*26;k.bb(x,112,s*152,6,20,8,BR,{m:'Brick'});k.cone(x,132,s*152,5,24,4,B,{m:'Slate',a0:45})}
 }
 for(const s of sgn){for(const z of sgn)k.tier({segs:end(s,Math.min(z*36,z*94),Math.max(z*36,z*94),122),rows:12,y0:20.5,seat:(r)=>r%3?O:W,step:IR,stepM:'Cobblestone',secs:()=>2,fanC,skirt:3})
  k.tier({segs:end(s,-94,94,158),rows:9,y0:39,rise:2,seat:(r,si,c)=>c%2?B:O,step:IR,stepM:'Cobblestone',secs:()=>6,fanC,skirt:20,fans:.55})
  for(const z of sgn){k.bb(s*188,18,z*112,38,120,34,BR,{m:'Brick'});k.bb(s*188,138,z*112,42,4,38,IR,{m:'Slate'});k.arch([s*168.4,60,z*112],[0,0,1],18,56,3,2.4,IR,{m:'Slate',nc:1});k.box(s*169,84,z*112,.6,44,15,'#ff7a1a',{m:'Neon',nc:1});for(const q of[-4.5,0,4.5])k.beam([s*168.4,62,z*112+q],[s*168.4,108,z*112+q],.9,.9,B,{nc:1});for(const q of[74,88,100])k.beam([s*168.4,q,z*112-8],[s*168.4,q,z*112+8],.9,.9,B,{nc:1})
   k.cone(s*188,142,z*112,25,70,4,B,{m:'Slate',a0:45,th:1});for(const a of sgn)for(const c of sgn)k.cone(s*188+a*18,142,z*112+c*16,4,26,4,IR,{m:'Slate',a0:45})}}
 // the Phantom: a colossal hooded figure holding the scoreboard
 k.g='Phantom';for(const s of[-1]){const x=s*204,fx=-s;const H=(y,rz,rx,dx=0)=>[...Array(12)].map((_,i)=>{const a=(i/12)*2*Math.PI;return[x+dx*fx+Math.cos(a)*rx,y,Math.sin(a)*rz]})
  const shell=(rings,col)=>{for(let q=0;q<rings.length-1;q++)for(let i=0;i<12;i++){const j=(i+1)%12,A=rings[q],C=rings[q+1];const open=fx>0?(i===11||i===0):(i===5||i===6);if(q>=2&&q<=4&&open)continue;k.quad(A[i],A[j],C[j],C[i],(i+q)%2?'#2b2631':'#1f1b25',{m:'Fabric',th:1,nc:1})}}
  shell([H(126,92,20,2),H(150,66,23,4),H(168,31,22,10),H(190,30,26,14),H(212,25,25,12),H(228,13,17,4),H(238,3,5,-6)],B)
  k.ell(x+8*fx,192,0,30,46,42,'#050302',{nc:1});
  {const BN='#f1e8da',q=(d,y,z,sx,sy,sz,c,o={})=>k.ell(x+d*fx,y,z,sx,sy,sz,c,{nc:1,...o});q(20,200,0,26,30,31,BN);q(25,188,0,18,16,20,BN);for(const z of sgn){q(26,191,z*9.5,11,7,8,BN);q(31,199,z*6.8,8,9.5,9.5,'#080403');q(33.5,198.4,z*6.4,4,4.6,4.6,O,{m:'Neon'});k.beam([x+33*fx,203,z*2],[x+27*fx,209,z*14],3,2.6,BN,{nc:1})}
   for(const z of sgn)k.ellb([x+33.6*fx,193,z*.6],[x+33*fx,188.6,z*2.2],2,2.4,'#080403',{nc:1});k.box(x+27*fx,182,0,13,3.4,13,'#080403',{nc:1});q(24,176.5,0,18,9,17,BN);for(let t=-3;t<=3;t++){k.box(x+33.2*fx,183.6-Math.abs(t)*.15,t*2,1.6,3.4,1.5,BN,{nc:1});k.box(x+32.4*fx,179.6,t*2,1.6,2.8,1.5,BN,{nc:1})}}
  // flames over the hood
  for(let i=0;i<15;i++){const a=(i-7)/7*1.45,y=196+Math.cos(a)*40,z=Math.sin(a)*40,h=16+k.rnd(18);k.ellb([x-4*fx,y-8,z],[x-10*fx,y+h,z*1.12],7,7,i%2?'#e04c00':'#ff7a10',{m:'Neon',nc:1,t:.12})}
  // skeletal hands gripping the board
  for(const z of sgn)for(let f=0;f<4;f++){const zz=z*(58+f*5.6);k.ellb([x+6*fx,141,zz],[x+17*fx,137,zz],3.6,3.6,W,{nc:1});k.ellb([x+16*fx,138,zz],[x+18.6*fx,126,zz],3.2,3.2,W,{nc:1});k.ellb([x+18.4*fx,127,zz],[x+17*fx,118-f%2*2,zz],2.6,2.6,W,{nc:1})}
  for(const z of sgn)k.loft([k.ring([x,118,z*84],9,8),k.ring([x+2*fx,140,z*72],12,8),k.ring([x,156,z*48],16,8)],'#1c1713',{m:'Fabric',nc:1,th:.8});k.light(x+95*fx,165,-50,'#ffb27a',2.6,170);k.light(x+95*fx,165,50,'#ffb27a',2.6,170)}
 // opposite end: the cracked bell in its tower arch
 k.g='Shell';{const x=196;k.arch([x,128,0],[0,0,1],70,78,8,10,BR,{m:'Brick',n:6});k.bb(x,128,0,12,4,92,IR,{m:'Slate'});k.beam([x,192,-26],[x,192,26],4,4,'#4a3020',{m:'Wood'});const R=(y,r)=>k.ring([x,y,0],r,12);k.loft([R(146,19),R(152,15.5),R(170,11),R(180,8),R(186,2)],'#a8702c',{m:'Metal',th:.8});let p=[x-17,147,4];for(const q of[[-15.5,154,1.5],[-13.5,160,5],[-12,168,2]]){const n=[x+q[0],q[1],q[2]];k.beam(p,n,1,1,O,{m:'Neon',nc:1});p=n}k.ball(x,146,0,4,IR,{m:'Metal'});for(const z of sgn)k.cone(x,142,z*42,7,46,4,B,{m:'Slate',a0:45});k.light(x-26,160,0,O,1,90)}
 // chandeliers and ghosts over the field
 k.g='Sky';for(const[x,y,r]of[[-58,138,24],[58,138,24],[0,152,32]]){k.hoop([x,y,0],r,18,1.6,2.6,G,{m:'Metal',nc:1});k.hoop([x,y+12,0],r*.55,14,1.3,2,G,{m:'Metal',nc:1});for(let i=0;i<18;i++){const a=i/18*6.283;k.cyl(x+Math.cos(a)*r,y+1.5,Math.sin(a)*r,.8,4,W,{nc:1});k.ell(x+Math.cos(a)*r,y+7.5,Math.sin(a)*r,1.7,4.4,1.7,O,{m:'Neon',nc:1});if(i%3===0){k.rod([x+Math.cos(a)*r,y,Math.sin(a)*r],[x+Math.cos(a)*r*.55,y+12,Math.sin(a)*r*.55],.3,IR,{nc:1})}}k.rod([x,y+12,0],[x,230,0],.5,IR,{nc:1});for(let i=0;i<4;i++){const a=i*1.57;k.rod([x+Math.cos(a)*r*.55,y+12,Math.sin(a)*r*.55],[x,y+40,0],.3,IR,{nc:1})}k.light(x,y-8,0,'#ffa04d',1.3,150)}
 for(let i=0;i<9;i++){const x=k.rnd(-110,110),z=k.pick(sgn)*k.rnd(45,88),y=k.rnd(117,140);k.ell(x,y,z,7,9,6,'#ffe3c4',{t:.35,nc:1,m:'Neon'});for(let j=0;j<3;j++)k.ell(x-2-j*2.2,y-4-j*3,z,5-j,6,4-j,'#ffcf9e',{t:.5+j*.1,nc:1,m:'Neon'});for(const q of sgn)k.ell(x+q*1.5,y+1,z-Math.sign(z)*2.9,1.4,2.2,.8,'#1a0d05',{nc:1})}
 k.g='Shell';for(const x of[-78,78])k.sign(x,86,-155,15,21,180,'outbanner');walks(k,IR,BR,'Cobblestone');gate(k,{back:156,top:75.4,c:IR,m:'Cobblestone',wall:BR,wm:'Brick',rail:G,glass:O});plaza(k,IR,'Cobblestone',O);k.arch([0,58.6,-176],[1,0,0],34,50,5,6,IR,{m:'Slate'});for(const s of sgn){k.bb(s*26,58,-178,11,46,11,BR,{m:'Brick'});k.cone(s*26,104,-178,8,30,4,B,{m:'Slate',a0:45})}
 return{k,name:'Philadelphia Phantoms',code:'PHI',title:'THE HAUNTED OPERA HOUSE',env:{top:'#07060c',mid:'#2a1420',hor:'#a2431a',stars:.35,sun:'#ffc9a0',sunI:1.0,sunP:[110,230,-60],hemiS:'#b98a78',hemiG:'#4a2c1c',hemiI:1.1,ground:'#1d1814',gm:'Cobblestone',fog:'#3a1b14',flood:1.5},colors:{post:'#1e1e1e',a:'#1e1e1e',b:'#ff8c00',wall:'#3a2a24',box:'#1e1815'},cams:{seat:[[112,66,118],[-60,76,-20],68],field:[[70,6,-30],[-150,92,8],72]}}}
// ======================= EDMONTON ELDERS : THE HALL OF KINGS ========================================================
export function EDM(){const k=new Kit(37),B='#1f4fb8',N='#14306f',G='#f0b429',ST='#8d99ad',DS='#5b6780',W='#f5f8ff',SN='#eef5ff',T='#6b4527',GM='#38b6ff';const fanC=[B,B,N,G,G,W]
 faceWalls(k,'#1c3f8e','Marble',G)
 const colossus=(x,z,y0,ry,sc=1)=>{const c=Math.cos(ry),s=Math.sin(ry),P=(a,b,d)=>[x+(a*c+d*s)*sc,y0+b*sc,z+(-a*s+d*c)*sc];const deg=ry*57.2958;const bx=(a,b,d,sx,sy,sz,col,o={})=>{const p=P(a,b,d);return k.box(...p,sx*sc,sy*sc,sz*sc,col,{m:'Marble',...o,r:[o.rx||0,deg,o.rz||0]})};const el=(a,b,d,sx,sy,sz,col,o={})=>{const p=P(a,b,d);return k.ell(...p,sx*sc,sy*sc,sz*sc,col,{m:'Marble',...o,r:[o.rx||0,deg,0]})}
  bx(0,3,0,24,6,20,DS,{m:'Slate'});bx(0,6.6,0,22,1.4,18,G,{m:'Metal'});
  const rg=(b,rx,rz,d=0)=>[...Array(8)].map((_,i)=>{const a=(i+.5)/8*6.283;return P(Math.cos(a)*rx,b,Math.sin(a)*rz+d)})
  k.loft([rg(7,10,8),rg(28,8,6.6),rg(44,10.5,6.4),rg(50,7,5),rg(53,3.4,3.4)],ST,{m:'Marble',th:.8})
  bx(0,24,7.4,4.6,34,.8,B,{m:'Fabric',rx:-3});bx(0,30,6.6,19,2.2,2,G,{m:'Metal'})
  el(0,58,1,10.5,13,10.5,ST);// head
  for(const[a,w,h,b]of[[0,6.4,22,44],[-3.4,4.4,16,46.5],[3.4,4.4,16,46.5]]){const q=P(a,b,6.6);k.ell(...q,w*sc,h*sc,4.4*sc,W,{m:'Marble',r:[-4,deg,0]})}
  for(const a of sgn){el(a*2.3,59.6,5.8,1.8,1.3,1.2,GM,{m:'Neon',nc:1});bx(a*2.4,61.4,6,3.6,1.1,1.4,W,{rz:a*-14});el(a*10.5,45,0,7.5,9,8.5,ST);k.rod(P(a*11.5,42,1),P(a*9,28,5),2.7*sc,ST,{m:'Marble'});k.rod(P(a*9,28,5),P(a*2,30,9),2.4*sc,ST,{m:'Marble'})}
  k.rod(P(0,7,10),P(0,40,10),.9*sc,G,{m:'Metal'});bx(0,33,10,9,1.6,1.6,G,{m:'Metal'})
  k.cyl(...P(0,63,1),5.8*sc,3.2*sc,G,{m:'Metal'});for(let i=0;i<8;i++){const a=i/8*6.283,q=P(Math.cos(a)*5.4,66,1+Math.sin(a)*5.4);k.cone(q[0],q[1],q[2],1.7*sc,5*sc,4,G,{m:'Metal'})}}
 for(const s of sgn){ // one long feasting bank each side, broken by the colossi
  k.tier({segs:side(s,-119,119,96),rows:13,y0:20.5,seat:(r,si,c)=>r%5===4?G:B,step:ST,stepM:'Marble',secs:()=>7,fanC,skirt:3,fans:.62})
  k.bb(0,34,s*140,250,10,8,DS,{m:'Brick'});k.bb(0,44,s*137,250,1.2,3,G,{m:'Metal'})
  for(let b=0;b<4;b++){const x0=-119+b*61.5;k.tier({segs:side(s,x0+14,x0+53-.5,143),rows:9,y0:44,rise:2.2,seat:(r,si,c)=>b%2?G:B,step:ST,stepM:'Marble',secs:()=>2,fanC,fans:.55})}
  for(let i=0;i<5;i++){const x=-119+i*59.5;obj(k,()=>colossus(x,s*150,42,s>0?Math.PI:0,1.12))}
  // back wall of the hall, stained glass, snow on the ledges
  k.bb(0,42,s*172,268,82,5,DS,{m:'Brick'});for(let i=0;i<4;i++){const x=-89+i*59.5;k.sign(x,94,s*169,26,40,s>0?180:0,'glassEDM',{th:.5});k.arch([x,72,s*168.6],[1,0,0],29,46,2,2,G,{m:'Metal',nc:1,round:true,n:5})}
  k.bb(0,124,s*172,272,4,10,ST,{m:'Marble'});k.bb(0,128,s*172,272,1.6,11,SN,{m:'Snow'})}
 for(const s of sgn){for(const z of sgn)k.tier({segs:end(s,Math.min(z*36,z*94),Math.max(z*36,z*94),122),rows:12,y0:20.5,seat:(r)=>r%5===4?G:B,step:ST,stepM:'Marble',secs:()=>2,fanC,skirt:3})
  k.tier({segs:end(s,-94,94,158),rows:9,y0:39,rise:2,seat:(r,si,c)=>c%2?N:B,step:ST,stepM:'Marble',secs:()=>6,fanC,skirt:20,fans:.55})
  for(const z of sgn){k.bb(s*190,18,z*112,40,124,32,DS,{m:'Brick'});k.bb(s*190,142,z*112,45,4,37,ST,{m:'Marble'});k.bb(s*190,146,z*112,44,2,36,SN,{m:'Snow'});for(const a of[-1,0,1])for(const c of sgn){k.bb(s*190+a*17,146,z*112+c*14,8,9,7,DS,{m:'Brick'});k.bb(s*190+a*17,155,z*112+c*14,8.4,1,7.4,SN,{m:'Snow'})}k.sign(s*169.4,98,z*112,22,60,s>0?-90:90,'banner');k.cyl(s*166,60,z*96,3,3,G,{m:'Metal'});k.ell(s*166,67,z*96,5,10,5,'#ffb52e',{m:'Neon',nc:1});k.light(s*156,70,z*96,'#ffb04a',.7,70)}
  k.bb(s*197,131,0,8,8,160,ST,{m:'Marble'});k.bb(s*196,139,0,12,1.6,164,G,{m:'Metal'})
  // crown gable: sunburst of gold swords
  for(let i=-6;i<=6;i++){const a=i/6*1.25;k.beam([s*197,141,Math.sin(a)*16],[s*197,141+Math.cos(a)*(34+ (i%2?0:12)),Math.sin(a)*(56+(i%2?0:10))],1.4,3.2,i%2?ST:G,{m:'Metal'})}k.cyl(s*197,139,0,.1,.1,G);k.put('Cylinder',[s*195,146,0],[6,34,34],[1,0,0,0,1,0,0,0,1],N,{m:'Marble'});k.sign(s*191.6,148,0,26,26,s>0?-90:90,'logo',{th:.2,c:N,t:1})}
 // great hall trusses, open between, with snow on the beams and the crown of crowns in the middle
 k.g='Sky';for(let i=-3;i<=3;i++){const x=i*40;if(i){for(const s of sgn){k.beam([x,128,s*170],[x,196,0],5,6,T,{m:'Wood',nc:1});k.beam([x,131.4,s*170],[x,199.4,0],5.4,1.2,SN,{m:'Snow',nc:1});k.beam([x,128,s*150],[x,166,s*62],3,3.6,T,{m:'Wood',nc:1});k.ball(x,128,s*166,5,G,{m:'Metal',nc:1})}k.beam([x,162,-80],[x,162,80],4,5,T,{m:'Wood',nc:1});k.beam([x,159,-80],[x,159,80],4.4,1,G,{m:'Metal',nc:1})}}
 k.beam([-126,198,0],[126,198,0],7,7,T,{m:'Wood',nc:1});k.beam([-126,202,0],[126,202,0],8,1.4,SN,{m:'Snow',nc:1})
 const cr=30;k.hoop([0,122,0],cr,24,2.4,9,G,{m:'Metal',nc:1});k.hoop([0,117,0],cr+1,24,3,2,G,{m:'Metal',nc:1});k.hoop([0,127,0],cr+1,24,3,2,G,{m:'Metal',nc:1});for(let i=0;i<12;i++){const a=i/12*6.283,x=Math.cos(a)*cr,z=Math.sin(a)*cr;k.cone(x,128,z,5,i%2?13:22,4,G,{m:'Metal',nc:1});k.ball(x,128+(i%2?14:23),z,2.1,i%2?W:GM,{m:'Neon',nc:1});k.ell(x*1.05,122,z*1.05,5,5,5,i%2?'#ff4d5e':GM,{m:'Neon',nc:1});if(i%3===0)k.rod([x,128,z],[0,196,0],.45,G,{m:'Metal',nc:1})}k.light(0,112,0,'#ffd27a',1.5,200)
 for(let i=0;i<260;i++)k.ball(k.rnd(-150,150),k.rnd(108,190),k.rnd(-150,150),.35,W,{nc:1,g:'Snowfall'})
 k.g='Shell';for(let i=0;i<9;i++){const a=i*.7,x=Math.cos(a)*560,z=Math.sin(a)*560;k.cone(x,40,z,150+i*8,150+k.rnd(120),6,i%2?'#dfe9f7':'#c3d2e8',{m:'Snow',nc:1,g:'Backdrop'})}
 for(const x of[-76,76])k.sign(x,90,-175,24,34,180,'outbanner');walks(k,ST,DS,'Marble',{cx:[133,149]});gate(k,{back:176,top:70,c:ST,m:'Marble',wall:DS,wm:'Brick',rail:G,glass:GM});plaza(k,ST,'Marble',G);k.arch([0,58.6,-182],[1,0,0],36,48,6,6,ST,{m:'Marble',round:true});
 return{k,name:'Edmonton Elders',code:'EDM',title:'THE HALL OF KINGS',env:{top:'#2c5d9e',mid:'#8db7df',hor:'#f0e2cf',stars:0,sun:'#fff0d2',sunI:2.3,sunP:[-150,230,120],hemiS:'#cfe3ff',hemiG:'#6d7690',hemiI:1.15,ground:'#e8f0fa',gm:'Snow',fog:'#b9cfe8',flood:.35},colors:{post:'#e5ac00',a:'#e5ac00',b:'#38599c',wall:'#7f8ca4',box:'#1c3f8e'},cams:{seat:[[-108,58,-122],[46,80,44],70],field:[[-64,6,40],[130,76,-62],78]}}}
// ======================= KYOTO KITSUNE : THE NINE TAILS SHRINE ======================================================
export function KYO(){const k=new Kit(41),R='#d3222a',PK='#f59ac0',LP='#ffd0e2',CM='#f8ead2',WD='#8a5a35',DW='#4a2d1c',TL='#55616f',GD='#e7b54a',GR='#6ba04c';const fanC=[PK,PK,CM,CM,R,'#ffffff']
 faceWalls(k,'#f3e2c6','WoodPlanks',R)
 k.g='WallSkin';for(const s of sgn)for(let i=-9;i<=9;i++)k.box(i*13,10,s*93.94,1.2,20,.05,DW,{m:'Wood',nc:1});k.g='Shell'
 const cherry=(x,y,z,s=1)=>{k.g='Trees';const t=[x+k.rnd(-2,2)*s,y+11*s,z+k.rnd(-2,2)*s];k.rod([x,y-1,z],t,1.7*s,'#4d3326',{m:'Wood'});for(let i=0;i<5;i++){const a=i*1.257+k.rnd(.5),r=k.rnd(7,10)*s,q=[t[0]+Math.cos(a)*r,t[1]+k.rnd(3,7)*s,t[2]+Math.sin(a)*r];k.rod(t,q,.7*s,'#4d3326',{m:'Wood',nc:1});for(let b=0;b<4;b++)k.ell(q[0]+k.rnd(-5,5)*s,q[1]+k.rnd(-2,4)*s,q[2]+k.rnd(-5,5)*s,k.rnd(7,11)*s,k.rnd(5,8)*s,k.rnd(7,11)*s,k.pick([PK,LP,'#ffb6d3','#f7a3c6']),{m:'Grass',nc:1})}k.ell(t[0],t[1]+10*s,t[2],17*s,11*s,17*s,LP,{m:'Grass',nc:1});k.g='Shell'}
 // curved tiled roof, long axis along dir x
 const roof=(x,y,z,lx,lz,h,ry=0,c=TL)=>{const rot=(a,b,d)=>ry?[x+d,y+b,z+a]:[x+a,y+b,z+d];const pr=[[0,h],[.34,h*.5],[.7,h*.16],[1,.05*h]];for(const s of sgn)for(let i=0;i<3;i++){const[a0,b0]=pr[i],[a1,b1]=pr[i+1],e0=lx/2*(.82+.18*a0),e1=lx/2*(.82+.18*a1),up=i===2?h*.14:0;k.quad(rot(-e0,b0,s*a0*lz/2),rot(e0,b0,s*a0*lz/2),rot(e1,b1+0,s*a1*lz/2),rot(-e1,b1+0,s*a1*lz/2),c,{m:'ClayRoofTiles',th:1});
   for(const q of sgn)k.beam(rot(q*e0,b0+.6,s*a0*lz/2),rot(q*e1,b1+.6+up,s*a1*lz/2),1.5,1.6,GD,{m:'Metal'})}
  k.beam(rot(-lx/2*.84,h+1.2,0),rot(lx/2*.84,h+1.2,0),2.4,3.2,'#2b323c',{m:'ClayRoofTiles'});for(const q of sgn){k.ellb(rot(q*lx/2*.8,h+1,0),rot(q*lx/2*.9,h+6,0),2.4,2.4,GD,{m:'Metal'});for(const s of sgn)k.tri(rot(q*lx/2*.82,h,0),rot(q*lx/2*.86,h*.5,lz*.17),rot(q*lx/2*.86,h*.5,-lz*.17),CM,{m:'SmoothPlastic'})}}
 const torii=(x,y,z,w,h,ry)=>{const at=(a,b,d=0)=>ry?[x+d,y+b,z+a]:[x+a,y+b,z+d];const t=w*.055;for(const s of sgn){k.rod(at(s*w*.5,0),at(s*w*.46,h*.93),t,R,{m:'Wood'});k.rod(at(s*w*.5,0),at(s*w*.497,h*.07),t*1.25,'#26201d',{m:'Wood'})}
  k.beam(at(-w*.57,h*.72),at(w*.57,h*.72),t*1.4,t*1.7,R,{m:'Wood'});const pts=[-.68,-.45,-.2,.2,.45,.68].map(q=>at(q*w,h*(.93+Math.abs(q)**2.4*.16)));for(let i=0;i<5;i++){k.beam(pts[i],pts[i+1],t*2,t*1.8,R,{m:'Wood'});const u=p=>[p[0],p[1]+t*1.5,p[2]];k.beam(u(pts[i]),u(pts[i+1]),t*2.7,t*1.1,'#26201d',{m:'ClayRoofTiles'})}
  k.beam(at(0,h*.74),at(0,h*.9),t*1.3,t*1.8,GD,{m:'Metal'})}
 const fox=(x,y,z,ry,s=1)=>{k.g='Foxes';const c=Math.cos(ry),n=Math.sin(ry),P=(a,b,d)=>[x+(a*c+d*n)*s,y+b*s,z+(-a*n+d*c)*s],dg=ry*57.2958,el=(a,b,d,sx,sy,sz,col,rx=0,o={})=>k.ell(...P(a,b,d),sx*s,sy*s,sz*s,col,{m:'Marble',r:[rx,dg,0],...o});k.box(...P(0,2,0),14*s,4*s,18*s,'#8f8b86',{m:'Slate',r:[0,dg,0]});k.box(...P(0,4.4,0),12.6*s,1*s,16.6*s,'#a7a29b',{m:'Slate',r:[0,dg,0]})
  el(0,11,-3,9,13,11,'#fff6ea',20);el(0,18,1,7.6,13,7.6,'#fff6ea',-12);el(0,13,4.5,5,9,4,R);el(0,26,3,8,7.4,8,'#fff6ea');k.cone(...P(0,25,6),2.6*s,0,0,'#fff') ;el(0,24.6,7,3.6,3,6.4,'#fff6ea');el(0,25.2,10,1.3,1.2,1.2,'#201512');for(const q of sgn){k.tri(P(q*1,28.6,2.4),P(q*4,27.6,2.4),P(q*3.3,35,1.6),'#fff6ea',{th:1.4*s,m:'Marble'});k.tri(P(q*1.6,29,3.2),P(q*3.5,28.4,3.2),P(q*3.1,33,2.5),R,{th:.5*s});el(q*2.2,27,6.4,2.2,.9,1,R,0,{m:'Neon'});el(q*2.6,8.5,5.6,2.6,9,3,'#fff6ea');}k.g='Shell'}
 const lantern=(x,y,z,s=1,c=R)=>{k.ell(x,y,z,3.8*s,4.8*s,3.8*s,c==='w'?'#fff0cf':'#ff5a4e',{m:'Neon',nc:1});k.cyl(x,y+2.1*s,z,1.1*s,.6*s,'#20150f',{nc:1});k.cyl(x,y-2.7*s,z,1.1*s,.6*s,'#20150f',{nc:1})}
 for(const s of sgn){ // two long timber grandstands under swept roofs
  k.tier({segs:side(s,-119,119,96),rows:15,y0:20.5,seat:(r,si,c)=>[PK,CM,R,CM][ (c+Math.floor(r/5))%4],step:WD,stepM:'WoodPlanks',secs:()=>8,fanC,skirt:3,fans:.66,bench:true})
  k.bb(0,38,s*143,262,20.6,8,DW,{m:'WoodPlanks'});k.bb(0,56.4,s*156,268,2.2,34,WD,{m:'WoodPlanks'})
  for(let i=-5;i<=5;i++){const x=i*25;k.bb(x,42,s*141,2.6,53,2.6,R,{m:'Wood'});k.bb(x,58,s*167,2.6,37,2.6,R,{m:'Wood'});k.beam([x,92,s*141],[x,92,s*167],2,2.6,DW,{m:'Wood'});if(i<5){k.sign(x+12.5,74,s*168,23,27,s>0?180:0,'shoji',{th:.5});if(i%2)k.sign(x+12.5,82.4,s*139.4,20,19,s>0?180:0,'noren',{th:.4});else lantern(x+12.5,86,s*139.5,1.25,i%4?'w':R)}k.beam([x,88,s*141],[x,95,s*121],1.6,2,DW,{m:'Wood'})}
  k.beam([-128,94,s*141],[128,94,s*141],2.6,3.4,R,{m:'Wood'});k.beam([-128,95.6,s*121],[128,95.6,s*121],2,2.4,R,{m:'Wood'})
  // main roof in three stepped pavilions
  roof(-88,96,s*146,92,66,20);roof(88,96,s*146,92,66,20);roof(0,104,s*146,104,70,26)
  k.bb(0,95,s*146,84,10,40,CM,{m:'WoodPlanks'})
 }
 // ends: garden hillside with flat grass terraces to sit on, trees and stone lanterns
 for(const s of sgn){for(const z of sgn){k.tier({segs:end(s,Math.min(z*36,z*94),Math.max(z*36,z*94),122),rows:11,y0:20.5,seat:(r)=>r%2?CM:PK,step:GR,stepM:'Grass',secs:()=>2,fanC,skirt:3,fans:.6,bench:true})
   k.bb(s*140.5,20,z*125,45,20,58,GR,{m:'Grass'});k.bb(s*146,38,z*128,44,12,52,GR,{m:'Grass'});k.bb(s*168,40,z*110,40,18.4,90,GR,{m:'Grass'})
   cherry(s*138,40,z*114,1.25);cherry(s*142,50,z*128,1.5);cherry(s*166,58,z*104,1.7);cherry(s*168,58,z*142,1.6);cherry(s*130,40,z*132,1.1)
   for(const q of[104,118]){k.cyl(s*122,40,z*q,1.2,5,'#8f8b86',{m:'Slate'});k.bb(s*122,45,z*q,4,3.4,4,'#ffe6ae',{m:'Neon'});k.cone(s*122,48.4,z*q,4,3,4,'#8f8b86',{m:'Slate',a0:45})}
   fox(s*150,58,z*64,s>0?-Math.PI/2:Math.PI/2,1.15)}
  k.tier({segs:end(s,-52,52,158),rows:8,y0:42,rise:2,seat:(r,si,c)=>c%2?CM:PK,step:GR,stepM:'Grass',secs:()=>4,fanC,skirt:22,fans:.6,bench:true})
  // the giant torii carries the scoreboard
  torii(s*188,57,0,176,98,true)
  for(const z of sgn)k.bb(s*188,54,z*88,24,5,24,'#8f8b86',{m:'Slate'})}
 // the nine tails, fanned out behind the board
 k.g='Tails';for(let i=0;i<9;i++){const a=(i-4)*.325,x0=-214,len=158-Math.abs(i-4)*5;let p=[x0,112,(i-4)*6];const n=11;for(let j=1;j<=n;j++){const t=j/n,th=a*(1+.28*Math.sin(t*3.1)),q=[x0-14*Math.sin(t*2.6)+t*t*22,112+Math.cos(th)*len*t,Math.sin(th)*len*t*1.15+(i-4)*6],w=11+38*Math.sin(Math.PI*Math.min(1,t*.93+.04))**.8*(1-t*.25);const d=V.sub(q,p);k.ellb(V.sub(p,V.mul(d,.6)),V.add(q,V.mul(d,.75)),w*.72,w,t>.8?(t>.88?'#c3141c':'#ef6a72'):(t>.7?'#ffd9d4':'#fff3e2'),{m:'Fabric',nc:1,up:[1,0,0]});p=q}}
 k.g='Shell';k.bb(214,56,0,40,3,70,'#a7a29b',{m:'Slate'});// five storey pagoda at the far end
 for(let i=0;i<5;i++){const y=128+i*19,w=50-i*6;k.bb(212,y-4,0,w*.62,14,w*.62,i%2?CM:R,{m:'WoodPlanks'});const c=[212,y+9,0],A=k.ring(c,w*.78,4,45),Bq=k.ring([212,y+13,0],w*.5,4,45),C2=k.ring([212,y+19,0],w*.3,4,45);k.loft([A,Bq,C2],TL,{m:'ClayRoofTiles',th:1});for(let q=0;q<4;q++){k.beam(A[q],Bq[q],1.4,1.4,GD,{m:'Metal'});lantern(A[q][0],A[q][1]-3.4,A[q][2],.8)}}k.bb(212,57,0,34,70,34,CM,{m:'WoodPlanks'});k.rod([212,222,0],[212,250,0],1,GD,{m:'Metal'});for(let i=0;i<5;i++)k.cyl(212,226+i*4,0,3.2-i*.4,.8,GD,{m:'Metal'})
 // lantern strings over the field, drifting petals
 k.g='Sky';for(const x of[-75,0,75])lanternRow(k,[x,128,-122],[x*.9,128,122],13,16,(p,i)=>lantern(p[0],p[1]-3.4,p[2],1.15,i%2?'w':R));for(let i=0;i<230;i++)k.box(k.rnd(-170,170),k.rnd(30,150),k.pick(sgn)*k.rnd(98,170),.9,.12,.7,k.pick([PK,LP]),{nc:1,g:'Petals',r:[k.rnd(360),k.rnd(360),k.rnd(360)]})
 k.g='Shell';for(let i=0;i<7;i++){const a=.45+i*.9;k.cone(Math.cos(a)*620,30,Math.sin(a)*620,210,120+k.rnd(70),7,i%2?'#7f9bb0':'#6b8a86',{m:'Grass',nc:1,g:'Backdrop'})}
 {const f=[-760,20,-330];k.loft([k.ring(f,330,10),k.ring([f[0],160,f[2]],150,10)],'#8ea3bd',{nc:1,g:'Backdrop',m:'Slate',th:2});k.loft([k.ring([f[0],160,f[2]],150,10),k.ring([f[0],250,f[2]],52,10),k.ring([f[0],258,f[2]],8,10)],'#f4f4f8',{nc:1,g:'Backdrop',m:'Snow',th:2})}
 carve(k,[[-20,20],[58.7,76],[-171,-165.5]]);plaza(k,'#b9ab98','Slate',R);for(let i=0;i<7;i++)torii(0,58.6,-178-i*17,34,34,false);for(const s of sgn)for(let i=0;i<3;i++)cherry(s*40,58,-195-i*38,1.5)
 return{k,name:'Kyoto Kitsune',code:'KYO',title:'THE NINE TAILS SHRINE',env:{top:'#5b86c9',mid:'#f3b6b4',hor:'#ffe0b8',stars:0,sun:'#ffdcb0',sunI:2.6,sunP:[190,170,60],hemiS:'#ffe2ea',hemiG:'#9a8060',hemiI:1.15,ground:'#7fae5c',gm:'Grass',fog:'#f6cdbf',flood:.3},colors:{post:'#c80a0f',a:'#c80a0f',b:'#f878a8',wall:'#d9c3a0',box:'#7a1216'},cams:{seat:[[98,72,-116],[-70,78,20],70],field:[[66,6,34],[-150,84,-16],74]}}}
// ======================= NORTHERN NIGHTMARES : THE BLACK HOLLOW =====================================================
export function NOR(){const k=new Kit(53),GN='#5cff00',LG='#b6ff6a',BK='#15161a',RK='#2a2c33',R2='#3a3d47',W='#e8f0e4',PU='#47306b';const fanC=[BK,BK,'#2b2d34',GN,W,W,PU]
 faceWalls(k,'#1b1c21','Basalt',GN,true)
 const spike=(x,y,z,r,h,lx=0,lz=0,c=RK)=>{const n=5,a0=k.rnd(72);k.loft([k.ring([x,y,z],r,n,a0),k.ring([x+lx*.45,y+h*.5,z+lz*.45],r*.55,n,a0+14),[[x+lx,y+h,z+lz]]],[c,R2],{m:'Basalt',th:1})}
 const dead=(x,y,z,s=1)=>{k.g='Trees';let p=[x,y-1,z],r=1.9*s;for(let i=0;i<4;i++){const q=[p[0]+k.rnd(-4,4)*s,p[1]+12*s,p[2]+k.rnd(-4,4)*s];k.rod(p,q,r,'#1b1714',{m:'Wood'});if(i)for(const w of sgn){const a=k.rnd(6.28),l=k.rnd(8,15)*s,e=[q[0]+Math.cos(a)*l,q[1]+k.rnd(3,8)*s,q[2]+Math.sin(a)*l];k.rod(q,e,r*.42,'#1b1714',{m:'Wood',nc:1});k.rod(e,[e[0]+Math.cos(a+.8)*l*.5,e[1]+6*s,e[2]+Math.sin(a+.8)*l*.5],r*.2,'#1b1714',{m:'Wood',nc:1})}p=q;r*=.72}k.g='Shell'}
 // stands hacked into a canyon: broken ledges at different heights and angles
 const ledge=(s,x0,x1,z,y,rows,ang,rise=1.7,glow)=>{const L=x1-x0,mx=(x0+x1)/2,c=Math.cos(ang),n=Math.sin(ang);k.tier({segs:d=>[[[mx-L/2*c,s*(z+d)-n*L/2],[mx+L/2*c,s*(z+d)+n*L/2]]],rows,y0:y,rise,seat:(r,si,c)=>r%4===3?GN:(c%2?'#23252b':'#303239'),step:RK,stepM:'Basalt',secs:()=>Math.max(1,Math.round(L/32)),fanC,skirt:6,fans:.62});k.bb(mx,y-9,s*(z+.9),L*.98,9.4,2,RK,{m:'Basalt',r:[0,-ang*57.3*1,0]});if(glow)k.box(mx,y+.8,s*(z-1.5),L*.9,.7,.5,GN,{m:'Neon',nc:1,r:[0,-ang*57.3,0]})}
 for(const s of sgn){ledge(s,-119,-42,96,20.5,11,0,1.5);ledge(s,-40,38,96,20.5,8,0,1.5);ledge(s,40,119,96,20.5,13,0,1.5)
  ledge(s,-40,38,126,42,9,0,2.1,1);ledge(s,-124,-46,137,48,9,-s*.1,2.2,1);ledge(s,46,124,143,52,8,s*.1,2.2,1)
  k.bb(0,18,s*178,300,58,44,BK,{m:'Basalt'})
  // canyon wall of leaning fangs with glowing veins
  for(let i=0;i<13;i++)obj(k,()=>{const x=-150+i*25+k.rnd(-5,5),h=k.rnd(58,110);spike(x,58,s*(178+k.rnd(-4,10)),k.rnd(14,21),h,k.rnd(-14,14),-s*k.rnd(8,30));if(i%2){let p=[x,58,s*160];for(let j=0;j<4;j++){const q=[p[0]+k.rnd(-7,7),p[1]+k.rnd(8,15),p[2]+s*k.rnd(0,1.5)];k.beam(p,q,.9,.9,GN,{m:'Neon',nc:1});p=q}}})
  for(const x of[-122,-41,39,122]){spike(x,20,s*(118+ (Math.abs(x)>60?4:0)),8,42,k.rnd(-4,4),0);k.cyl(x+(x<0?7:-7),42,s*116,2.4,2,BK,{m:'Metal'});for(let j=0;j<3;j++)k.ell(x+(x<0?7:-7)+k.rnd(-1,1),47+j*2.6,s*116,4.4-j,7,4.4-j,j?LG:GN,{m:'Neon',nc:1})}
  for(let i=0;i<5;i++)obj(k,()=>dead(-130+i*65+k.rnd(-10,10),58,s*(168+k.rnd(8)),1.25));k.light(-60,60,s*110,GN,.45,110);k.light(70,60,s*110,GN,.45,110)}
 for(const s of sgn){for(const z of sgn)k.tier({segs:end(s,Math.min(z*36,z*94),Math.max(z*36,z*94),122),rows:z*s>0?13:10,y0:20.5,seat:(r)=>r%4===3?GN:'#2b2d34',step:RK,stepM:'Basalt',secs:()=>2,fanC,skirt:3})
  k.tier({segs:end(s,-94,94,158),rows:9,y0:39,rise:2,seat:(r,si,c)=>c%2?'#23252b':(r%3?'#303239':GN),step:RK,stepM:'Basalt',secs:()=>6,fanC,skirt:20,fans:.6})
  for(const z of sgn){k.bb(s*156,16,z*134,66,40,66,BK,{m:'Basalt'});for(let j=0;j<5;j++)spike(s*(150+k.rnd(-18,26)),50,z*(122+k.rnd(0,26)),k.rnd(12,20),k.rnd(50,100),-s*k.rnd(0,18),-z*k.rnd(0,18));dead(s*146,54,z*124,1.3);k.bb(s*200,20,z*96,40,60,60,BK,{m:'Basalt'});spike(s*196,78,z*92,24,80,0,-z*10);k.sign(s*179.4,69,z*109,15,21,s>0?-90:90,'banner');k.light(s*130,64,z*104,GN,.3,80)}}
 // the Nightmare: a horse's head of black rock rising over the board, burning mane, eyes from the jersey
 k.g='Nightmare';{const X=200,f=-1;const H=(y,rx,rz,dx)=>[...Array(10)].map((_,i)=>{const t=(i+.5)/10*6.283;return[X+dx*f+Math.cos(t)*rx,y,Math.sin(t)*rz]}),HC='#3d414c',H2='#2c2f38'
  k.loft([H(128,15,17,22),H(137,19,23,22),H(150,17,20,18),H(168,19,25,12),H(186,24,37,8),H(202,22,34,2),H(214,13,21,-4),H(219,5,10,-8)],[HC,H2,HC,H2,HC,H2,HC],{m:'Basalt',th:1.4,nc:1})
  k.loft([H(124,16,74,-8),H(150,20,52,-8),H(190,18,38,-10)],[H2,BK],{m:'Basalt',th:1.4,nc:1}) // neck and shoulders
  for(const z of sgn){const x=d=>X+d*f,A=[x(35),179,z*7],B=[x(25),197,z*37],C=[x(33),178,z*25],Dm=[x(35),193,z*19];k.tri(A,Dm,C,GN,{m:'Neon',th:2.4,nc:1});k.tri(Dm,B,C,GN,{m:'Neon',th:2.4,nc:1});k.ellb([x(36.5),180,z*17.5],[x(36),191,z*19.5],3,5.5,'#050505',{nc:1})
   k.beam([x(37),187,z*4],[x(25),204,z*40],6,7,H2,{m:'Basalt',nc:1})
   k.loft([k.ring([X+2,208,z*20],9,5),k.ring([X+2,222,z*25],6.5,5),[[X-4,246,z*27]]],[HC,H2],{m:'Basalt',th:1.2,nc:1});k.tri([x(8),212,z*17],[x(8),212,z*25],[x(0),240,z*26.6],GN,{m:'Neon',th:.6,nc:1})
   k.ell(x(40),139,z*9.5,6,9,7,GN,{m:'Neon',nc:1});k.ell(x(42),139,z*9.5,4.5,6.6,4.6,'#050505',{nc:1})
   k.beam([x(34),172,z*9],[x(41),146,z*6],2.2,3,H2,{m:'Basalt',nc:1})
   for(let j=0;j<3;j++)k.ell(x(44),143+j*5,z*(13+j*5),5-j,7,5-j,LG,{m:'Neon',t:.45+j*.15,nc:1})
   for(let i=0;i<17;i++){const t=i/16,y=218-t*78,zz=z*(18+Math.sin(t*2.2)*34+t*12),h=k.rnd(20,38);k.ellb([X+12,y-6,zz],[X+18,y+h*(1-t*.3),zz+z*h*(.35+t*.5)],8,10,i%3?GN:LG,{m:'Neon',nc:1,t:.05})}}
  for(let i=0;i<7;i++)k.ellb([X+4,212,(i-3)*4],[X+12,244-Math.abs(i-3)*5,(i-3)*7],7,8,i%2?GN:LG,{m:'Neon',nc:1,t:.05})
  k.light(X-70,185,0,"#e4ffe0",1.6,150);k.light(X-95,160,-45,'#d8ffd0',2.4,170);k.light(X-95,160,45,'#d8ffd0',2.4,170)}
 // far end: the moon caught in a crown of thorns
 k.g='Shell';k.ball(-330,250,-40,46,'#eaffd8',{m:'Neon',nc:1,g:'Backdrop'});for(let i=0;i<9;i++){const z=-84+i*21;spike(-202,128,z,11,46+ (i%2)*26-Math.abs(i-4)*3,8,0)}k.bb(-200,124,0,14,6,190,BK,{m:'Basalt'})
 // hanging thorns and lamps above the field
 k.g='Sky';for(const z of sgn){let p=[-150,140,z*70];for(let i=1;i<=7;i++){const q=[-150+i*25,128+Math.sin(i*1.3)*12+Math.abs(i-6)*2,z*(66+Math.cos(i*1.7)*14)];k.rod(p,q,2.2,'#17130f',{m:'Wood',nc:1});const e=[q[0]+k.rnd(-4,4),q[1]-11,q[2]+k.rnd(-4,4)];k.rod(q,e,.8,'#17130f',{m:'Wood',nc:1});if(i%2){k.rod(q,[q[0],q[1]-9,q[2]],.15,BK,{nc:1});k.ell(q[0],q[1]-12,q[2],4,6,4,GN,{m:'Neon',nc:1})}p=q}}
 k.g='Shell';walks(k,RK,BK,'Basalt',{back:0,cx:null});gate(k,{back:201,top:76,c:RK,m:'Basalt',wall:BK,wm:'Basalt',rail:GN,glass:GN,cols:0});for(const z of[130,150,170,190])for(const q of sgn)k.box(q*33.4,67,-z,.5,16,1,GN,{m:'Neon',nc:1});plaza(k,RK,'Basalt',GN);for(const s of sgn){spike(s*24,58,-178,10,62,-s*18,0);spike(s*40,58,-184,9,44,-s*6,0)}
 return{k,name:'Northern Nightmares',code:'NOR',title:'THE BLACK HOLLOW',env:{top:'#020406',mid:'#0c1f1a',hor:'#245c2a',stars:.9,sun:'#cfe8d8',sunI:1.25,sunP:[-170,230,-60],hemiS:'#86a894',hemiG:'#26382a',hemiI:1.15,ground:'#111316',gm:'Basalt',fog:'#10261c',flood:1.5},colors:{post:'#1a1a1a',a:'#1a1a1a',b:'#07ff07',wall:'#2b2d34',box:'#16171b'},cams:{seat:[[-112,64,112],[70,84,-22],70],field:[[-66,6,-34],[150,88,10],72]}}}
// ======================= PHOENIX PROPHECY : THE TEMPLE OF THE ORACLE =================================================
export function PHX(){const k=new Kit(67),P='#6a1fd0',D='#33106e',C='#19d3ff',LC='#a6f3ff',SS='#d9b48c',S2='#c0946c',MB='#efe3d6',W='#ffffff',G='#e2b04a';const fanC=[P,P,P,C,C,W]
 faceWalls(k,'#43188c','Marble',C,true)
 const col=(x,y,z,r,h,c=MB)=>{k.bb(x,y,z,r*3,1.6,r*3,c,{m:'Marble'});k.cyl(x,y+1.6,z,r,h-4,c,{m:'Marble'});k.cyl(x,y+h-3.4,z,r*1.35,1.4,G,{m:'Metal'});k.bb(x,y+h-2,z,r*3,2,r*3,c,{m:'Marble'})}
 const brazier=(x,y,z,s=1)=>{k.cyl(x,y,z,1.2*s,5*s,G,{m:'Metal'});k.cyl(x,y+5*s,z,3.4*s,1.6*s,G,{m:'Metal'});k.ell(x,y+10*s,z,5*s,10*s,5*s,C,{m:'Neon',nc:1,t:.1});k.ell(x,y+9*s,z,2.8*s,6*s,2.8*s,W,{m:'Neon',nc:1})}
 const crystal=(x,y,z,r,h,c=C,lx=0,lz=0,o={})=>{k.loft([[[x-lx*.2,y-h*.35,z-lz*.2]],[]].slice(0,0).concat([k.ring([x,y,z],r,6)],[[[x+lx,y+h*.65,z+lz]]]),c,{m:'Glass',nc:1,th:.6,t:.15,...o});k.loft([k.ring([x,y,z],r,6),[[x-lx*.4,y-h*.35,z-lz*.4]]],P,{m:'Glass',nc:1,th:.6,t:.1,...o})}
 // amphitheatre: sides bow outward in great arcs of sandstone
 for(const s of sgn){const cz=-s*258,a=s>0?[72.8,107.2]:[-107.2,-72.8];
  // flat floor between the straight wall and the curve
  k.bb(0,18,s*113,236,2.6,32,SS,{m:'Sandstone'});k.tier({segs:side(s,-118,118,96),rows:3,y0:20.5,seat:()=>C,step:SS,stepM:'Sandstone',secs:()=>7,fanC,fans:.65})
  k.tier({segs:d=>arc(0,cz,380,a[0],a[1],8)(d),rows:16,y0:25,rise:2,seat:(r,si)=>r===7?C:(si%2?P:'#7d3be0'),step:SS,stepM:'Sandstone',secs:()=>1,fanC,skirt:5,fans:.6})
  // colonnade with a Greek key frieze round the rim
  const rim=arc(0,cz,433,a[0]+.8,a[1]-.8,12)(0);for(const[[p,q],i]of rim.map((e,i)=>[e,i])){const ry=-Math.atan2(q[1]-p[1],q[0]-p[0])*57.2958,L=Math.hypot(q[0]-p[0],q[1]-p[1]),m=[(p[0]+q[0])/2,(p[1]+q[1])/2];k.box(m[0],56,m[1],L+1,4,14,S2,{m:'Sandstone',r:[0,ry,0]});col(p[0],58,p[1],2.6,34);k.box(m[0],95,m[1],L+1.5,7,9,MB,{m:'Marble',r:[0,ry,0]});k.sign(m[0],95,m[1]-s*4.9,L,6,(s>0?180:0)+ry,'key',{th:.3});k.box(m[0],99.4,m[1],L+2,2,11.5,G,{m:'Metal',r:[0,ry,0]});if(i%2&&!(s<0&&Math.abs(m[0])<34))k.sign(m[0],76,m[1]+s*1,13,24,(s>0?180:0)+ry,'banner2')}
  for(const x of[-84,-30,30,84])brazier(x,20.6,s*107.5,1.2);k.light(-80,60,s*120,C,.7,100);k.light(80,60,s*120,C,.7,100)
  // stepped pyramid shoulders outside
  for(const x of sgn)for(let i=0;i<6;i++)k.bb(x*158,i?54+i*9:16,s*(146),70-i*10,i?9:47,64-i*9,i%2?SS:S2,{m:'Sandstone'});for(const x of sgn){brazier(x*158,108,s*146,2.4);}
 }
 for(const s of sgn){for(const z of sgn)k.tier({segs:end(s,Math.min(z*36,z*94),Math.max(z*36,z*94),122),rows:12,y0:20.5,seat:(r)=>r%4===3?W:C,step:SS,stepM:'Sandstone',secs:()=>2,fanC,skirt:3})
  k.tier({segs:end(s,-94,94,158),rows:9,y0:39,rise:2,seat:(r,si,c)=>c%2?P:'#7d3be0',step:SS,stepM:'Sandstone',secs:()=>6,fanC,skirt:20,fans:.6})
  for(const z of sgn){for(const q of[84,97])col(s*188,57,z*q,4.4,78);k.bb(s*188,54,z*91,26,4,34,S2,{m:'Sandstone'})}
  k.bb(s*190,135,0,18,9,212,MB,{m:'Marble'});k.sign(s*180.6,139.5,0,206,7.5,s>0?-90:90,'keylong',{th:.4});k.bb(s*190,144,0,22,2.4,216,G,{m:'Metal'})}
 // oracle end: pediment with the burning eye
 {const x=196;k.tri([x,146,-106],[x,146,106],[x,188,0],MB,{m:'Marble',th:10});for(const z of sgn)k.beam([x-3,146,z*110],[x-3,190,0],13,3.4,G,{m:'Metal'});k.put('Ellip',[x-6,161,0],[4,15,40],[1,0,0,0,1,0,0,0,1],C,{m:'Neon',nc:1});k.put('Ellip',[x-8,161,0],[3,13,13],[1,0,0,0,1,0,0,0,1],D,{nc:1});k.put('Ellip',[x-9.4,161,0],[2,10,3],[1,0,0,0,1,0,0,0,1],W,{m:'Neon',nc:1});k.light(x-40,160,0,C,.8,90)}
 // the crystal phoenix, wings open over the board
 k.g='Phoenix';{const x=-190,f=1,Y=168;const H=(y,r,dx,rz=r)=>[...Array(8)].map((_,i)=>{const a=i/8*6.283;return[x+dx+Math.cos(a)*r,y,Math.sin(a)*rz]})
  k.loft([[...H(146,2,0)],H(156,9,1,8),H(172,14,3,13),H(188,10,5,9),H(202,5.4,7,5),H(212,6.4,9,5.6),H(219,3,8,2.6),[[x+4,224,0]]],[D,P,'#8a3cf0',P,C,LC,C],{m:'Glass',th:1.2,nc:1,t:.02})
  k.tri([x+14,214,-2.6],[x+14,214,2.6],[x+26,207,0],G,{m:'Metal',th:1.6,nc:1});k.tri([x+14,209,-2.4],[x+14,209,2.4],[x+26,207,0],G,{m:'Metal',th:1.6,nc:1});for(const z of sgn)k.ell(x+14,213.4,z*3.6,3,2,1.4,W,{m:'Neon',nc:1})
  for(let i=0;i<5;i++){const z=(i-2)*4;k.tri([x+6,219,z*.4-1.6],[x+6,219,z*.4+1.6],[x-10,240-Math.abs(i-2)*4,z*2.2],i%2?C:LC,{m:'Neon',th:.8,nc:1})}
  // wings: three layers of long feathers along a raised arm
  for(const s of sgn){const arm=t=>[x-2-10*t,182+Math.sin(t*2.1)*46+t*6,s*(9+t*78)];for(let j=0;j<6;j++)k.ellb(arm(j/6-.03),arm((j+1)/6+.03),9-j,11-j*1.1,P,{m:'Glass',nc:1});
   for(const[n,l0,l1,c1,c2,dx,m]of[[17,44,84,C,'#2b8cff',-3,'Neon'],[14,32,56,'#8a3cf0',P,0,'Glass'],[11,20,32,LC,C,3,'Neon']])for(let i=0;i<n;i++){const t=(i+.6)/n,a=arm(t),L=l0+(l1-l0)*t,an=-1.57+t*1.75,w=3.6+(n<15?1.6:0),d=[0,Math.sin(an),s*Math.cos(an)],pr=[0,-d[2],d[1]];const tip=[a[0]+dx-4,a[1]+d[1]*L,a[2]+d[2]*L],mid=[a[0]+dx,a[1]+d[1]*L*.55,a[2]+d[2]*L*.55];const A=V.add(mid,V.mul(pr,w)),B=V.sub(mid,V.mul(pr,w)),r=[a[0]+dx,a[1],a[2]];k.tri(r,A,B,i%2?c1:c2,{m,th:.7,nc:1,t:m==='Neon'?.12:0});k.tri(A,B,tip,i%2?c1:c2,{m,th:.7,nc:1,t:m==='Neon'?.12:0})}}
  // tail feathers falling either side of the board
  for(const s of sgn)for(let i=0;i<3;i++){let p=[x-6,156,s*(6+i*4)];for(let j=1;j<=7;j++){const t=j/7,q=[x-8,156-30*t*t+18*Math.sin(t*3),s*(6+i*4+t*(66+i*13))];k.ellb(p,q,4.5-i*.6,6.5-t*3.4,i%2?C:'#8a3cf0',{m:'Neon',nc:1});p=q}k.ball(p[0],p[1],p[2],3,LC,{m:'Neon',nc:1})}
  k.light(x+50,180,0,C,2,190);k.light(x+40,160,0,P,1,120)}
 k.g='Sky';for(let i=0;i<15;i++){const a=i/15*6.283,r=72+k.rnd(-10,16);crystal(Math.cos(a)*r*1.35,k.rnd(116,142),Math.sin(a)*r,k.rnd(2.4,4.6),k.rnd(13,24),i%2?C:'#9a55ff',0,0,{m:'Neon'})}
 // desert mesas
 k.g='Shell';for(let i=0;i<8;i++){const a=i*.82+.2,x=Math.cos(a)*600,z=Math.sin(a)*600,r=70+k.rnd(70),h=90+k.rnd(110);k.loft([k.ring([x,30,z],r*1.5,8),k.ring([x,h*.5,z],r*1.1,8),k.ring([x,h*.55,z],r,8),k.ring([x,h,z],r*.92,8),[[x,h+2,z]]],['#8a4a6a','#a55a62','#b8656a','#9c5068'],{m:'Sandstone',th:2,nc:1,g:'Backdrop'})}
 walks(k,SS,S2,'Sandstone',{back:0,cx:null});gate(k,{w:16,back:170,front:140,top:75,c:SS,m:'Sandstone',wall:S2,wm:'Sandstone',rail:G,glass:C,roof:0});plaza(k,SS,'Sandstone',P);for(const s of sgn){for(let i=0;i<5;i++)col(s*22,58.6,-182-i*22,2.6,32);k.bb(s*22,90.6,-226,8,4,100,MB,{m:'Marble'})}
 return{k,name:'Phoenix Prophecy',code:'PHX',title:'THE TEMPLE OF THE ORACLE',env:{top:'#2b1766',mid:'#a8479a',hor:'#ffae6e',stars:.25,sun:'#ffc48e',sunI:2.3,sunP:[170,120,120],hemiS:'#c9a8ff',hemiG:'#7d5a5a',hemiI:1.1,ground:'#a9745a',gm:'Sandstone',fog:'#c26a8c',flood:.5},colors:{post:'#7700ff',a:'#7700ff',b:'#00aeff',wall:'#8a6a86',box:'#43188c'},cams:{seat:[[112,68,126],[-70,86,-18],70],field:[[66,6,-34],[-150,92,12],74]}}}
function goalRoom(k,c,m){k.g='GoalRoom';for(const s of sgn){k.box(s*146,10,0,1.5,24,30,c,{m,nc:1});for(const z of sgn)k.box(s*134,10,z*14.6,24,24,1.5,c,{m,nc:1});k.box(s*134,20.2,0,24,.6,30,c,{m,nc:1})}}
const all={TOR,PHI,EDM,KYO,NOR,PHX};const want=process.argv[2]?.split(',')||Object.keys(all)
for(const c of want){const a=all[c]();const F={TOR:['#aab4cc','Concrete','#7f8bab'],PHI:['#2b2622','Cobblestone','#b8863b'],EDM:['#8d99ad','Marble','#f0b429'],KYO:['#8a5a35','WoodPlanks','#4a2d1c'],NOR:['#2a2c33','Basalt','#3a3d47'],PHX:['#d9b48c','Sandstone','#e2b04a']}[c];const nf=fill(a.k,F[0],F[1]);console.log(c,'holes filled with',nf,'slabs; ladders added, spots still stuck:',ladders(a.k,F[2]));goalRoom(a.k,a.colors.box,'SmoothPlastic');const p=a.k.p.filter(q=>q.pos.every(Number.isFinite)&&q.size.every(Number.isFinite)&&q.R.every(Number.isFinite));const by={};p.forEach(q=>by[q.g]=(by[q.g]||0)+1);console.log(c,p.length,'bad',a.k.p.length-p.length,JSON.stringify(by));const{k,...rest}=a;fs.writeFileSync(`out/${c}.json`,JSON.stringify({...rest,parts:p,lights:k.L}))}
