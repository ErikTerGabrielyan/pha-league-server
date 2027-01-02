-- lune run test/install.luau <arena source folder> <build output>: runs the real install.lua on a copy of the arena's scripts
local process = require("@lune/process")
local M = require("../../game-saves/test/roblox")
local SRC, OUT = process.args[1], process.args[2]
local setup, client = M.read(SRC .. "/ServerScriptService/LeagueSetup.server.luau"), M.read(SRC .. "/StarterGui/LeagueSetupUI/Client.client.luau")
local install, newSetup, newClient, module = M.read(OUT .. "/install.lua"), M.read(OUT .. "/LeagueSetup.luau"), M.read(OUT .. "/Client.luau"), M.read("ScheduledGames.luau")
local function place(id, source)
	local sv = M.server({jobId = "edit", placeId = id, quiet = "."})
	local SSS, SG = sv.service("ServerScriptService"), sv.service("StarterGui")
	M.new("Script", "LeagueSetup", SSS, {Source = setup, Enabled = true})
	M.new("LocalScript", "Client", M.new("ScreenGui", "LeagueSetupUI", SG), {Source = source or client, Enabled = true})
	sv.exec(M.new("Script", "install", nil, {Source = install}))
	return sv, SSS, SG
end
local sv, SSS, SG = place(5)
assert(#sv.errors == 0, sv.errors[1])
assert(SSS.LeagueSetup.Source == newSetup and SG.LeagueSetupUI.Client.Source == newClient, "patched source differs")
assert(SSS.LeagueSetup.ScheduledGames.Source == module and SG.ScheduleBannerUI.Client and SSS.ArenaReport.VenueLink, "new scripts")
assert(sv.service("ServerStorage").GameDirectorBackups["LeagueSetup_before_ScheduledGames_2027-01-02"].Source == setup, "backup")
SSS.LeagueSetup.ScheduledGames.Source, SG.ScheduleBannerUI.Client.Source = "return 1", "return 2"
sv.exec(M.new("Script", "install", nil, {Source = install}))
assert(#sv.errors == 0 and SSS.LeagueSetup.ScheduledGames.Source == module and SG.ScheduleBannerUI.Client.Source == M.read("ScheduleBanner.client.luau") and SSS.LeagueSetup.Source == newSetup, "updating")
print("-- the next errors are wanted: the live place, and a script it doesn't know")
for _, x in {{81668714713302}, {5, "print('something else')"}} do
	local s2, ss2 = place(x[1], x[2])
	assert(#s2.errors == 1 and ss2.LeagueSetup.Source == setup and not ss2:FindFirstChild("ArenaReport"), "must change nothing")
end
print("install ok")
