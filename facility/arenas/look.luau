local fs=require("@lune/fs") local luau=require("@lune/luau")
local function signal() local f={} return {Connect=function(_,g) table.insert(f,g) end,fire=function() for _,g in f do g() end end} end
local cs,ha=signal(),signal() local v={ClockTime=14,Brightness=3.1,Ambient="a",OutdoorAmbient="o",FogColor="f",FogStart=0,FogEnd=1}
local L=setmetatable({GetPropertyChangedSignal=function() return cs end},{__index=v,__newindex=function(_,k,x) v[k]=x if k=="ClockTime" then cs.fire() end end})
local at={} local ws={GetAttribute=function(_,k) return at[k] end,GetAttributeChangedSignal=function() return ha end}
luau.load(fs.readFile("HomeArenaLook.client.luau"),{environment={game={GetService=function() return L end},workspace=ws,ipairs=ipairs,task={defer=function(f) f() end}},injectGlobals=false})()
at={HomeArena="T",ArenaClockTime=0,ArenaBrightness=1.9} ha.fire() assert(v.ClockTime==0 and v.Brightness==1.9) L.ClockTime=22 assert(v.ClockTime==0) at={} ha.fire() assert(v.ClockTime==14 and v.Brightness==3.1 and v.FogEnd==1) L.ClockTime=22 assert(v.ClockTime==22) print("look ok")
