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

-- The league's admin commands (Adonis), exported from the league server with its admin list. Changed here: it gets its own
-- saved data, and two powers a public place shouldn't have are off.
local function commands()
	local keyFile = "admin/datastore-key.txt"
	if not fs.isFile(keyFile) then
		local key = ""
		for _ = 1, 3 do
			key ..= string.gsub(require("@lune/serde").hash("sha256", `{key}{os.clock()}{math.random()}{math.random()}`), "%W", "")
		end
		fs.writeFile(keyFile, string.sub(key, 1, 64))
		print("made a new data key for the admin commands")
	end
	local adonis
	for _, root in roblox.deserializeModel(fs.readFile("admin/League admin system.rbxm")) do
		adonis = root:FindFirstChild("Adonis_Loader") or adonis
	end
	local settings = adonis.Config.Settings
	local text = settings.Source
	for from, to in {
		["PUT_A_NEW_PRIVATE_KEY_HERE"] = fs.readFile(keyFile),
		["settings.CreatorPowers = true"] = "settings.CreatorPowers = false",
		["settings.CodeExecution = true"] = "settings.CodeExecution = false",
	} do
		local i, j = string.find(text, from, 1, true)
		assert(i and j and not string.find(text, from, j + 1, true), `the admin settings should have this once: {from}`)
		text = string.sub(text, 1, i - 1) .. to .. string.sub(text, j + 1)
	end
	luau.compile(text)
	settings.Source = text
	script("ModuleScript", "Server-DraftHall", "admin/Server-DraftHall.luau", adonis.Config.Plugins)
	adonis.Loader.Dropper.Disabled = false
	return adonis
end

local game = Instance.new("DataModel")
hall.Parent = game:GetService("Workspace")
shared.Parent = game:GetService("ReplicatedStorage")
server.Parent = game:GetService("ServerScriptService")
commands().Parent = game:GetService("ServerScriptService")
local workspace = game:GetService("Workspace")
workspace.StreamingEnabled = false -- the whole hall is one room; everything is always in view
game:GetService("Players").CharacterAutoLoads = true
game:GetService("HttpService").HttpEnabled = true
-- Without this Roblox falls back to the old chat, which is gone, and nobody can type or use the admin commands.
game:GetService("TextChatService").ChatVersion = Enum.ChatVersion.TextChatService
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
fs.writeFile(`{out}/FBL Draft Hall.rbxlx`, roblox.serializePlace(game, true)) -- the same place, for uploading with a key
print(`built {#hall:GetDescendants()} hall pieces, {seats} seats, into {out}`)
