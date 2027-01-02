-- lune run build.luau <arena source folder> <out folder> <folder scrimmages/build.luau wrote, on top of scheduled games>
-- Patched copies for the tests, and install.lua for Studio.
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local process = require("@lune/process")
local P = require("./rules")
local out, on = process.args[2], process.args[3]
local files = {TeamManager = process.args[1] .. "/ServerScriptService/GameDirector/TeamManager.luau", LeagueSetup = on .. "/LeagueSetup.luau", Main = on .. "/Main.luau", Client = on .. "/Client.luau", ScheduledGames = "../scheduled-games/ScheduledGames.luau"}
for name, list in P do
	local s = fs.readFile(files[name]):gsub("\r\n", "\n")
	for _, p in list do
		local i, j = s:find(p[1], 1, true)
		assert(i, name .. " missing: " .. p[1])
		assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
		s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
	end
	luau.compile(s)
	fs.writeFile(out .. "/" .. name .. ".luau", s)
end
local rules = fs.readFile("rules.luau")
local text = fs.readFile("install.template.luau"):gsub("%-%-RULES%-%-", function() return rules end)
luau.compile(text)
fs.writeFile(out .. "/install.lua", text)
print("ok")
