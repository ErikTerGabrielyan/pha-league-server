--!strict
-- The team sections: which team sits where, the jerseys on show, handing jerseys out, and seating people with their team.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Config = require(Shared:WaitForChild("Config")) :: any
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))
local Stage = require(script.Parent.Stage)

local Sections = {}
Sections.list = {} :: { string } -- section number -> team code, "" while empty

-- Set by Main.
local api: any = nil -- { team(code), teamOf(player), runs(player, code), isAdmin(player), announce(name, data), tell(player, text) }

local models: { [number]: Model } = {}
local dressed: { [number]: string } = {} -- section -> which kits are on show
local wearing: { [Player]: string } = {} -- who was handed which team's jersey

-- Teams keep their section for as long as they're in the draft, whatever happens to the order.
function Sections.assign(order: { string }): boolean
	local changed = false
	for i, code in Sections.list do
		if code ~= "" and not table.find(order, code) then
			Sections.list[i] = ""
			changed = true
		end
	end
	for _, code in order do
		if not table.find(Sections.list, code) then
			local empty = table.find(Sections.list, "")
			if empty then
				Sections.list[empty] = code
				changed = true
			end
		end
	end
	return changed
end

local dressing = false
-- Puts both kits on each section's plinth. Yields while Roblox builds the figures.
function Sections.dress()
	if dressing then
		return -- the running pass checks again before it stops
	end
	dressing = true
	local again = true
	while again do
		again = false
		for i, model in models do
			local code = Sections.list[i]
			local team = if code ~= "" then api.team(code) else nil
			local key = if team then `{code}{team.Primary}{team.Secondary}` else ""
			if dressed[i] ~= key then
				dressed[i] = key
				again = true
				local spot = model:FindFirstChild("JerseySpot") :: BasePart
				for _, c in spot:GetChildren() do
					if c:IsA("Model") then
						c:Destroy()
					end
				end
				if team then
					for n, which in { "Home", "Away" } do
						local figure = Stage.mannequin(team, which)
						if figure and dressed[i] == key then
							pcall(function()
								(figure :: any):ScaleTo(1.2)
							end)
							figure:PivotTo(spot.CFrame * CFrame.new(if n == 1 then 3.6 else -3.6, spot.Size.Y / 2 + 3.6, 0))
							figure.Parent = spot
						end
					end
				end
			end
		end
	end
	dressing = false
end

-- ---------------------------------------------------------------- jerseys
local function wear(player: Player, code: string)
	local team = api.team(code)
	local character = player.Character
	if team and character then
		Ui.dress(character, team, "Home")
	end
end

local function give(from: Player, tool: Tool, code: string)
	local character = from.Character
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not root then
		return
	end
	local best: Player?, near = nil, Config.Sections.HandOverStuds
	local someone = false
	for _, other in Players:GetPlayers() do
		local c = other.Character
		local r = c and c:FindFirstChild("HumanoidRootPart") :: BasePart?
		if other ~= from and r then
			local d = (r.Position - root.Position).Magnitude
			if d <= Config.Sections.HandOverStuds then
				someone = true
				if d <= near and api.teamOf(other) == code then
					best, near = other, d
				end
			end
		end
	end
	local nick = api.team(code).Nick
	if not best then
		api.tell(from, if someone then `They aren't on the {nick} roster.` else `Stand next to a {nick} player, then click to hand it over.`)
		return
	end
	tool:Destroy()
	wearing[best] = code
	wear(best, code)
	api.announce("jersey", { from = from.Name, to = best.Name, team = code })
end

local function jerseyTool(player: Player, code: string)
	local team = api.team(code)
	local backpack = player:FindFirstChildOfClass("Backpack")
	local name = `{team.Nick} jersey`
	if not backpack or backpack:FindFirstChild(name) or (player.Character and player.Character:FindFirstChild(name)) then
		return
	end
	local tool = Ui.new("Tool", { Name = name, ToolTip = "Click next to a player on your team to hand it over", CanBeDropped = false })
	local function piece(partName: string, size: Vector3, color: Color3, at: Vector3): BasePart
		local p = Ui.new("Part", { Name = partName, Size = size, Color = color, Material = Enum.Material.Fabric, CanCollide = false, Massless = true }, tool)
		p.CFrame = CFrame.new(at)
		return p
	end
	local handle = piece("Handle", Vector3.new(1.8, 2, 0.25), Util.color(team.Primary), Vector3.zero)
	for _, s in { -1, 1 } do
		local sleeve = piece("Sleeve", Vector3.new(0.7, 0.8, 0.24), Util.color(team.Secondary), Vector3.new(s * 1.2, 0.55, 0))
		Ui.new("WeldConstraint", { Part0 = handle, Part1 = sleeve }, handle)
	end
	local logo = Util.image(team.Logo)
	for _, face in { Enum.NormalId.Front, Enum.NormalId.Back } do
		if logo ~= "" then
			Ui.new("Decal", { Texture = logo, Face = face }, handle)
		end
	end
	tool.Activated:Connect(function()
		give(player, tool, code)
	end)
	tool.Parent = backpack
	api.tell(player, `You have a {team.Nick} jersey. Hold it next to your player and click.`)
