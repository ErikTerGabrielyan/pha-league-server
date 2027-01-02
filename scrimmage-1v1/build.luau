-- lune run build.luau <arena source folder> <out folder> [LeagueSetup.luau and Client.luau that scheduled-games/build.luau wrote]
-- Patched copies for the tests, and install.lua for Studio. With the third folder it goes on top of scheduled games.
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local process = require("@lune/process")
local P = require("./patches")
local src, out, on = process.args[1], process.args[2], process.args[3]
local files = {LeagueSetup = src .. "/ServerScriptService/LeagueSetup.server.luau", Main = src .. "/ServerScriptService/GameDirector/Main.server.luau", Client = src .. "/StarterGui/LeagueSetupUI/Client.client.luau"}
if on then files.LeagueSetup, files.Client = on .. "/LeagueSetup.luau", on .. "/Client.luau" end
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
local install = [[
-- Adds a 1v1 size without goalkeepers to the SCRIMMAGE tab, in a TEST COPY of the League Server. Run once in Studio's Edit
-- mode (command bar), with or without scheduled games installed. It checks everything first and changes nothing if a script
-- isn't what it expects. Originals go in ServerStorage.GameDirectorBackups.
local LIVE = {[81668714713302] = true}
assert(not LIVE[game.PlaceId], "this is the live League Server: not here")
local TAG = "_before_1v1_2027-01-02"
local SSS, SS, SG = game:GetService("ServerScriptService"), game:GetService("ServerStorage"), game:GetService("StarterGui")
local P = (function()
]] .. fs.readFile("patches.luau") .. [[

end)()
local where = {LeagueSetup = SSS.LeagueSetup, Main = SSS.GameDirector.Main, Client = SG.LeagueSetupUI.Client}
assert(not where.LeagueSetup.Source:find("scrimSide", 1, true), "already installed")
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
	b.Enabled = false
	b.Parent = store
	where[name].Source = s
end
return "installed: 1v1 scrimmage"
]]
luau.compile(install)
fs.writeFile(out .. "/install.lua", install)
print("ok")
