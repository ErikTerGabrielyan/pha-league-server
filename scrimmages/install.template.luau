-- Scrimmages, in a TEST COPY of the League Server: a 1v1 size, lineups, subs and the bench on the clipboard, and END / RESTART.
-- Run once in Studio's Edit mode (command bar), with or without scheduled games and the earlier 1v1 installer. It checks
-- everything first and changes nothing if a script isn't what it expects. Originals go in ServerStorage.GameDirectorBackups.
local LIVE = {[81668714713302] = true}
assert(not LIVE[game.PlaceId], "this is the live League Server: not here")
local TAG = "_before_Scrimmages_2027-01-02"
local SSS, SS, SG = game:GetService("ServerScriptService"), game:GetService("ServerStorage"), game:GetService("StarterGui")
local PARTS = {(function()
--PART1--
end)(), (function()
--PART2--
end)()}
local where = {LeagueSetup = SSS.LeagueSetup, Main = SSS.GameDirector.Main, LeagueClipboard = SSS.LeagueClipboard, Client = SG.LeagueSetupUI.Client, ClipboardUI = SG.ClipboardUI.Client}
assert(not where.LeagueClipboard.Source:find("SCRIM_SLOTS", 1, true), "already installed")
if where.LeagueSetup.Source:find("scrimSide", 1, true) then table.remove(PARTS, 1) end -- (the 1v1 installer ran before)
local new = {}
for name, script_ in where do
	local s = script_.Source:gsub("\r\n", "\n")
	for _, P in PARTS do
		for _, p in P[name] or {} do
			local i, j = s:find(p[1], 1, true)
			assert(i, name .. " missing: " .. p[1])
			assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
			s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
		end
	end
	new[name] = s
end
local store = SS:FindFirstChild("GameDirectorBackups") or Instance.new("Folder")
store.Name = "GameDirectorBackups"
store.Parent = SS
for name, s in new do
	local b = where[name]:Clone()
	b.Name = (name == "Client" and "LeagueSetupUI" or name) .. TAG
	b.Enabled = false
	b.Parent = store
	where[name].Source = s
end
return "installed: scrimmages"
