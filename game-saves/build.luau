-- lune run build.luau <arena source folder> <out folder>: patched copies for the tests, and install.lua for Studio
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local process = require("@lune/process")
local P = require("./patches")
local src, out = process.args[1], process.args[2]
local files = {Main = "ServerScriptService/GameDirector/Main.server.luau", LeagueClipboard = "ServerScriptService/LeagueClipboard.server.luau",
	LeagueServerLink = "NOT IN THE PLACE/LeagueServerLink.server.luau"}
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
local saves = fs.readFile("GameSaves.luau")
luau.compile(saves)
local patches = fs.readFile("patches.luau")
assert(not saves:find("]====]", 1, true) and not patches:find("]====]", 1, true))
local install = [[
-- Adds game saves and /restore to a TEST COPY of the League Server. Run once in Studio's Edit mode (command bar).
-- It checks everything first and changes nothing if a script isn't what it expects. Originals go in ServerStorage.GameDirectorBackups.
local LIVE = {[81668714713302] = true}
assert(not LIVE[game.PlaceId], "this is the live League Server: not here")
local TAG = "_before_GameSaves_2027-01-01"
local SSS, SS = game:GetService("ServerScriptService"), game:GetService("ServerStorage")
local GD = SSS.GameDirector
assert(not GD:FindFirstChild("GameSaves"), "already installed")
local P = (function()
]] .. patches .. [[

end)()
local where = {Main = GD:FindFirstChild("Main"), LeagueClipboard = SSS:FindFirstChild("LeagueClipboard"), LeagueServerLink = SSS:FindFirstChild("LeagueServerLink")}
assert(where.Main and where.LeagueClipboard, "Main or LeagueClipboard is missing")
local new = {}
for name, list in P do
	local m = where[name]
	if m then
		local s = m.Source:gsub("\r\n", "\n")
		for _, p in list do
			local i, j = s:find(p[1], 1, true)
			assert(i, name .. " missing: " .. p[1])
			assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
			s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
		end
		new[name] = s
	end
end
local store = SS:FindFirstChild("GameDirectorBackups") or Instance.new("Folder")
store.Name = "GameDirectorBackups"
store.Parent = SS
local done = {}
for name, s in new do
	local m = where[name]
	local b = m:Clone()
	b.Name = name .. TAG
	if b:IsA("BaseScript") then b.Enabled = false end
	b.Parent = store
	m.Source = s
	table.insert(done, name .. " " .. #s)
end
local g = Instance.new("ModuleScript")
g.Name = "GameSaves"
g.Source = [====[
]] .. saves .. [[
]====]
g.Parent = GD
return "installed: GameSaves " .. #g.Source .. ", " .. table.concat(done, ", ")
]]
luau.compile(install)
fs.writeFile(out .. "/install.lua", install)
print("ok")
