local fs=require("@lune/fs") local r=require("@lune/roblox") local luau=require("@lune/luau") local a=require("@lune/process").args
local g=r.deserializePlace(fs.readFile(a[1])) local W=g:GetService("Workspace")
local ws=setmetatable({},{__index=function(_,k) if k=="WaitForChild" then return function(_,n) return assert(W:FindFirstChild(n),n) end end if k=="SetAttribute" then return function(_,n,v) if v~=nil then W:SetAttribute(n,v) end end end return W[k] end})
local fakeI={new=r.Instance.new}
-- WaitForChild doesn't exist here: same as FindFirstChild
r.implementMethod("Instance","WaitForChild",function(s,n) return assert(s:FindFirstChild(n),n) end)
local src=g:GetService("ServerScriptService").HomeArenas.Source
local M=luau.load(src,{environment={game=g,workspace=ws,Instance=fakeI,Enum=r.Enum,ipairs=ipairs,pairs=pairs,table=table,string=string,math=math,tostring=tostring,setmetatable=setmetatable},injectGlobals=false})()
local function snap() local t={} for _,c in W:GetDescendants() do local k=c:GetFullName()..c.ClassName if c:IsA("BasePart") then k..=tostring(c.CFrame)..tostring(c.Size)..tostring(c.Color) end t[k]=(t[k] or 0)+1 end return t end
local function cmp(x,y) local n=0 for k,v in x do if y[k]~=v then n+=1 if n<4 then print("  differs",k) end end end return n end
local function core() local S=W.Main.Stadium local t={} local function add(i) for _,c in i:GetDescendants() do if c:IsA("BasePart") then t[c:GetFullName()..tostring(c.CFrame)..tostring(c.Size)..tostring(c.CanCollide)..tostring(c.Material)]=(t[c:GetFullName()] or 0)+1 end end end
 for _,n in {"StadiumMidLine","StadiumColours","TeamBench_Home","TeamBench_Away","Videoboards","FieldInvisibleWalls"} do add(S[n]) end add(S.LowerBowl.FanBarrier) add(S.LowerBowl.RibbonBoard) add(S.LowerBowl.FrontRailing) for _,n in {"Posts","Detectors","ShotclockParts","ladderBlocks"} do add(W[n]) end add(W.Main.Spawns) for _,c in S:GetChildren() do if c:IsA("BasePart") then t["S"..c.ClassName..tostring(c.CFrame)..tostring(c.Size)..tostring(c.CanCollide)..tostring(c.Material)]=1 end end return t end
local s0,c0=snap(),core() print("load",M.load(a[2],a[3])) do local n,l=0,0 for _,g in W.Main.Stadium:GetDescendants() do if g.Name=="TeamLogo" then n+=1 end if g.Name=="TeamLetter" and g.Visible then l+=1 end end print("logo spots",n,"showing a letter instead",l) end local c1=core() print("core changed by the swap:",cmp(c0,c1),cmp(c1,c0))
local vis,all=0,0 for _,c in W.Main:GetDescendants() do if c:IsA("BasePart") then all+=1 end end print("parts in Main now",all)
-- nothing of the arena may be solid inside the playing space, goals or team boxes included
local X,Y,Z=-262.8,821.4,114.5 local bad,solid=0,{}
local function roots() local S=W.Main.Stadium local L={} for _,i in {S.HaloShell,S.LowerBowl.HomeArenaBowl} do for _,c in i:GetDescendants() do if c:IsA("BasePart") then table.insert(L,c) end end end return L end
for _,c in roots() do local q={c.CFrame:GetComponents()} local s=c.Size local e={} for k=0,2 do e[k+1]=(math.abs(q[4+k*3])*s.X+math.abs(q[5+k*3])*s.Y+math.abs(q[6+k*3])*s.Z)/2 end local p={q[1]-X,q[2]-Y,q[3]-Z}
 if c.CanCollide then table.insert(solid,{p,e,c}) local function hit(x0,x1,y0,y1,z0,z1) return p[1]+e[1]>x0 and p[1]-e[1]<x1 and p[2]+e[2]>y0 and p[2]-e[2]<y1 and p[3]+e[3]>z0 and p[3]-e[3]<z1 end
  if hit(-119.5,119.5,-1,101,-93.5,93.5) or hit(-142,142,-1,14,-11,11) or hit(-152,-121,22,60,-32,32) or hit(121,152,22,60,-32,32) then bad+=1 if bad<12 then print("  solid in play",c.Name,c.Size,p[1],p[2],p[3]) end end
 elseif c.CanQuery or c.CanTouch then bad+=1 end end 
local seen={} local low=1e9 for _,c in roots() do if c.Name=="WallSkin" or c.Transparency>=1 then continue end local q={c.CFrame:GetComponents()} local s=c.Size local e={} for k=0,2 do e[k+1]=(math.abs(q[4+k*3])*s.X+math.abs(q[5+k*3])*s.Y+math.abs(q[6+k*3])*s.Z)/2 end local p={q[1]-X,q[2]-Y,q[3]-Z}
 if math.abs(p[1])-e[1]<119.8 and math.abs(p[3])-e[3]<93.8 then low=math.min(low,p[2]-e[2]) if p[2]-e[2]<102 and p[2]+e[2]>-0.5 then seen[c.Name]=(seen[c.Name] or 0)+1 end end
 -- and nothing rising out of the wall tops or the ribbon and railing on them
 if c.CanCollide and ((math.abs(p[1])-e[1]<119.9 and math.abs(p[3])-e[3]<95.4) or (math.abs(p[1])-e[1]<121.4 and math.abs(p[3])-e[3]<94)) and p[2]+e[2]>0 and p[2]-e[2]<102 then seen["edge "..c.Name]=(seen["edge "..c.Name] or 0)+1 end end
print("lowest thing hanging over the field",low) for k,v in seen do print("  visible inside",k,v) end
for _,c in W.Main.Stadium.LowerBowl.HomeArenaBowl.WallSkin:GetChildren() do local z,x=math.abs(c.CFrame.Z-Z)-c.Size.Z/2,math.abs(c.CFrame.X-X)-c.Size.X/2 if z<93.9 and x<119.85 then print("  skin off the wall",z,x) end end
print("solid in play:",bad,"solid parts",#solid)
for _,s in W.Main.Spawns:GetChildren() do local x,y,z=s.CFrame.X-X,s.CFrame.Y-Y,s.CFrame.Z-Z local best,block=-1e9,0 for _,q in solid do local p,e=q[1],q[2] if math.abs(p[1]-x)<e[1] and math.abs(p[3]-z)<e[3] then local top=p[2]+e[2] if top<=y+.6 then best=math.max(best,top) end if p[2]-e[2]<y+6 and top>y+1 then block+=1 end end end print(s.Name,string.format("spawn y %.1f, floor under it %.1f, blocked by %d",y,best,block)) end
M.unload() print("after unload, different:",cmp(s0,snap()),cmp(snap(),s0))
