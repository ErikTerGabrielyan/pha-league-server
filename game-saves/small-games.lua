-- Lets two people play a league game in a published TEST COPY of the League Server: 1 a side, no full line-ups needed, and anyone can
-- use League Game Setup. These are the rules Studio already has. It only works in the place it's run in, so it does nothing if the
-- scripts are copied to another place. Game restore commands still need the Refs team.
-- Run once in Studio's Edit mode (command bar). Run it again to take it back out.
assert(game.PlaceId ~= 81668714713302 and game.PlaceId ~= 0, "this is the live League Server, or a place that was never published: not here")
local SSS = game:GetService("ServerScriptService")
local OLD = 'game:GetService("RunService"):IsStudio()'
local NEW = "(" .. OLD .. " or game.PlaceId == " .. string.format("%d", game.PlaceId) .. ")"
local function swap(s, a, b)
	local out, n, from = {}, 0, 1
	while true do
		local i, j = s:find(a, from, true)
		if not i then break end
		table.insert(out, s:sub(from, i - 1) .. b)
		n, from = n + 1, j + 1
	end
	return table.concat(out) .. s:sub(from), n
end
local todo = {{SSS.GameDirector.Config, 2}, {SSS.LeagueClipboard, 1}, {SSS.LeagueSetup, 1}}
local on = SSS.LeagueSetup.Source:find(NEW, 1, true) ~= nil
local new = {}
for i, t in ipairs(todo) do
	local s, n = swap(t[1].Source, on and NEW or OLD, on and OLD or NEW)
	assert(n == t[2], t[1].Name .. ": expected " .. t[2] .. " places to change, found " .. n .. ". Nothing was changed.")
	new[i] = s
end
for i, t in ipairs(todo) do t[1].Source = new[i] end
return on and "small games: OFF, everything is back as it was" or "small games: ON in this place only"
