-- Turns an up-to-date COPY of the league arena into the "Team Facility" place. Run once, in Edit, in that copy.
-- It refuses to run in the real league server or the public server.
if game.PlaceId == 81668714713302 or game.PlaceId == 96699571540327 then error("This is the real place. Save a copy and run it there.") end
if workspace:GetAttribute("TeamFacility") then return "already installed" end
local SSS, SG = game:GetService("ServerScriptService"), game:GetService("StarterGui")
local SRC = {--SOURCES--}

local function swap(m, list) -- each text has to be there exactly once, so a changed script is never half patched
	local s = m.Source
	for _, p in ipairs(list) do
		local i, j = string.find(s, p[1], 1, true)
		assert(i, m.Name .. " missing: " .. p[1])
		assert(not string.find(s, p[1], j + 1, true), m.Name .. " twice: " .. p[1])
		s = string.sub(s, 1, i - 1) .. p[2] .. string.sub(s, j + 1)
	end
	return function() m.Source = s end
end
local adonis = assert(workspace:FindFirstChild("Adonis_Loader"), "Adonis_Loader isn't in Workspace").Config
local write = {
	-- the team gets the whole League Setup panel; a rival team's owner doesn't
	swap(SSS.LeagueSetup, {
		{'local function isAdmin(p) return teamOf(p) == "Refs" or rankOf(p) >= OWNER_RANK end', 'local function isAdmin(p) return teamOf(p) == "Refs" or p:GetAttribute("FacilityAdmin") == true end -- (team facility) set by ServerScriptService.Facility'},
		{'local SEASONS = {"Test Season", "Scrimmage"}', 'local SEASONS = {"Scrimmage"}'},
		{'if not STUDIO_TEST and not (cb and cb:GetAttribute(side .. "LineupFull")) then', 'if false then --[[ (team facility) a scrimmage can start without a full clipboard ]]'},
		{'		if teamOf(p) == "Refs" then\n			if not ok then return {ok = false, err = why} end', '		if acc == "admin" then -- (team facility) anyone on the team can start it\n			if not ok then return {ok = false, err = why} end'},
		{'beginCountdown(p.Name .. " (ref)")', 'beginCountdown(p.Name)'},
		{'if STUDIO_TEST or teamOf(p) == "Refs" or managerSide(p) or (d.scrimmage and acc == "admin") then', 'if acc == "admin" or managerSide(p) then'},
	}),
	swap(SG.LeagueSetupUI.Client, {
		{'local imRef = teamOf(player) == "Refs"', 'local imRef = access == "admin" -- (team facility) anyone on the team can press it'},
		{'((#refs > 0) and ("A ref (" .. table.concat(refs, ", ") .. ") or both Team Managers") or "Both Team Managers")\n			.. " press START GAME.  Managers "', '"Put players on Home and Away, then press START GAME. Nothing here counts.  Managers "'},
	}),
	swap(SSS.LeagueClipboard, {{'if STUDIO_TEST and not folder:GetAttribute(side .. "LineupFull") then benchIt = false end', 'if not folder:GetAttribute(side .. "LineupFull") then benchIt = false end -- (team facility) everyone plays unless the clipboard is full'}}),
	-- a player's settings load a moment after they arrive, and never do in Studio: keep the circle's size until then
	swap(game:GetService("StarterPack").circleMovement, {{'		local setting = http:JSONDecode(', '		if game.ReplicatedStorage.PlayerData[player.UserId].Settings.Value == "" then return end\n		local setting = http:JSONDecode('}}),
	-- commands here are temporary: nothing is saved, and the arena's saved admins and bans aren't touched
	swap(adonis.Settings, {
		{'settings.DataStore = "Adonis_1"', 'settings.DataStore = "Adonis_Facility"'},
		{'settings.DataStoreEnabled = true', 'settings.DataStoreEnabled = false'},
		{'settings.SaveAdmins = true', 'settings.SaveAdmins = false'},
	}),
}
-- everything checked out, so now change the place
for _, fn in ipairs(write) do fn() end
local gone = {}
local function drop(o) if o then table.insert(gone, o.Name) o:Destroy() end end
for _, n in ipairs({"LeagueResultsReporter", "LeagueServerLink", "LiveCoverage", "ArenaReport", "PVEye"}) do drop(SSS:FindFirstChild(n)) end
-- Scripts that send things outside Roblox: reports to a Discord address that is blank, a recorder of everyone's key
-- presses for the same, and a look-up of where the server is. None is needed here, and requests are on in this place.
for _, n in ipairs({"ExploitWebhook", "keylogs", "hitboxManager"}) do drop(SSS["Anti Exploit"]:FindFirstChild(n)) end
for _, n in ipairs({"Stats_Manager", "Location_Manager"}) do drop(SSS.Managers:FindFirstChild(n)) end
for _, n in ipairs({"Logger", "ScoreBoard"}) do drop(game:GetService("StarterPack"):FindFirstChild(n)) end
game:GetService("HttpService").HttpEnabled = true -- the league server says whose facility this is
for _, o in ipairs(workspace:GetChildren()) do -- the door check by group rank: the league server decides who comes in here
	if o:IsA("Script") and string.find(o.Source, "Your group role must be", 1, true) then drop(o) end
end
local function make(class, name, source, parent)
	local o = Instance.new(class)
	o.Name = name
	o.Source = source
	o.Parent = parent
	return o
end
local facility = make("Script", "Facility", SRC.Facility, SSS)
make("ModuleScript", "VenueLink", SRC.VenueLink, facility)
make("ModuleScript", "Server-FacilityAdmin", SRC.Admin, adonis.Plugins)
local ui = Instance.new("ScreenGui")
ui.Name, ui.ResetOnSpawn, ui.DisplayOrder = "FacilityUI", false, 6
ui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling -- a new ScreenGui is Global, which hides the panel's contents behind it
ui.Parent = SG
make("LocalScript", "Client", SRC.UI, ui)
workspace:SetAttribute("TeamFacility", true)
return "installed. Taken out: " .. table.concat(gone, ", ")
