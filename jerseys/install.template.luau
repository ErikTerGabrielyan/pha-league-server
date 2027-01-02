-- League jerseys follow the schedule, in a TEST COPY of the League Server (v187 or later: it needs scheduled games).
-- Run once in Studio's Edit mode (command bar). It checks everything first and changes nothing if a script isn't what it
-- expects. It doesn't touch ScheduleBannerUI or Workspace.JerseyCommands. Originals go in ServerStorage.GameDirectorBackups.
assert(game.PlaceId ~= 81668714713302, "this is the live League Server: not here")
local TAG = "_before_Jerseys_2027-01-02"
local SSS, SS, SG = game:GetService("ServerScriptService"), game:GetService("ServerStorage"), game:GetService("StarterGui")
local P = (function()
--RULES--
end)()
local setup = SSS.LeagueSetup
local where = {LeagueSetup = setup, ScheduledGames = assert(setup:FindFirstChild("ScheduledGames"), "scheduled games aren't in this copy"), Main = SSS.GameDirector.Main, TeamManager = SSS.GameDirector.TeamManager, Client = SG.LeagueSetupUI.Client}
if setup.Source:find("guardPlayer", 1, true) then return "already installed" end
assert(not setup.Source:find("JERSEY_STYLE", 1, true), "the first jerseys-install.lua is in this copy: start from a copy without it")
local new = {}
for name, list in P do
	local s = where[name].Source:gsub("\r\n", "\n")
	for _, p in list do
		local i, j = s:find(p[1], 1, true)
		assert(i, name .. " missing: " .. p[1])
		assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
		s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
	end
	new[name] = s
end
local store = SS:FindFirstChild("GameDirectorBackups") or Instance.new("Folder")
store.Name = "GameDirectorBackups"
store.Parent = SS
for name, s in new do
	local b = where[name]:Clone()
	b.Name = (name == "Client" and "LeagueSetupUI" or name) .. TAG
	if b:IsA("BaseScript") then b.Enabled = false end
	b.Parent = store
	where[name].Source = s
end
return "installed: jerseys"
