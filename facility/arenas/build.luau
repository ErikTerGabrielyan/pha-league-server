-- lune run build.luau <base place> <out place> KEY=CODE ...
local fs=require("@lune/fs") local r=require("@lune/roblox") local serde=require("@lune/serde") local a=require("@lune/process").args
local I,CF,V3,C3,E=r.Instance,r.CFrame,r.Vector3,r.Color3,r.Enum
local g=r.deserializePlace(fs.readFile(a[1]))
local SS,SSS=g:GetService("ServerStorage"),g:GetService("ServerScriptService")
local function kill(p,n) local x=p:FindFirstChild(n) if x then x:Destroy() end end
kill(SS,"HomeArenaModels") kill(SSS,"HomeArenas") kill(g.StarterPlayer.StarterPlayerScripts,"HomeArenaLook")
local store=I.new("Folder") store.Name="HomeArenaModels"
local function folder(p,n,c) local f=p:FindFirstChild(n) if not f then f=I.new(c or "Folder") f.Name=n f.Parent=p end return f end
local function look(a,o,b) return {ClockTime=14,Brightness=b or 2.6,Ambient=C3.fromRGB(table.unpack(a)),OutdoorAmbient=C3.fromRGB(table.unpack(o)),FogColor=C3.fromRGB(44,47,90),FogStart=0,FogEnd=100000} end
local LOOK={TOR=look({128,134,162},{132,138,164}),PHI=look({150,130,120},{152,134,122}),EDM=look({138,142,152},{140,146,158},2.8),KYO=look({150,138,138},{154,142,140},2.8),NOR=look({122,140,128},{126,144,132}),PHX=look({146,130,150},{150,134,152})}
LOOK.EDM.FogColor=C3.fromRGB(185,207,232) LOOK.KYO.FogColor=C3.fromRGB(246,205,191)
-- signs are drawn with frames and text, so nothing has to be uploaded except the team logo
local SG={TOR={"#14103f","#4fb4ff","#ffffff"},PHI={"#17130f","#ff6a00","#b8863b"},EDM={"#1a3f94","#f0b429","#f0b429"},KYO={"#b9141c","#ffd0e2","#e7b54a"},NOR={"#101114","#5cff00","#5cff00"},PHX={"#33106e","#19d3ff","#e2b04a"}}
local HEAVY=r.Font.new("rbxasset://fonts/families/GothamSSm.json",E.FontWeight.Heavy,E.FontStyle.Normal)
local function signOn(b,kind,code,name)
 if kind=="outbanner" or kind=="banner2" then kind="banner" end
 local pal=SG[code] local s=I.new("SurfaceGui") s.PixelsPerStud=20 s.LightInfluence=0 s.SizingMode=E.SurfaceGuiSizingMode.PixelsPerStud s.MaxDistance=700
 local function fr(x,y,w,h,c,parent) local f=I.new("Frame") f.BorderSizePixel=0 f.Position=r.UDim2.fromScale(x,y) f.Size=r.UDim2.fromScale(w,h) f.BackgroundColor3=C3.fromHex(c) f.Parent=parent or s return f end
 local function txt(t,c,x,y,w,h,parent) local l=I.new("TextLabel") l.BackgroundTransparency=1 l.TextScaled=true l.FontFace=HEAVY l.TextColor3=C3.fromHex(c) l.Text=t l.Position=r.UDim2.fromScale(x,y) l.Size=r.UDim2.fromScale(w,h) l.Parent=parent or s return l end
 local function logo(x,y,w,h,parent) local q=I.new("ImageLabel") q.Name="TeamLogo" q.BackgroundTransparency=1 q.ScaleType=E.ScaleType.Fit q.Position=r.UDim2.fromScale(x,y) q.Size=r.UDim2.fromScale(w,h) q.Parent=parent or s txt(name:match("%S+$"):sub(1,1),pal[2],x+w*.15,y+h*.1,w*.7,h*.8,parent).Name="TeamLetter" end
 if kind=="banner" then b.Color=C3.fromHex(pal[1]) fr(0,0,1,.05,pal[2]) fr(0,0,.03,1,pal[3]) fr(.97,0,.03,1,pal[3]) fr(0,.98,1,.02,pal[3]) fr(.2,.88,.6,.014,pal[2]) logo(.1,.1,.8,.74)
 elseif kind=="logo" then b.Transparency=1 logo(.02,.02,.96,.96)
 elseif kind=="noren" then b.Color=C3.fromHex("#b9141c") fr(0,0,1,.035,"#e7b54a") fr(.325,.74,.02,.26,"#1a0506") fr(.655,.74,.02,.26,"#1a0506") logo(.12,.09,.76,.62)
 elseif kind=="shoji" then b.Color=C3.fromHex("#ffefcf") fr(0,0,1,1,"#ffefcf") for i=0,5 do fr(i/5-.01,0,.02,1,"#5a3520") end for i=0,6 do fr(0,i/6-.008,1,.016,"#5a3520") end
 elseif kind=="glassEDM" then b.Color=C3.fromHex("#0c1838") local c={"#1f4fb8","#2f74e8","#f0b429","#123078","#7cc4ff","#ffdf7a"} for i=0,5 do for j=0,8 do fr(i/6+.008,j/9+.005,1/6-.016,1/9-.01,c[(i*7+j*5+i*j)%6+1]) end end
  local d=fr(.14,.22,.72,.47,"#10286a") local u=I.new("UICorner") u.CornerRadius=r.UDim.new(.5,0) u.Parent=d local k=I.new("UIStroke") k.Thickness=10 k.Color=C3.fromHex("#f0b429") k.Parent=d logo(.1,.1,.8,.8,d)
 elseif kind=="key" or kind=="keylong" then b.Color=C3.fromHex("#43188c") local n=kind=="key" and 6 or 27 for i=0,n-1 do local function q(x0,y0,x1,y1) fr((i+x0)/n,y0,(x1-x0)/n,y1-y0,pal[2]) end q(.08,.12,.14,.9) q(.08,.12,.88,.22) q(.82,.12,.88,.73) q(.38,.63,.88,.73) q(.38,.38,.44,.73) q(.08,.8,1.08,.9) end
 elseif kind=="star" then b.Transparency=1 txt("✦","#fff3c4",0,0,1,1)
 elseif kind=="phiswag" then b.Color=C3.fromHex("#ff6a00") fr(0,.3,1,.06,"#17130f") fr(0,.62,1,.06,"#17130f") fr(0,.9,1,.1,"#b8863b")
 else b.Color=C3.fromHex(pal[1]) txt((kind=="city" and name:match("^%S+") or name):upper(),pal[2],.05,.12,.9,.76) end
 s.Parent=b return s end
