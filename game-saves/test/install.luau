-- lune run test/install.luau <arena source folder> <build output>: runs the real install.lua on a copy of the arena's scripts
local process = require("@lune/process")
local M = require("./roblox")
local S, OUT = process.args[1] .. "/ServerScriptService/", process.args[2]
local files = {}
for _, n in {"GameDirector/Main.server.luau", "LeagueClipboard.server.luau"} do files[n] = M.read(S .. n) end
local install, want = M.read(OUT .. "/install.lua"), {Main = M.read(OUT .. "/Main.luau"), LeagueClipboard = M.read(OUT .. "/LeagueClipboard.luau"), GameSaves = M.read("GameSaves.luau")}
local function place(id, broken)
	local sv = M.server({jobId = "edit", placeId = id, quiet = "."})
	local SSS = sv.service("ServerScriptService")
	local GD = M.new("Folder", "GameDirector", SSS)
	M.new("Script", "Main", GD, {Source = broken and "print('something else')" or files["GameDirector/Main.server.luau"], Enabled = true})
	M.new("Script", "LeagueClipboard", SSS, {Source = files["LeagueClipboard.server.luau"], Enabled = true})
	sv.exec(M.new("Script", "install", nil, {Source = install}))
	return sv, GD, SSS
end
local sv, GD, SSS = place(5)
assert(#sv.errors == 0, sv.errors[1])
assert(GD.Main.Source == want.Main and SSS.LeagueClipboard.Source == want.LeagueClipboard, "patched source differs")
assert(GD.GameSaves.Source == want.GameSaves, "GameSaves differs")
local b = sv.service("ServerStorage").GameDirectorBackups
assert(b["Main_before_GameSaves_2027-01-01"].Source == files["GameDirector/Main.server.luau"] and b["Main_before_GameSaves_2027-01-01"].Enabled == false, "backup")
print("-- the next errors are wanted: the live place, and a script it doesn't know")
for _, x in {{81668714713302, false}, {5, true}} do
	local s2, g2, ss2 = place(x[1], x[2])
	assert(#s2.errors == 1 and not g2:FindFirstChild("GameSaves") and ss2.LeagueClipboard.Source == files["LeagueClipboard.server.luau"], "must change nothing")
end
print("install ok")
