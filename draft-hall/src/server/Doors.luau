--!strict
-- The invisible door at the top of the stairs. Everyone can see into the hall; only people with a part in the draft walk
-- through. The server decides: it puts the right people in a collision group the door lets through, and takes anyone else
-- it finds on the far side back to the stairs, so a changed client gets nobody in.
local PhysicsService = game:GetService("PhysicsService")
local Players = game:GetService("Players")

local Doors = {}

export type Person = { id: string, name: string }

local WALL_GROUP, PASS_GROUP = "HallDoor", "HallPass"

local api: any = nil
local rules: any = nil
local door: BasePart? = nil
local wanted = true -- what the admins chose
local guests: { [string]: string } = {} -- user ID -> name
local passes: { [Player]: boolean } = {} -- let in for the rest of their visit
local asking: { [Player]: boolean } = {}
local told: { [Player]: boolean } = {} -- already shown why they can't walk on
local moving: { [Player]: boolean } = {}
local known: { [string]: boolean } = {} -- everyone in the league's own data
local heard = false -- has the league's list ever arrived in this server?
local startedAt = os.clock()
local wasOpen = false

-- "off": an admin switched it off. "checking": the league's list isn't here yet. "league": it didn't come, so everyone may
-- walk in. "on": working.
function Doors.status(): string
	if not wanted or not door then
		return "off"
	elseif heard then
		return "on"
	elseif not api.connected() or os.clock() - startedAt > rules.OpenAfterSeconds then
		return "league"
	end
	return "checking"
end

function Doors.open(): boolean
	local s = Doors.status()
	return s == "off" or s == "league"
end

-- May this person be inside?
function Doors.allows(player: Player): boolean
	return Doors.open() or passes[player] == true
end

local function inside(player: Player): boolean
	local root = player.Character and player.Character:FindFirstChild("HumanoidRootPart") :: BasePart?
	return door ~= nil and root ~= nil and root.Position.Z < door.Position.Z - 2
end
local function atDoor(player: Player): boolean
	local root = player.Character and player.Character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not door or not root then
		return false
	end
	local away = root.Position - door.Position
	return math.abs(away.X) < 45 and away.Z < 9 and away.Z >= -2 and math.abs(away.Y) < 30
end

local function dress(player: Player)
	local character = player.Character
	if not character then
		return
	end
	local group = if passes[player] then PASS_GROUP else "Default"
	for _, d in character:GetDescendants() do
		if d:IsA("BasePart") and d.CollisionGroup ~= group and (d.CollisionGroup == PASS_GROUP or d.CollisionGroup == "Default") then
			d.CollisionGroup = group
		end
	end
end

local function notify(player: Player, open: boolean)
	api.show(player, { open = open, checking = Doors.status() == "checking" })
end

local function letIn(player: Player, quietly: boolean?)
	passes[player] = true
	dress(player)
	if told[player] and not quietly then
		notify(player, true)
	end
	told[player] = nil
end

-- Looks them up, once at a time. Group ranks can take a moment the first time.
local function check(player: Player)
	if passes[player] or asking[player] then
		return
	end
	asking[player] = true
	local id = tostring(player.UserId)
	local ok, yes = pcall(function()
		return guests[id] ~= nil or known[id] or table.find(rules.Staff, player.UserId) ~= nil or api.hasPart(player)
	end)
	asking[player] = nil
	if ok and yes and player.Parent then
		letIn(player)
	end
end

local function takeBack(player: Player)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local d = door
	if not d or not character or not humanoid or moving[player] then
		return
	end
	moving[player] = true
	pcall(function()
		api.letGo(humanoid)
		local floor = d.Position.Y - d.Size.Y / 2
		local at = Vector3.new(math.random(-12, 12), floor + 3.2, d.Position.Z + 6)
		character:PivotTo(CFrame.lookAt(at, at - Vector3.zAxis))
	end)
	moving[player] = nil
end

-- Why they can't go on, once each time they walk up to it.
function Doors.explain(player: Player)
	told[player] = true
	notify(player, false)
end

-- "Check again" on the card. Asks the league now, so nobody has to rejoin after signing up.
function Doors.again(player: Player): (boolean, string?)
	if Doors.allows(player) then
		return true, "You can walk in."
	end
	local patience = 7
	while patience > 0 and player.Parent and not Doors.allows(player) do
		api.refresh() -- does nothing if the league was asked less than five seconds ago
		patience -= task.wait(0.5)
		check(player)
	end
	if Doors.allows(player) then
		return true, nil -- letIn has told them
	end
	return false, "You're not on the list yet. If you just signed up, give it a minute and check again."
end

-- ---------------------------------------------------------------- the league's list
-- Everyone in the league server's answer: owners, coaches, players, and everyone who can be drafted.
function Doors.league(data: any)
	local list = {}
	local any = false
	for _, t in data.teams or {} do
		any = true
		if t.ownerId then
			list[tostring(t.ownerId)] = true
		end
		for _, p in t.players or {} do
			if p.id then
				list[tostring(p.id)] = true
			end
		end
	end
	for _, p in data.prospects or {} do
		any = true
		if p.id then
			list[tostring(p.id)] = true
		end
	end
	if not any then
		return -- an empty answer isn't a list
	end
	known = list
	heard = true