local X,Y,Z=-262.8,821.4,114.5
math.randomseed(7)
for i=3,#a do local key,code=a[i]:match("(.+)=(.+)") local d=serde.decode("json",fs.readFile("/tmp/ar/out/"..code..".json"))
 local root=I.new("Model") root.Name=key local bowl=folder(root,"HomeArenaBowl") local halo=folder(root,"HaloShell","Model")
 local keep,n=true,0
 for _,p in d.parts do
  if p.g=="Crowd" then if p.sh=="Block" and p.size[3]>.5 then keep=math.random()<.4 end if not keep then continue end end
  local sh=p.sh local cls=(sh=="Wedge" and "WedgePart") or (sh=="Truss" and "TrussPart") or "Part"
  local b=I.new(cls) b.Anchored=true b.Size=V3.new(p.size[1],p.size[2],p.size[3])
  if sh=="Ball" then b.Shape=E.PartType.Ball elseif sh=="Cylinder" then b.Shape=E.PartType.Cylinder elseif sh=="Ellip" then local m=I.new("SpecialMesh") m.MeshType=E.MeshType.Sphere m.Parent=b end
  b.CFrame=CF.new(p.pos[1]+X,p.pos[2]+Y,p.pos[3]+Z,table.unpack(p.R))
  b.Color=C3.fromHex(p.c) b.Material=E.Material[p.m] b.TopSurface=E.SurfaceType.Smooth b.BottomSurface=E.SurfaceType.Smooth
  if p.t>0 then b.Transparency=p.t end
  local solid=p.nc==0 if not solid then b.CanCollide=false b.CanTouch=false b.CanQuery=false end
  if p.g=="Crowd" or p.g=="Sky" or p.g=="WallSkin" or p.g=="Seats" or p.m=="Neon" or p.size[1]*p.size[2]*p.size[3]<8 then b.CastShadow=false end
  local G=p.g
  if G=="Seats" then b.Name=p.size[2]>1 and "Back1" or "Seat1" b.Parent=folder(bowl,"Seats")
  elseif G=="Stands" then b.Name="Row" b.Parent=folder(bowl,"Stands")
  elseif G=="WallSkin" or G=="GoalRoom" then b.Name=G b.Parent=folder(bowl,G)
  elseif G=="Crowd" or G=="Sky" or not solid then b.Name=G b.Parent=folder(folder(halo,"Canopy"),G)
  else b.Name=G b.Parent=folder(halo,(G=="Ground" or G=="Plaza") and "Ground" or "Shell") end
  if p.sign then local s=signOn(b,p.sign,code,d.name)
   -- the side that looks at the field (or, for stars on the towers, outward)
   local lz=V3.new(p.R[3],p.R[6],p.R[9]) local toField=V3.new(-p.pos[1],0,-p.pos[3]) local f=lz:Dot(toField)>0 if p.sign=="star" then f=true elseif p.sign=="outbanner" or (p.sign=="word" and p.pos[3]< -140) then f=lz.Z<0 end s.Face=f and E.NormalId.Back or E.NormalId.Front
   if p.sign=="banner2" then signOn(b,p.sign,code,d.name).Face=f and E.NormalId.Front or E.NormalId.Back end end
  n+=1 end
 -- the ground outside, as the normal arena's HaloShell brings its own
 for _,q in {{0,-580,1800,820},{0,580,1800,820},{-550,0,700,360},{550,0,700,360}} do local b=I.new("Part") b.Name="Ground" b.Anchored=true b.Size=V3.new(q[3],2,q[4]) b.CFrame=CF.new(q[1]+X,55.5+Y,q[2]+Z) b.Color=C3.fromHex(d.env.ground) b.Material=E.Material[d.env.gm] b.Parent=folder(halo,"Ground") end
 -- a night sky of its own: a painted dome, so the field can keep daytime light and stay easy to see
 if d.env.stars>0 then local sky=folder(halo,"Sky") local RD,B=930,56 local hor,mid,top=C3.fromHex(d.env.hor),C3.fromHex(d.env.mid),C3.fromHex(d.env.top)
  local function P(az,el,rr) return V3.new(math.cos(az)*math.cos(el)*rr,math.sin(el)*rr,math.sin(az)*math.cos(el)*rr) end
  local O=V3.new(X,Y+40,Z) local function piece(pos,size,col) local p=I.new("Part") p.Anchored=true p.CanCollide=false p.CanQuery=false p.CanTouch=false p.CastShadow=false p.Material=E.Material.Neon p.Color=col p.Size=size p.CFrame=CF.lookAt(O+pos,O) p.Name="Sky" p.Parent=sky return p end
  -- thin rows near the horizon, where the color changes fastest, so no steps show
  local function at(j) return (j/B)^1.35*math.pi/2 end
  for j=0,B-1 do local lo,hi=at(j),at(j+1) local e,t=(lo+hi)/2,(lo+hi)/math.pi local c=t<.4 and hor:Lerp(mid,t/.4) or mid:Lerp(top,(t-.4)/.6) c=C3.new(c.R*.62,c.G*.62,c.B*.62)
   local N=math.max(8,math.ceil(30*math.cos(lo))) for i=0,N-1 do piece(P(i/N*2*math.pi,e,RD),V3.new(2*RD*math.cos(math.max(0,lo-.01))*math.tan(math.pi/N)+6,RD*(hi-lo)+7,2),c) end end
  for _=1,170 do local q=1.6+math.random()*2.6 piece(P(math.random()*2*math.pi,math.asin(.12+math.random()*.86),880),V3.new(q,q,.4),C3.fromHex("#fff4dc")) end end
 local lf=folder(halo,"LightLines") for _,l in {} do -- (no lamps: they showed a hard edge where their range ended, and the arenas are lit evenly)
  local b=I.new("Part") b.Name="Lamp" b.Anchored=true b.Transparency=1 b.CanCollide=false b.CanQuery=false b.CanTouch=false b.Size=V3.new(1,1,1) b.CFrame=CF.new(l.p[1]+X,l.p[2]+Y,l.p[3]+Z) local q=I.new("PointLight") q.Range=60 q.Brightness=math.min(3,l.i*2) q.Color=C3.fromHex(l.c) q.Shadows=false q.Parent=b b.Parent=lf end
 root:SetAttribute("WallColor",C3.fromHex(d.colors.wall)) for k,v in LOOK[code] or {} do root:SetAttribute(k,v) end
 root.Parent=store print(key,n,"parts")
end
store.Parent=SS
-- the facility script passes the team's own logo on
do local f=SSS:FindFirstChild("Facility") if f then f.Source=fs.readFile("/home/user/pha-league-server/facility/roblox/Facility.server.luau") end end
local m=I.new("ModuleScript") m.Name="HomeArenas" m.Source=fs.readFile("/tmp/ar/rbx/HomeArenas.luau") m.Parent=SSS
local c=I.new("LocalScript") c.Name="HomeArenaLook" c.Source=fs.readFile("/tmp/ar/rbx/HomeArenaLook.client.luau") c.Parent=g.StarterPlayer.StarterPlayerScripts
fs.writeFile(a[2],r.serializePlace(g)) print("written")
