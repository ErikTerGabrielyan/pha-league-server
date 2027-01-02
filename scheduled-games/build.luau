-- lune run build.luau <arena source folder> <out folder>: patched copies for the tests, and install.lua for Studio
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local process = require("@lune/process")
local P = require("./patches")
local src, out = process.args[1], process.args[2]
local files = {LeagueSetup = "ServerScriptService/LeagueSetup.server.luau", Client = "StarterGui/LeagueSetupUI/Client.client.luau"}
for name, list in P do
	local s = fs.readFile(src .. "/" .. files[name]):gsub("\r\n", "\n")
	for _, p in list do
		local i, j = s:find(p[1], 1, true)
		assert(i, name .. " missing: " .. p[1])
		assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
		s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
	end
	luau.compile(s)
	fs.writeFile(out .. "/" .. name .. ".luau", s)
end
local text = {}
local function add(name, path)
	local s = fs.readFile(path)
	luau.compile(s)
	assert(not s:find("]====]", 1, true), path)
	table.insert(text, name .. " = [====[\n" .. s .. "]====]")
end
add("Module", "ScheduledGames.luau")
add("Banner", "ScheduleBanner.client.luau")
add("Report", "../facility/roblox/ArenaReport.server.luau")
add("Link", "../facility/roblox/VenueLink.luau")
local patches = fs.readFile("patches.luau")
local install = fs.readFile("install.template.luau"):gsub("%-%-PATCHES%-%-", function() return patches end):gsub("%-%-SOURCES%-%-", function() return table.concat(text, ",\n") end)
luau.compile(install)
fs.writeFile(out .. "/install.lua", install)
print("ok")