end

-- ---------------------------------------------------------------- what admins can do
function Doors.set(on: boolean): (boolean, string?)
	if not door then
		return false, "This hall has no door part."
	end
	if on ~= wanted then
		wanted = on
		if on then
			-- Start over, so people who came in while it was off go back out unless they're on the list.
			table.clear(passes)
			wasOpen = false
		end
	end
	return true, if on then "The door is on. Only people on the list get in." else "The door is off. Anyone can walk in."
end

function Doors.guest(id: string, name: string): (boolean, string?)
	guests[id] = name
	local player = Players:GetPlayerByUserId(tonumber(id) :: number)
	if player then
		told[player] = if passes[player] then nil else true -- so they hear about it wherever they stand
		letIn(player)
	end
	return true, `{name} can come in.`
end

function Doors.removeGuest(id: string): (boolean, string?)
	local name = guests[id]
	if not name then
		return false, "They aren't on the guest list."
	end
	guests[id] = nil
	local player = Players:GetPlayerByUserId(tonumber(id) :: number)
	if player then
		passes[player] = nil
		dress(player)
	end
	return true, `{name} is off the guest list.`
end

local function sorted(list: { Person }): { Person }
	table.sort(list, function(a, b)
		return string.lower(a.name) < string.lower(b.name)
	end)
	return list
end

-- For the admin panel.
function Doors.payload(): any
	local outside, invited = {}, {}
	local status = Doors.status()
	if status == "on" or status == "checking" then
		for _, player in Players:GetPlayers() do
			if not passes[player] then
				table.insert(outside, { id = tostring(player.UserId), name = player.Name })
			end
		end
	end
	for id, name in guests do
		table.insert(invited, { id = id, name = name })
	end
	return { on = wanted and door ~= nil, status = status, outside = sorted(outside), guests = sorted(invited) }
end

-- For saving, and for the other servers of the same draft.
function Doors.save(): any
	return { on = wanted, guests = table.clone(guests) }
end
function Doors.load(data: any)
	if type(data) ~= "table" then
		return
	end
	if data.on ~= wanted then
		wanted = data.on ~= false
		if wanted then
			table.clear(passes)
			wasOpen = false
		end
	end
	local old = guests
	guests = {}
	for id, name in data.guests or {} do
		guests[id] = name
	end
	for id in old do
		local player = if not guests[id] then Players:GetPlayerByUserId(tonumber(id) :: number) else nil
		if player then
			passes[player] = nil
			dress(player)
		end
	end
end

-- ---------------------------------------------------------------- watching it
local function step()
	local open = Doors.open()
	local d = door :: BasePart
	if d.CanCollide == open then
		d.CanCollide = not open
	end
	if wasOpen and not open then
		-- The league's list arrived late. Whoever is inside by then stays.
		for _, player in Players:GetPlayers() do
			if inside(player) then
				letIn(player, true)
			end
		end
	end
	wasOpen = open
	for _, player in Players:GetPlayers() do
		if open then
			if told[player] then
				told[player] = nil
				notify(player, true)
			end
		elseif not passes[player] then
			task.spawn(check, player)
			if not passes[player] then
				if inside(player) and not asking[player] then
					task.spawn(takeBack, player)
					Doors.explain(player)
				elseif atDoor(player) then
					if not told[player] then
						Doors.explain(player)
					end
				elseif told[player] and not moving[player] then
					told[player] = nil
				end
			end
		end
	end
end

local function watch(player: Player)
	local function wear(character: Model)
		dress(player)
		character.DescendantAdded:Connect(function(d)
			if d:IsA("BasePart") and passes[player] and d.CollisionGroup == "Default" then
				d.CollisionGroup = PASS_GROUP
			end
		end)
	end
	player.CharacterAdded:Connect(wear)
	if player.Character then
		wear(player.Character)
	end
end

function Doors.start(settings: any, part: BasePart?, hooks: any)
	rules, api, door = settings, hooks, part
	wanted = wanted and settings.Enabled
	if not part then
		warn("[DraftHall] there's no HallDoor part, so everyone can walk into the hall.")
		return
	end
	for _, name in { WALL_GROUP, PASS_GROUP } do
		pcall(function()
			PhysicsService:RegisterCollisionGroup(name)
		end)
	end
	PhysicsService:CollisionGroupSetCollidable(WALL_GROUP, PASS_GROUP, false)
	part.CollisionGroup = WALL_GROUP
	startedAt = os.clock()
	Players.PlayerAdded:Connect(watch)
	for _, player in Players:GetPlayers() do
		watch(player)
	end
	task.spawn(function()
		while true do
			local ok, err = pcall(step)
			if not ok then
				warn("[DraftHall] door:", err)
			end
			task.wait(0.5)
		end
	end)
end

function Doors.forget(player: Player)
	passes[player], asking[player], told[player], moving[player] = nil, nil, nil, nil
end

return Doors