end

-- ---------------------------------------------------------------- seats
local function guard(seat: Seat, section: number)
	-- Team seats are for the team. Anyone else is stood back up.
	seat:GetPropertyChangedSignal("Occupant"):Connect(function()
		local humanoid = seat.Occupant
		local code = Sections.list[section]
		if not humanoid or not code or code == "" or not Config.Sections.TeamSeatsOnly then
			return
		end
		local player = Players:GetPlayerFromCharacter(humanoid.Parent)
		if player and api.teamOf(player) ~= code and not api.runs(player, code) and not api.isAdmin(player) then
			task.wait() -- the seat finishes sitting them down first
			humanoid.Sit = false
			api.tell(player, `These seats are for the {api.team(code).Nick}.`)
		end
	end)
end

-- Takes someone to a free seat in their team's section.
function Sections.seat(player: Player): (boolean, string?)
	local code = api.teamOf(player)
	local index = if code then table.find(Sections.list, code) else nil
	local model = if index then models[index] else nil
	if not code or not model then
		return false, if code then "Your team doesn't have a section in this draft." else "You aren't on a team yet."
	end
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not character or not humanoid then
		return false, "Wait until your character has loaded."
	end
	local desk = api.runs(player, code) -- owners and coaches sit at the desk if there's room
	local free: Seat? = nil
	for _, s in model:GetChildren() do
		if s:IsA("Seat") and not s.Occupant and not s.Disabled then
			if (s:GetAttribute("Desk") == true) == desk then
				free = s
				break
			end
			free = free or s
		end
	end
	if not free then
		return false, "Every seat in your section is taken."
	end
	humanoid.Sit = false
	character:PivotTo(free.CFrame * CFrame.new(0, 3, 0))
	task.wait(0.15)
	if character.Parent and not free.Occupant then
		free:Sit(humanoid)
	end
	return true, `Welcome to the {api.team(code).Nick} section.`
end

-- Puts the player who was just picked on stage, next to where their avatar rises.
function Sections.stage(player: Player): (boolean, string?)
	local hall = workspace:FindFirstChild("DraftHall")
	local pad = hall and hall:FindFirstChild("AvatarPad", true) :: BasePart?
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not pad or not character or not humanoid then
		return false, "Wait until your character has loaded."
	end
	humanoid.Sit = false
	character:PivotTo(CFrame.new(pad.Position + Vector3.new(12, 4, 8)) * CFrame.Angles(0, math.pi, 0))
	return true
end

-- ---------------------------------------------------------------- setting up
function Sections.start(hall: Instance, hooks: any)
	api = hooks
	for _, m in (hall:WaitForChild("Sections") :: Instance):GetChildren() do
		local i = m:GetAttribute("Slot")
		if type(i) == "number" then
			models[i] = m :: Model
			for _, s in m:GetChildren() do
				if s:IsA("Seat") then
					guard(s, i)
				end
			end
			local spot = m:FindFirstChild("JerseySpot")
			if spot then
				local prompt = Ui.new("ProximityPrompt", {
					ActionText = "Take a jersey",
					ObjectText = "Jerseys",
					HoldDuration = 0.3,
					MaxActivationDistance = 12,
					RequiresLineOfSight = false,
				}, spot)
				prompt.Triggered:Connect(function(player: Player)
					local code = Sections.list[i]
					if not code or code == "" then
						return
					end
					if api.runs(player, code) or api.isAdmin(player) then
						jerseyTool(player, code)
					elseif api.teamOf(player) == code then
						api.tell(player, "Your owner hands these out.")
					else
						api.tell(player, `Only the {api.team(code).Nick} owner can hand these out.`)
					end
				end)
			end
		end
	end
	for i = 1, #models do
		Sections.list[i] = Sections.list[i] or ""
	end
end

-- Keeps a handed-out jersey on after respawning.
function Sections.watch(player: Player)
	player.CharacterAppearanceLoaded:Connect(function()
		local code = wearing[player]
		if code then
			wear(player, code)
		end
	end)
end

function Sections.forget(player: Player)
	wearing[player] = nil
end

return Sections
