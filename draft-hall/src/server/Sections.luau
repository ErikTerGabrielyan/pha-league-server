--!strict
-- The team sections: which team sits where, the jerseys hanging next to its sign and who puts them on, handing jerseys out, and seating people with their team.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Config = require(Shared:WaitForChild("Config")) :: any
local Jersey = require(Shared:WaitForChild("Jersey"))
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))
local Stage = require(script.Parent.Stage)

local Sections = {}
Sections.list = {} :: { string } -- section number -> team code, "" while empty

-- Set by Main.
local api: any = nil -- { team(code), teamOf(player), runs(player, code), isAdmin(player), announce(name, data), tell(player, text) }

local models: { [number]: Model } = {}
local dressed: { [number]: string } = {} -- section -> which kits are on show
local wearing: { [Player]: { code: string, which: string } } = {} -- who has which jersey on
local told: { [Player]: number } = {} -- when someone was last told a jersey isn't theirs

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
-- Hangs both jerseys next to each section's sign. Yields until the blank figure they're made from has loaded.
function Sections.dress()
	if dressing then
		return -- the running pass checks again before it stops
	end
	dressing = true
	if Stage.shareFigure() then
		local again = true
		while again do
			again = false
			for i, model in models do
				local code = Sections.list[i]
				local team = if code ~= "" then api.team(code) else nil
				local key = if team
					then `{code}{team.Nick}{team.Primary}{team.Secondary}{team.Logo}{team.Home and team.Home.Shirt}/{team.Away and team.Away.Shirt}`
					else ""
				if dressed[i] ~= key then
					dressed[i] = key
					again = true
					for _, which in { "Home", "Away" } do
						local hanger = model:FindFirstChild(`Jersey{which}`) :: BasePart
						local old = hanger:FindFirstChildOfClass("Model")
						if old then
							old:Destroy()
						end
						local jersey = if team then Jersey.make(team, which) else nil
						if jersey then
							jersey.Name = `{code} {which}`
							Jersey.place(jersey, hanger.CFrame * CFrame.new(0, hanger:GetAttribute("Top"), 0), 1, 1.2)
							for _, face in { Enum.NormalId.Front, Enum.NormalId.Back } do
								Jersey.prints(jersey, team, which, face)
							end
							jersey.Parent = hanger
						end
					end
				end
			end
		end
	else
		warn("[DraftHall] the jerseys couldn't load, so the team sections have none.")
	end
	dressing = false
end

-- ---------------------------------------------------------------- jerseys
local function wear(player: Player)
	local on = wearing[player]
	local team = on and api.team(on.code)
	local character = player.Character
	if on and team and character then
		Jersey.wear(character, team, on.which)
	end
end

local function mine(player: Player, code: string): boolean
	return api.teamOf(player) == code or api.runs(player, code)
end

-- Someone walked into a jersey. It's only for that team's players, owner and coaches.
local function walkInto(player: Player, code: string, which: string)
	if not mine(player, code) then
		if os.clock() - (told[player] or -math.huge) > 15 then
			told[player] = os.clock()
			api.tell(player, `Only {api.team(code).Nick} players can wear this jersey.`)
		end
		return
	end
	local on = wearing[player]
	if on and on.code == code and on.which == which then
		return
	end
	wearing[player] = { code = code, which = which }
	wear(player)
	api.tell(player, `You're wearing the {api.team(code).Nick} {string.lower(which)} jersey.`)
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
	wearing[best] = { code = code, which = "Home" }
	wear(best)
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

-- Gets someone off their seat before they're moved. While the seat still holds them, moving them moves the seat too.
local function letGo(humanoid: Humanoid)
	local seat = humanoid.SeatPart
	humanoid.Sit = false
	if not seat then
		return
	end
	local patience = 0.5
	while patience > 0 and (humanoid.SeatPart or seat:FindFirstChild("SeatWeld")) do
		patience -= task.wait()
	end
	local weld = seat:FindFirstChild("SeatWeld") :: Weld?
	if weld and weld.Part1 and weld.Part1:IsDescendantOf(humanoid.Parent :: Instance) then
		weld:Destroy()
	end
end

Sections.letGo = letGo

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
		return false, "Every seat in your section is taken. The rows behind it are open to everyone."
	end
	letGo(humanoid)
	character:PivotTo(free.CFrame * CFrame.new(0, 3, 0))
	task.wait(0.15)
	if character.Parent and not free.Occupant then
		free:Sit(humanoid)
	end
	return true, `Welcome to the {api.team(code).Nick} section.`
end

-- A free seat in the rows, near the middle where the whole stage is in view.
function Sections.crowd(player: Player): (boolean, string?)
	local hall = workspace:FindFirstChild("DraftHall")
	local rows = hall and hall:FindFirstChild("Seats")
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not rows or not character or not humanoid then
		return false, "Wait until your character has loaded."
	end
	local free: Seat?, best = nil, math.huge
	for _, s in rows:GetChildren() do
		if s:IsA("Seat") and not s.Occupant and not s.Disabled then
			-- The sixth row is the best view. A little luck, so people who press it together don't all get the same seat.
			local score = math.abs(s.Position.X) + math.abs(s.Position.Y - 17.5) * 4 + math.random() * 24
			if score < best then
				free, best = s, score
			end
		end
	end
	if not free then
		return false, "Every seat is taken."
	end
	letGo(humanoid)
	character:PivotTo(free.CFrame * CFrame.new(0, 3, 0))
	task.wait(0.15)
	if character.Parent and not free.Occupant then
		free:Sit(humanoid)
	end
	return true, nil
end

-- Puts the player who was just picked on stage, beside the podium.
function Sections.stage(player: Player): (boolean, string?)
	local hall = workspace:FindFirstChild("DraftHall")
	local pad = hall and hall:FindFirstChild("AvatarPad", true) :: BasePart?
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not pad or not character or not humanoid then
		return false, "Wait until your character has loaded."
	end
	letGo(humanoid)
	character:PivotTo(CFrame.new(pad.Position + Vector3.new(14, 2, 28)) * CFrame.Angles(0, math.pi, 0))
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
			for _, which in { "Home", "Away" } do
				local hanger = m:FindFirstChild(`Jersey{which}`) :: BasePart?
				if hanger then
					hanger.Touched:Connect(function(hit: BasePart)
						local player = Players:GetPlayerFromCharacter(hit.Parent)
						local code = Sections.list[i]
						if player and code and code ~= "" then
							walkInto(player, code, which)
						end
					end)
				end
			end
			local spot = m:FindFirstChild("JerseySpot")
			if spot then
				local prompt = Ui.new("ProximityPrompt", {
					ActionText = "Take a jersey to hand out",
					ObjectText = "Team owner",
					HoldDuration = 0.3,
					MaxActivationDistance = 7,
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
						walkInto(player, code, "Home")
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
		local on = wearing[player]
		if on and not mine(player, on.code) then
			wearing[player] = nil -- they've changed teams since
		end
		wear(player)
	end)
end

function Sections.forget(player: Player)
	wearing[player] = nil
	told[player] = nil
end

return Sections
