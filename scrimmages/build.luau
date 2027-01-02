-- lune run build.luau <arena source folder> <out folder> [LeagueSetup.luau and Client.luau that scheduled-games/build.luau wrote]
-- Patched copies for the tests, and install.lua for Studio. With the third folder it goes on top of scheduled games.
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local process = require("@lune/process")
local PARTS = {require("./one"), require("./clipboard")}
local src, out, on = process.args[1], process.args[2], process.args[3]
local S = src .. "/ServerScriptService/"
local files = {LeagueSetup = S .. "LeagueSetup.server.luau", Main = S .. "GameDirector/Main.server.luau", LeagueClipboard = S .. "LeagueClipboard.server.luau", Client = src .. "/StarterGui/LeagueSetupUI/Client.client.luau", ClipboardUI = src .. "/StarterGui/ClipboardUI/Client.client.luau"}
if on then files.LeagueSetup, files.Client = on .. "/LeagueSetup.luau", on .. "/Client.luau" end
for name, path in files do
	local s = fs.readFile(path):gsub("\r\n", "\n")
	for _, P in PARTS do
		for _, p in P[name] or {} do
			local i, j = s:find(p[1], 1, true)
			assert(i, name .. " missing: " .. p[1])
			assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
			s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
		end
	end
	luau.compile(s)
	fs.writeFile(out .. "/" .. name .. ".luau", s)
end
local text = fs.readFile("install.template.luau")
for i, n in {"one", "clipboard"} do
	local p = fs.readFile(n .. ".luau")
	text = text:gsub("%-%-PART" .. i .. "%-%-", function() return p end)
end
luau.compile(text)
fs.writeFile(out .. "/install.lua", text)
print("ok")
