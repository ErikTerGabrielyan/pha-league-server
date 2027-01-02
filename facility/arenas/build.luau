-- lune run build.luau <base place> <out place> KEY=CODE ...
local fs=require("@lune/fs") local r=require("@lune/roblox") local serde=require("@lune/serde") local a=require("@lune/process").args
local I,CF,V3,C3,E=r.Instance,r.CFrame,r.Vector3,r.Color3,r.Enum
local g=r.deserializePlace(fs.readFile(a[1]))
local SS,SSS=g:GetService("ServerStorage"),g:GetService("ServerScriptService")
local function kill(p,n) local x=p:FindFirstChild(n) if x then x:Destroy() end end
kill(SS,"HomeArenaModels") kill(SSS,"HomeArenas") kill(g.StarterPlayer.StarterPlayerScripts,"HomeArenaLook")
local store=I.new("Folder") store.Name="HomeArenaModels"
local function folder(p,n,c) local f=p:FindFirstChild(n) if not f then f=I.new(c or "Folder") f.Name=n f.Parent=p end return f end
local LOOK={TOR={ClockTime=14,Brightness=2.6,Ambient=C3.fromRGB(134,126,160),OutdoorAmbient=C3.fromRGB(138,132,162),FogColor=C3.fromRGB(58,36,112),FogStart=0,FogEnd=100000}}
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
  if p.sign then local s=I.new("SurfaceGui") s.Face=E.NormalId.Front s.PixelsPerStud=20 s.LightInfluence=0 s.SizingMode=E.SurfaceGuiSizingMode.PixelsPerStud
   b.Color=C3.fromHex("#2a1158") local t=I.new("TextLabel") t.Size=r.UDim2.fromScale(1,1) t.BackgroundTransparency=1 t.TextScaled=true t.FontFace=r.Font.new("rbxasset://fonts/families/GothamSSm.json",E.FontWeight.Heavy,E.FontStyle.Normal) t.TextColor3=C3.fromHex("#4fb4ff") t.Text=(p.sign=="star" and "✦") or (p.sign=="word" and "TORONTO WIZARDS") or "W"
   if p.sign=="star" then b.Transparency=1 t.TextColor3=C3.fromHex("#fff3c4") end
   t.Parent=s s.Parent=b
   -- the side that looks at the field (or, for stars on the towers, outward)
   local lz=V3.new(p.R[3],p.R[6],p.R[9]) local toField=V3.new(-p.pos[1],0,-p.pos[3]) local f=lz:Dot(toField)>0 if p.sign=="star" then f=true end s.Face=f and E.NormalId.Back or E.NormalId.Front end
  n+=1 end
 -- the ground outside, as the normal arena's HaloShell brings its own
 for _,q in {{0,-580,1800,820},{0,580,1800,820},{-550,0,700,360},{550,0,700,360}} do local b=I.new("Part") b.Name="Ground" b.Anchored=true b.Size=V3.new(q[3],2,q[4]) b.CFrame=CF.new(q[1]+X,55.5+Y,q[2]+Z) b.Color=C3.fromHex(d.env.ground) b.Material=E.Material[d.env.gm] b.Parent=folder(halo,"Ground") end
 -- a night sky of its own: a painted dome, so the field can keep daytime light and stay easy to see
 if d.env.stars>0 then local sky=folder(halo,"Sky") local RD,B=930,34 local hor,mid,top=C3.fromHex(d.env.hor),C3.fromHex(d.env.mid),C3.fromHex(d.env.top)
  local function P(az,el,rr) return V3.new(math.cos(az)*math.cos(el)*rr,math.sin(el)*rr,math.sin(az)*math.cos(el)*rr) end
  local O=V3.new(X,Y+40,Z) local function piece(pos,size,col) local p=I.new("Part") p.Anchored=true p.CanCollide=false p.CanQuery=false p.CanTouch=false p.CastShadow=false p.Material=E.Material.Neon p.Color=col p.Size=size p.CFrame=CF.lookAt(O+pos,O) p.Name="Sky" p.Parent=sky return p end
  for j=0,B-1 do local e=(j+.5)/B*math.pi/2 local t=j/(B-1) local c=t<.4 and hor:Lerp(mid,t/.4) or mid:Lerp(top,(t-.4)/.6) c=C3.new(c.R*.62,c.G*.62,c.B*.62) local lo=math.max(0,j/B*math.pi/2-.02)
   local N=math.max(8,math.ceil(36*math.cos(lo))) for i=0,N-1 do piece(P(i/N*2*math.pi,e,RD),V3.new(2*RD*math.cos(lo)*math.tan(math.pi/N)+6,RD*math.pi/2/B+10,2),c) end end
  for _=1,170 do local q=1.6+math.random()*2.6 piece(P(math.random()*2*math.pi,math.asin(.12+math.random()*.86),880),V3.new(q,q,.4),C3.fromHex("#fff4dc")) end end
 local lf=folder(halo,"LightLines") for _,l in d.env.stars>=1 and {} or d.lights do -- (the painted-sky arenas are lit evenly: lamps showed a hard edge where their range ended)
  local b=I.new("Part") b.Name="Lamp" b.Anchored=true b.Transparency=1 b.CanCollide=false b.CanQuery=false b.CanTouch=false b.Size=V3.new(1,1,1) b.CFrame=CF.new(l.p[1]+X,l.p[2]+Y,l.p[3]+Z) local q=I.new("PointLight") q.Range=60 q.Brightness=math.min(3,l.i*2) q.Color=C3.fromHex(l.c) q.Shadows=false q.Parent=b b.Parent=lf end
 root:SetAttribute("WallColor",C3.fromHex(d.colors.wall)) for k,v in LOOK[code] or {} do root:SetAttribute(k,v) end
 root.Parent=store print(key,n,"parts")
end
store.Parent=SS
local m=I.new("ModuleScript") m.Name="HomeArenas" m.Source=fs.readFile("/tmp/ar/rbx/HomeArenas.luau") m.Parent=SSS
local c=I.new("LocalScript") c.Name="HomeArenaLook" c.Source=fs.readFile("/tmp/ar/rbx/HomeArenaLook.client.luau") c.Parent=g.StarterPlayer.StarterPlayerScripts
fs.writeFile(a[2],r.serializePlace(g)) print("written")
