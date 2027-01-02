--!strict
-- The live draft lottery. Someone from the crowd stands at the glass bowl, closes their eyes, reaches in and takes a ball.
-- The ball opens, they pull out a rolled-up sheet of paper, stretch it out and hold it over their head: the team's banner.
-- That team has the next place in the order, until every team has one.
--
-- Every ball gets its team before anyone reaches in, and the ball they take is the one that counts. Which team is in which
-- ball never leaves this script until the paper unrolls, so nobody can look it up, not even the person drawing.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Config = require(Shared:WaitForChild("Config")) :: any
local Hand = Shared:WaitForChild("Remotes"):WaitForChild("Hand") :: UnreliableRemoteEvent

local Lottery = {}

-- What clients see. step: wait (nobody chosen) | ready | reach | lift | open | unroll | show | down | done
Lottery.state = nil :: any

local MAX_BALLS = 60
local hooks: any = nil
local inside: { [number]: string } = {} -- ball -> team
local result: { [number]: string } = {} -- place -> team
local picker: Player? = nil
local nextPicker: Player? = nil
local cameFrom: CFrame? = nil
local set: Model? = nil
local turn = 0 -- goes up with every step, so a late timer knows it's late
local auto = false

function Lottery.running(): boolean
	return Lottery.state ~= nil and Lottery.state.step ~= "done"
end

local function now(): number
	return workspace:GetServerTimeNow()
end

-- ---------------------------------------------------------------- the person at the bowl
local function stand(): BasePart?
	return if set then set:FindFirstChild("Stand", true) :: BasePart else nil
end

-- Someone small gets a box to stand on, so they can reach over the rim and hold the banner clear of the bowl.
local function boxUnder(spot: BasePart, short: number)
	local old = (set :: Instance):FindFirstChild("StandBox")
	if old then
		old:Destroy()
	end
	if short > 0.1 then
		local box = Instance.new("Part")
		box.Name, box.Anchored = "StandBox", true
		box.Size = Vector3.new(2.6, short, 2.2)
		box.Color, box.Material = spot.Color, spot.Material
		box.CFrame = CFrame.new(spot.Position + Vector3.new(0, (spot.Size.Y + short) / 2, spot.Size.Z / 2 - 1.1))
		box.Parent = set
	end
end

local TALL = 3 -- from a normal avatar's feet to the middle of its root part

local function place(player: Player)
	local spot = stand()
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not spot or not character or not humanoid or not root then
		return
	end
	humanoid.Sit = false
	humanoid:UnequipTools()
	task.wait(0.15) -- the seat has to let go first
	if picker ~= player or not root.Parent then
		return
	end
	root.Anchored = true
	local up = if humanoid.RigType == Enum.HumanoidRigType.R6 then 3 else humanoid.HipHeight + root.Size.Y / 2
	-- At the front edge, against the glass, facing the seats (+Z).
	-- By the root part, because an R6 body's own pivot can be its head, which sank the legs into the stand.
	boxUnder(spot, TALL - up)
	root.CFrame = CFrame.new(spot.Position + Vector3.new(0, spot.Size.Y / 2 + math.max(up, TALL), spot.Size.Z / 2 - 0.4)) * CFrame.Angles(0, math.pi, 0)
end

local function release()
	local player = picker
	picker = nil
	if Lottery.state then
		Lottery.state.picker = nil
	end
	local character = player and player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if character and root then
		root.Anchored = false
		if cameFrom then
			character:PivotTo(cameFrom + Vector3.new(0, 1, 0))
		end
	end
	cameFrom = nil
	local box = set and set:FindFirstChild("StandBox")
	if box then
		box:Destroy()
	end
end

local function bring(player: Player)
	release()
	local character = player.Character
	if not character then
		return
	end
	picker = player
	cameFrom = character:GetPivot()
	Lottery.state.picker = { id = tostring(player.UserId), name = player.Name }
	task.spawn(place, player)
end

-- ---------------------------------------------------------------- the draw, step by step
local step: (string) -> ()

local function later(seconds: number, run: () -> ())
	local mine = turn
	task.delay(seconds, function()
		if turn == mine and Lottery.state then
			run()
		end
	end)
