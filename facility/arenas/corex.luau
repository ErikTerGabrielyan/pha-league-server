local fs=require("@lune/fs") local r=require("@lune/roblox") local serde=require("@lune/serde")
local g=r.deserializePlace(fs.readFile("Team Facility 5.rbxl"))
local function P(i,k) local o,v=pcall(function() return i[k] end) if o then return v end return nil end
local out={}
local function add(c,grp) local cf={c.CFrame:GetComponents()} local col=P(c,"Color")
 local ms=c:FindFirstChildWhichIsA("SpecialMesh") 
 table.insert(out,{g=grp,n=c.Name,c=c.ClassName,s={c.Size.X,c.Size.Y,c.Size.Z},cf=cf,sh=tostring(P(c,"Shape")),col=col and {col.R,col.G,col.B} or {0.64,0.64,0.65},m=tostring(P(c,"Material")),t=P(c,"Transparency") or 0,refl=P(c,"Reflectance") or 0,mesh=ms and tostring(P(ms,"MeshType"))}) end
local W=g:GetService("Workspace") local S=W.Main.Stadium
local function all(m,grp) for _,c in m:GetDescendants() do if c:IsA("BasePart") and (P(c,"Transparency") or 0)<1 then add(c,grp) end end end
for _,c in S:GetChildren() do if c:IsA("BasePart") and (P(c,"Transparency") or 0)<1 then add(c,"field") end end
all(S.StadiumMidLine,"mid") all(S.StadiumColours,"colours") all(S.TeamBench_Home,"benchH") all(S.TeamBench_Away,"benchA") all(S.Videoboards,"vb") all(S.LowerBowl.RibbonBoard,"ribbon") all(S.LowerBowl.FrontRailing,"rail") all(W.Posts,"posts") add(W.HomeLine,"lineH") add(W.AwayLine,"lineA") add(W.ShotclockParts.ScoreboardRed,"clock") add(W.ShotclockParts.ScoreboardBlue,"clock")
fs.writeFile("core.json",serde.encode("json",out)) print(#out)
for _,v in {"Home","Away"} do for _,c in S.Videoboards[v]:GetDescendants() do if c:IsA("BasePart") then print(v,c.Name,c.Size,c.CFrame.X,c.CFrame.Y,c.CFrame.Z) end end end
for _,c in g:GetDescendants() do if c.Name=="Franchises" and c:IsA("LuaSourceContainer") then fs.writeFile("Franchises.luau",P(c,"Source")) end end
-- shapes of seats
local s=S.LowerBowl.SideLow:GetChildren() print(s[1].ClassName,s[1].Name,#s) for i=1,6 do local c=s[i] print(c.Name,c.ClassName,c:IsA("BasePart") and c.Size, #c:GetChildren()) end
local n={} for _,c in S:GetDescendants() do if c:IsA("Seat") or c:IsA("Light") or c:IsA("SurfaceGui") or c:IsA("Decal") or c:IsA("Texture") then n[c.ClassName]=(n[c.ClassName] or 0)+1 end end for k,v in n do print(k,v) end
