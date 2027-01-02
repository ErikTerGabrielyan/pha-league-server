-- Adds scheduled games to a TEST COPY of the League Server: the SCHEDULE tab, the headline, each game's own server and the
-- report to the league hub. Run once in Studio's Edit mode (command bar);
-- a copy that already has an earlier version is updated. It checks everything first and changes nothing if
-- a script isn't what it expects. Originals go in ServerStorage.GameDirectorBackups.
local LIVE = {[81668714713302] = true}
assert(not LIVE[game.PlaceId], "this is the live League Server: not here")
local TAG = "_before_ScheduledGames_2027-01-02"
local SSS, SS, SG = game:GetService("ServerScriptService"), game:GetService("ServerStorage"), game:GetService("StarterGui")
local P = (function()
--PATCHES--
end)()
local SRC = {--SOURCES--}
local setup, ui = assert(SSS:FindFirstChild("LeagueSetup"), "LeagueSetup is missing"), assert(SG:FindFirstChild("LeagueSetupUI"), "LeagueSetupUI is missing")
local mod = setup:FindFirstChild("ScheduledGames")
if mod then -- an earlier version is in this copy: only the module and the headline changed since
	local headline = assert(SG:FindFirstChild("ScheduleBannerUI") and SG.ScheduleBannerUI:FindFirstChild("Client"), "ScheduleBannerUI is missing")
	mod.Source, headline.Source = SRC.Module, SRC.Banner
	return "updated: ScheduledGames " .. #SRC.Module .. ", ScheduleBannerUI " .. #SRC.Banner
end
local where = {LeagueSetup = setup, Client = ui.Client}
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
-- everything checked out, so now change the place
local store = SS:FindFirstChild("GameDirectorBackups") or Instance.new("Folder")
store.Name = "GameDirectorBackups"
store.Parent = SS
local function keep(o, name)
	local b = o:Clone()
	b.Name = name .. TAG
	if b:IsA("BaseScript") then b.Enabled = false end
	b.Parent = store
end
local function make(class, name, source, parent)
	local o = Instance.new(class)
	o.Name = name
	o.Source = source
	o.Parent = parent
	return o
end
for name, s in new do
	keep(where[name], name == "Client" and "LeagueSetupUI" or name)
	where[name].Source = s
end
make("ModuleScript", "ScheduledGames", SRC.Module, setup)
local old = SSS:FindFirstChild("ArenaReport") -- (an older one doesn't report a game's own server)
if old then keep(old, "ArenaReport") old:Destroy() end
local report = Instance.new("Script")
report.Name, report.Source = "ArenaReport", SRC.Report
make("ModuleScript", "VenueLink", SRC.Link, report)
report.Parent = SSS
local banner = Instance.new("ScreenGui")
banner.Name, banner.ResetOnSpawn, banner.DisplayOrder = "ScheduleBannerUI", false, 4
banner.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
make("LocalScript", "Client", SRC.Banner, banner)
banner.Parent = SG
return "installed: LeagueSetup " .. #setup.Source .. ", Client " .. #ui.Client.Source .. ", ScheduledGames " .. #SRC.Module .. ", ScheduleBannerUI " .. #SRC.Banner .. ", ArenaReport"