end

-- What each team's balls are worth right now, for the screen.
local function chances()
	local s = Lottery.state
	local count: { [string]: number } = {}
	for _, ball in s.balls do
		count[inside[ball]] = (count[inside[ball]] or 0) + 1
	end
	s.odds = {}
	for _, code in s.teams do
		if count[code] then
			table.insert(s.odds, { team = code, balls = count[code], percent = math.round(count[code] / #s.balls * 100) })
		end
	end
	table.sort(s.odds, function(a, b)
		return if a.balls ~= b.balls then a.balls > b.balls else a.team < b.team
	end)
end

local function take(ball: number)
	local s = Lottery.state
	local at = table.find(s.balls, ball)
	if not at then
		return
	end
	table.remove(s.balls, at)
	s.ball = ball
	step("lift")
end

local function finish()
	release()
	Lottery.state.ball = nil
	turn += 1
	Lottery.state.step, Lottery.state.at = "done", now()
	hooks.finished(result)
	hooks.changed()
end

function step(name: string)
	turn += 1
	local s = Lottery.state
	local times = Config.Draft.Lottery
	s.step, s.at = name, now()
	if name == "ready" then
		s.ball, s.team = nil, nil
		if nextPicker and nextPicker.Parent then
			bring(nextPicker)
		end
		nextPicker = nil
		s.nextPicker = nil
		if not picker then
			if auto then
				later(1, function()
					step("reach")
				end)
			else
				s.step = "wait"
			end
		else
			later(times.SecondsToStart, function()
				step("reach")
			end)
		end
	elseif name == "reach" then
		later(if picker then times.SecondsToGrab else 2, function()
			take(s.balls[Random.new():NextInteger(1, #s.balls)])
		end)
	elseif name == "lift" then
		later(1.8, function()
			step("open")
		end)
	elseif name == "open" then
		later(3.3, function()
			step("unroll")
		end)
	elseif name == "unroll" then
		-- The stage knows the team from here on. The screens wait until the banner is over their head.
		local n = #s.shown + 1
		s.team, s.place = inside[s.ball], if s.firstIsLast then s.total - n + 1 else n
		later(3.3, function()
			step("show")
		end)
	elseif name == "show" then
		local team, spot = s.team, s.place
		result[spot] = team
		table.insert(s.shown, { place = spot, team = team })
		-- A team that's been drawn is done, so any other balls it had come out of the bowl.
		for i = #s.balls, 1, -1 do
			if inside[s.balls[i]] == team then
				table.remove(s.balls, i)
			end
		end
		chances()
		hooks.moment({ team = team, place = spot })
		later(times.SecondsToShow, function()
			step("down")
		end)
	elseif name == "down" then
		later(1.8, function()
			if #s.balls == 0 then
				finish()
			else
				step("ready")
			end
		end)
	end
	hooks.changed()
end

-- ---------------------------------------------------------------- controls
local away: Instance?, awayFrom: Instance? = nil, nil -- the podium, while the bowl has its place
local function bringOut()
	local hall = workspace:FindFirstChild("DraftHall")
	local template = Shared:FindFirstChild("LotterySet")
	if hall and template and not set then
		local copy = template:Clone() :: Model
		copy.Parent = hall
		set = copy
		-- The bowl goes center stage, so the podium makes way.
		local podium = hall:FindFirstChild("Podium", true)
		if podium then
			away, awayFrom = podium, podium.Parent
			podium.Parent = nil
		end
	end
end

local function putAway()
	if set then
		set:Destroy()
		set = nil
	end
	if away then
		away.Parent = awayFrom
		away, awayFrom = nil, nil
	end
end

-- Overflow rooms copy what the main room shows, bowl and all. There's nobody at the bowl there; the balls move by themselves.
function Lottery.mirror(state: any)
	Lottery.state = state
	if state then
		bringOut()
	else
		putAway()
	end
end

-- teams: every code in the draft. balls: how many each team has in the bowl (1 if it isn't in there).
function Lottery.start(teams: { string }, balls: { [string]: number }, firstIsLast: boolean): (boolean, string?)
	local bag = {}
	for _, code in teams do
		for _ = 1, balls[code] or 1 do
			table.insert(bag, code)
		end
	end
	if #bag > MAX_BALLS then
		return false, `That's {#bag} balls. The bowl holds {MAX_BALLS}.`
	end
	Random.new():Shuffle(bag)
	Lottery.stop()
	inside, result = {}, {}
	local ids = {}
	for i, code in bag do
		inside[i] = code
		ids[i] = i
	end
	bringOut()
	auto = false
	Lottery.state = { step = "wait", at = now(), total = #teams, teams = table.clone(teams), balls = ids, shown = {}, odds = {}, firstIsLast = firstIsLast }
	chances()
	return true
end

function Lottery.stop()
	turn += 1
	release()
	nextPicker = nil
	Lottery.state = nil
	inside, result = {}, {}
	putAway()
end

-- Puts someone at the bowl. Between balls they step up right away; otherwise they're next.
function Lottery.choose(player: Player): (boolean, string?)
	local s = Lottery.state
	if not Lottery.running() then
		return false, "Bring out the bowl first."
	end
	if not player.Character then
		return false, `{player.Name} is still loading.`
	end
	auto = false
	if s.step == "wait" or s.step == "ready" then
		if picker == player then
			return false, `{player.Name} is already at the bowl.`
		end
		nextPicker = player
		step("ready")
		return true, `{player.Name} is at the bowl.`
	end
	nextPicker = player
	s.nextPicker = player.Name
	hooks.changed()
	return true, `{player.Name} draws the next ball.`
end

-- Draws the rest with nobody at the bowl.
function Lottery.byItself(): (boolean, string?)
	if not Lottery.running() then
		return false, "Bring out the bowl first."
	end
	auto = true
	nextPicker = nil
	local waiting = Lottery.state.step == "wait" or Lottery.state.step == "ready" or Lottery.state.step == "reach"
	release()
	if waiting then
		step("ready")
	end
	return true, "The rest are drawn automatically."
end

-- ---------------------------------------------------------------- what the person at the bowl does
function Lottery.closeEyes(player: Player): (boolean, string?)
	if player ~= picker or Lottery.state.step ~= "ready" then
		return false
	end
	step("reach")
	return true
end

function Lottery.grab(player: Player, ball: any): (boolean, string?)
	if player ~= picker or Lottery.state.step ~= "reach" or type(ball) ~= "number" or not table.find(Lottery.state.balls, ball) then
		return false
	end
	take(ball)
	return true
end

function Lottery.pass(player: Player): (boolean, string?)
	if player ~= picker or not (Lottery.state.step == "ready" or Lottery.state.step == "reach") then
		return false
	end
	release()
	step("ready")
	return true, "Thanks anyway!"
end

function Lottery.forget(player: Player)
	if nextPicker == player then
		nextPicker = nil
		if Lottery.state then
			Lottery.state.nextPicker = nil
		end
	end
	if picker == player then
		picker = nil
		cameFrom = nil
		local s = Lottery.state
		if s then
			s.picker = nil
			if s.step == "ready" or s.step == "reach" then
				step("ready")
			else
				hooks.changed()
			end
		end
	end
end

-- Someone at the bowl who respawns goes straight back to it.
local function watch(player: Player)
	player.CharacterAdded:Connect(function(character)
		if picker == player then
			character:WaitForChild("HumanoidRootPart", 10)
			place(player)
		end
	end)
end

-- hooks: changed(), finished(order), moment(data)
function Lottery.setup(given: any)
	hooks = given
	Players.PlayerAdded:Connect(watch)
	for _, player in Players:GetPlayers() do
		watch(player)
	end
	-- The hand moves on everyone's screen as it moves for the person drawing.
	local last = 0
	Hand.OnServerEvent:Connect(function(player: Player, x: any, y: any)
		local t = os.clock()
		if player ~= picker or not Lottery.state or Lottery.state.step ~= "reach" or t - last < 0.03 then
			return
		end
		if type(x) ~= "number" or type(y) ~= "number" or x ~= x or y ~= y then
			return
		end
		last = t
		Hand:FireAllClients(math.clamp(x, -1, 1), math.clamp(y, -1, 1))
	end)
end

return Lottery
