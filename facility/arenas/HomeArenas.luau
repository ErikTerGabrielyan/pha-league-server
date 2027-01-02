-- HomeArenas: swaps the scenery round the field for a team's own arena, and puts the normal one back.
--   local HomeArenas = require(game.ServerScriptService.HomeArenas)
--   HomeArenas.load("Toronto")   -- a Franchises key; false when that team has no arena yet (the normal one stays)
--   HomeArenas.unload()
-- The field, lines, goals, walls, invisible roof, fan barrier, detectors, team boxes, videoboards and spawns are never
-- moved: only what stands around them. Parts that Settings > Stadium Detail takes out keep the names it looks for.
local ServerStorage = game:GetService("ServerStorage")
local store = ServerStorage:WaitForChild("HomeArenaModels")
local M = {}
local current, moved, painted, added = nil, {}, {}, {}
local LOOK = {"ClockTime", "Brightness", "Ambient", "OutdoorAmbient", "FogColor", "FogStart", "FogEnd"}

-- part of the inside, the same in every arena: the barrier, and the ribbon boards and railing on top of the field walls
local INSIDE = {FanBarrier = true, RibbonBoard = true, FrontRailing = true}

local function stadium() return workspace:WaitForChild("Main"):WaitForChild("Stadium") end
local function stash(inst) table.insert(moved, {inst, inst.Parent}) inst.Parent = M.stash end

function M.current() return current end
function M.has(key) return store:FindFirstChild(key) ~= nil end

function M.unload()
	if not current then return end
	for _, i in ipairs(added) do i:Destroy() end
	for _, m in ipairs(moved) do m[1].Parent = m[2] end
	for part, color in pairs(painted) do part.Color = color end
	added, moved, painted, current = {}, {}, {}, nil
	for _, k in ipairs(LOOK) do workspace:SetAttribute("Arena" .. k, nil) end
	workspace:SetAttribute("HomeArena", nil)
end

function M.load(key)
	if current == key then return true end
	local src = store:FindFirstChild(key)
	if not src then return false end
	M.unload()
	local st = stadium()
	local bowl = st:WaitForChild("LowerBowl")
	if not M.stash then
		M.stash = Instance.new("Folder")
		M.stash.Name = "HomeArenaStash"
		M.stash.Parent = ServerStorage
	end
	local new = src:Clone()
	for _, n in ipairs({"HaloShell", "UpperSeating", "SuiteLevel", "UpperBowl"}) do
		local i = st:FindFirstChild(n)
		if i then stash(i) end
	end
	for _, i in ipairs(bowl:GetChildren()) do if not INSIDE[i.Name] then stash(i) end end
	local wall = src:GetAttribute("WallColor")
	if wall then
		for _, p in ipairs(st:GetChildren()) do
			if p:IsA("BasePart") and p.Material == Enum.Material.Concrete then painted[p] = p.Color p.Color = wall end
		end
	end
	for _, i in ipairs(new:GetChildren()) do
		i.Parent = if i.Name == "HomeArenaBowl" then bowl else st
		table.insert(added, i)
	end
	new:Destroy()
	for _, k in ipairs(LOOK) do workspace:SetAttribute("Arena" .. k, src:GetAttribute(k)) end
	current = key
	workspace:SetAttribute("HomeArena", key)
	return true
end
return M
