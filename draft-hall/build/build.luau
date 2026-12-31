-- Packs everything into files Studio can open. Run from the draft-hall folder: lune run build/build.luau [output folder]
--   FBL Draft Hall.rbxl   a complete place: open it and press Play
--   FBL Draft Hall.rbxm   the same three pieces, for dropping into another place
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local luau = require("@lune/luau")
local Instance, Enum, Color3 = roblox.Instance, roblox.Enum, roblox.Color3
local buildHall = require("./hall")

local out = process.args[1] or "dist"
fs.writeDir(out)

local function source(path: string): string
	local s = fs.readFile(path)
	local ok, err = pcall(luau.compile, s)
	if not ok then
		error(`{path}: {err}`, 0)
	end
	return s
end
local function script(class: string, name: string, path: string, parent)
	local s = Instance.new(class)
	s.Name = name
	s.Source = source(path)
	s.Parent = parent
	return s
end
local function modules(dir: string, parent)
	for _, file in fs.readDir(dir) do
		local name = file:match("^([^.]+)%.luau$")
		if name then
			script("ModuleScript", name, `{dir}/{file}`, parent)
		end
	end
end

local function pieces()
	local shared = Instance.new("Folder")
	shared.Name = "DraftHall"
	modules("src/shared", shared)
	local scenes = Instance.new("Folder")
	scenes.Name = "Scenes"
	scenes.Parent = shared
	modules("src/shared/Scenes", scenes)
	local remotes = Instance.new("Folder")
	remotes.Name = "Remotes"
	remotes.Parent = shared
	for class, name in { RemoteEvent = "State", RemoteFunction = "Action", UnreliableRemoteEvent = "Hand" } do
		local r = Instance.new(class)
		r.Name = name
		r.Parent = remotes
	end
	-- Runs from ReplicatedStorage, so the whole client side stays in one folder.
	script("Script", "Client", "src/client/Client.client.luau", shared).RunContext = Enum.RunContext.Client

	local server = Instance.new("Folder")
	server.Name = "DraftHall"
	modules("src/server", server)
	script("Script", "Main", "src/server/Main.server.luau", server)
	local data = Instance.new("Folder")
	data.Name = "Data"
	data.Parent = server
	modules("src/server/Data", data)
	return shared, server
end

local shared, server = pieces()
local hall, seats, lotterySet = buildHall(12)
lotterySet.Parent = shared
fs.writeFile(`{out}/FBL Draft Hall.rbxm`, roblox.serializeModel((function()
	-- Told apart by name, since all three are called DraftHall.
	hall.Name, shared.Name, server.Name = "DraftHall (Workspace)", "DraftHall (ReplicatedStorage)", "DraftHall (ServerScriptService)"
	return { hall, shared, server }
end)()))
hall.Name, shared.Name, server.Name = "DraftHall", "DraftHall", "DraftHall"

local game = Instance.new("DataModel")
hall.Parent = game:GetService("Workspace")
shared.Parent = game:GetService("ReplicatedStorage")
server.Parent = game:GetService("ServerScriptService")
local workspace = game:GetService("Workspace")
workspace.StreamingEnabled = false -- the whole hall is one room; everything is always in view
game:GetService("Players").CharacterAutoLoads = true
game:GetService("HttpService").HttpEnabled = true
local L = game:GetService("Lighting")
L.ClockTime = 0
L.Brightness = 1
L.Ambient = Color3.fromRGB(192, 190, 185)
L.OutdoorAmbient = Color3.fromRGB(192, 190, 185)
L.EnvironmentDiffuseScale = 0.2
L.EnvironmentSpecularScale = 0.4
L.GlobalShadows = true
L.Technology = Enum.Technology.Future
local bloom = Instance.new("BloomEffect")
bloom.Intensity, bloom.Size, bloom.Threshold = 0.12, 14, 2
bloom.Parent = L
fs.writeFile(`{out}/FBL Draft Hall.rbxl`, roblox.serializePlace(game))
print(`built {#hall:GetDescendants()} hall pieces, {seats} seats, into {out}`)
