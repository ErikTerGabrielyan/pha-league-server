--!strict
-- The people on stage for a pick. When the pick is in, the team's owner walks up the steps to the podium. When the name is
-- out, they walk around to the front of it and hold up the jersey together with the player they drafted (or that player's avatar), still for
-- a photo. Then everyone goes back to where they were.
--
-- They are led there with a normal walk. Anyone who gets stuck, or is pressing keys, is put on the spot instead.
local Players = game:GetService("Players")

local Stage = require(script.Parent.Stage)

local Podium = {}

local FRONT = -54 -- the edge of the stage; it runs away from the seats, toward -Z
local DECK = 5.25
local MARK = FRONT - 5.5 -- where the photo is taken, in front of the podium
local BEAT = 1.8 -- how long the owner stays at the podium once the name is out, while the big avatar rises
local STEPS = Vector3.new(0, 0.2, -35.6) -- the foot of the middle steps

type Visit = { player: Player, character: Model, seat: Seat?, from: CFrame, leg: number }
local visits: { [Player]: Visit } = {}
local owner: Player? = nil
local turn = 0

local function parts(player: Player): (Model?, Humanoid?, BasePart?)
	local character = player.Character
	if not character then
		return nil, nil, nil
	end
	return character, character:FindFirstChildOfClass("Humanoid"), character:FindFirstChild("HumanoidRootPart") :: BasePart?
end

local function hall(): Instance?
	return workspace:FindFirstChild("DraftHall")
end

-- Every player's screen draws the jersey and poses the arms from these. JerseyWith is the player's user ID, or 0 for the
-- avatar standing in for them.
local function jersey(team: string?, by: number?, with: number?)
	local h = hall()
	if h then
		h:SetAttribute("JerseyTeam", team)
		h:SetAttribute("JerseyBy", by)
		h:SetAttribute("JerseyWith", with)
		h:SetAttribute("JerseyAt", if team then workspace:GetServerTimeNow() else nil)
	end
end

local function here(v: Visit): (Humanoid?, BasePart?)
	local character, humanoid, root = parts(v.player)
	if visits[v.player] ~= v or character ~= v.character or not humanoid or not root or humanoid.Health <= 0 then
		return nil, nil
	end
	return humanoid, root
end

-- Stands someone on a spot, facing the seats.
local function put(humanoid: Humanoid, root: BasePart, spot: Vector3)
	local up = if humanoid.RigType == Enum.HumanoidRigType.R6 then 3 else humanoid.HipHeight + root.Size.Y / 2
	root.CFrame = CFrame.new(spot + Vector3.new(0, up, 0)) * CFrame.Angles(0, math.pi, 0)
	humanoid:MoveTo(root.Position) -- or they would carry on to wherever they were walking
end

-- Walks through the points and ends up on the last one either way. Yields. False if they were called elsewhere meanwhile.
local function walk(v: Visit, points: { Vector3 }): boolean
	v.leg += 1
	local mine = v.leg
	local humanoid, root = here(v)
	for i, point in points do
		if not humanoid or not root then
			return false
		end
		local function left(): number
			return ((point - (root :: BasePart).Position) * Vector3.new(1, 0, 1)).Magnitude
		end
		local patience = left() / math.max(humanoid.WalkSpeed, 8) * 1.4 + 0.5
		humanoid:MoveTo(point)
		while left() > 1.5 do
			patience -= task.wait(0.1)
			if v.leg ~= mine or not here(v) then
				return false
			end
			if patience <= 0 then
				put(humanoid, root, points[#points])
				return true
			end
		end
	end
	if not humanoid or not root then
		return false
	end
	put(humanoid, root, points[#points])
	return true
end

-- Takes someone out of the crowd to the foot of the steps. Yields a moment.
local function bring(player: Player, at: Vector3): Visit?
	local character, humanoid, root = parts(player)
	if not character or not humanoid or not root or humanoid.Health <= 0 then
		return nil
	end
	local seat = humanoid.SeatPart
	local v: Visit = { player = player, character = character, seat = if seat and seat:IsA("Seat") then seat else nil, from = root.CFrame, leg = 0 }
	visits[player] = v
	humanoid.Sit = false
	task.wait(0.15) -- the seat has to let go first
	local h, r = here(v)
	if not h or not r then
		return nil
	end
	put(h, r, at)
	r.CFrame *= CFrame.Angles(0, math.pi, 0) -- facing the stage
	task.wait(0.3) -- a walk that starts right after a jump goes nowhere
	return v
end

local function sendBack(v: Visit)
	local humanoid, root = here(v)
	if root then
		root.Anchored = false
	end
	visits[v.player] = nil
	v.leg += 1
	if not humanoid or not root or root.Position.Z > FRONT + 16 then
		return -- left, respawned, or already walked off
	end
	humanoid.Sit = false
	root.CFrame = v.from
	humanoid:MoveTo(root.Position)
	local seat = v.seat
	if seat then
		task.spawn(function()
			task.wait(0.15)
			if v.player.Character == v.character and not visits[v.player] and not seat.Occupant and not seat.Disabled then
				seat:Sit(humanoid)
			end
		end)
	end
end

-- Who goes up: the owner; without them here, the coach who made the pick; without one, any of the team's coaches.
-- runs(player, coachesToo) says who runs the team.
function Podium.choose(picker: Player?, runs: (Player, boolean) -> boolean): Player?
	local coach: Player? = nil
	for _, player in Players:GetPlayers() do
		if runs(player, false) then
			return player
		elseif runs(player, true) and (not coach or player == picker) then
			coach = player
		end
	end
	return coach
end

function Podium.down(except: Player?)
	turn += 1
	jersey()
	Stage.dismiss()
	for player, v in table.clone(visits) do
		if player ~= except then
			sendBack(v)
		end
	end
	if owner and owner ~= except then
		owner:SetAttribute("DraftPhoto", nil)
		owner = nil
	end
end

function Podium.onStage(player: Player): boolean
	return visits[player] ~= nil
end

-- The pick is in. Returns whether they're on their way up.
function Podium.up(player: Player): boolean
	Podium.down(player) -- two picks in a row: they stay
	local riser = (hall() and (hall() :: Instance):FindFirstChild("PodiumRiser", true)) :: BasePart?
	local _, humanoid = parts(player)
	if not riser or not humanoid or humanoid.Health <= 0 then
		Podium.down()
		return false
	end
	owner = player
	player:SetAttribute("DraftPhoto", true) -- with two picks in a row, their draft room waits until the photo is taken
	task.spawn(function()
		Podium.free(player)
		local v = visits[player]
		local spot = riser.Position + Vector3.new(0, riser.Size.Y / 2, 0.5)
		local beside = Vector3.new(riser.Position.X + 6.5, DECK, riser.Position.Z)
		if v and here(v) then
			local _, root = here(v)
			local onto = { beside, spot }
			if root and root.Position.Z > MARK - 7 then -- still in front of the podium
				table.insert(onto, 1, Vector3.new(beside.X, DECK, MARK - 2))
			end
			walk(v, onto)
		else
			v = bring(player, STEPS)
			if v and v.leg == 0 then -- unless they were called to center stage already
				walk(v, { Vector3.new(0, DECK, FRONT - 3), Vector3.new(beside.X, DECK, MARK - 2), beside, spot })
			end
		end
	end)
	return true
end

-- The name is out: the owner and the player they drafted hold up the jersey together at center stage, still for the photo.
-- standIn(cf) makes the player's avatar ready when they aren't in the server, and gives back what puts it there. Yields.
local function photo(team: string, drafted: Player?, seconds: number, standIn: (CFrame) -> (() -> ())?)
	local mine = turn
	local v = if owner then visits[owner] else nil
	if v and not here(v) then
		v = nil
	end
	local own = owner ~= nil and owner == drafted
	if own then
		drafted = nil -- an owner who drafts themselves holds it alone
	elseif drafted then
		local _, humanoid, root = parts(drafted)
		if not humanoid or not root or humanoid.Health <= 0 then
			drafted = nil
		end
	end
	local side = 2.9 -- far enough apart that the jersey hangs between them
	local mark = Vector3.new(0, DECK, MARK)
	local pending = 0
	local first: Visit?, second: Visit? = nil, nil
	if v then
		pending += 1
		task.spawn(function()
			task.wait(BEAT)
			if turn ~= mine then
				return
			end
			local _, root = here(v :: Visit)
			local points = { mark - Vector3.new(side, 0, 0) }
			if root and root.Position.Z < MARK - 7 then -- around the podium first
				table.insert(points, 1, Vector3.new(-6.5, DECK, root.Position.Z))
				table.insert(points, 2, Vector3.new(-6.5, DECK, MARK - 2))
			end
			if walk(v :: Visit, points) then
				first = v
			end
			pending -= 1
		end)
	end
	local avatar: (() -> ())? = nil
	if drafted then
		pending += 1
		task.spawn(function()
			local theirs = bring(drafted :: Player, STEPS + Vector3.new(4, 0, 0))
			if theirs and walk(theirs, { Vector3.new(4, DECK, FRONT - 2.5), mark + Vector3.new(if v then side else 0, 0, 0) }) then
				second = theirs
			end
			pending -= 1
		end)
	elseif v and standIn then
		pending += 1
		task.spawn(function()
			avatar = standIn(CFrame.new(mark + Vector3.new(side, 3, 0)) * CFrame.Angles(0, math.pi, 0))
			pending -= 1
		end)
	end
	local waited = 0
	while pending > 0 and waited < 8 and turn == mine do
		waited += task.wait(0.1)
	end
	if turn ~= mine or not (first or second) then
		return
	end
	local still = {}
	for _, x in { first or second, if first then second else nil } :: { any } do
		local _, root = here(x)
		if root then
			root.Anchored = true
			table.insert(still, x)
		end
	end
	if #still == 0 then
		return
	end
	local a, b = still[1], still[2]
	if b or avatar or own or a.player == drafted then
		Stage.lower() -- they're in the photo, so the big avatar goes
	end
	if avatar and a == first then
		task.wait(0.6) -- once it has sunk away, so nobody is on stage twice
		if turn ~= mine then
			return
		end
		avatar()
	end
	jersey(team, a.player.UserId, if b then b.player.UserId elseif avatar and a == first then 0 else nil)
	task.wait(seconds)
	if turn == mine then
		jersey()
		for _, x in still do
			Podium.free(x.player)
		end
	end
end

function Podium.celebrate(team: string, drafted: Player?, seconds: number, standIn: (CFrame) -> (() -> ())?)
	local mine, player = turn, owner
	photo(team, drafted, seconds, standIn)
	if turn == mine and player then
		player:SetAttribute("DraftPhoto", nil)
	end
end

-- Lets someone move again.
function Podium.free(player: Player)
	local v = visits[player]
	local _, root = nil, nil
	if v then
		_, root = here(v)
	end
	if root then
		root.Anchored = false
	end
end

function Podium.downAfter(seconds: number)
	local mine = turn
	task.delay(seconds, function()
		if turn == mine then
			Podium.down()
		end
	end)
end

function Podium.forget(player: Player)
	if visits[player] then
		jersey() -- nobody holds half a jersey
	end
	visits[player] = nil
	if owner == player then
		owner = nil
	end
end

return Podium
