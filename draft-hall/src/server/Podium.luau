--!strict
-- The team owner on stage: brought to the podium when their team's pick is in, and back to where they were once the
-- hall has seen it. They can walk around the whole time; anyone who has left the stage by then is left alone.
local Players = game:GetService("Players")

local Podium = {}

local FRONT = -52 -- the edge of the stage; it runs away from the seats, toward -Z

type Visit = { player: Player, character: Model, seat: Seat?, from: CFrame }
local visit: Visit? = nil
local turn = 0

local function parts(player: Player): (Model?, Humanoid?, BasePart?)
	local character = player.Character
	if not character then
		return nil, nil, nil
	end
	return character, character:FindFirstChildOfClass("Humanoid"), character:FindFirstChild("HumanoidRootPart") :: BasePart?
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

function Podium.down()
	turn += 1
	local v = visit
	visit = nil
	if not v then
		return
	end
	local character, humanoid, root = parts(v.player)
	if character ~= v.character or not humanoid or not root or humanoid.Health <= 0 or root.Position.Z > FRONT then
		return -- left, respawned, or already walked off
	end
	humanoid.Sit = false
	root.CFrame = v.from
	local seat = v.seat
	if seat then
		task.spawn(function()
			task.wait(0.15)
			if v.player.Character == character and not seat.Occupant and not seat.Disabled then
				seat:Sit(humanoid)
			end
		end)
	end
end

-- Returns whether they're on their way up.
function Podium.up(player: Player): boolean
	if visit and visit.player == player and player.Character == visit.character then
		turn += 1 -- two picks in a row: they stay
		return true
	end
	Podium.down()
	local hall = workspace:FindFirstChild("DraftHall")
	local riser = hall and hall:FindFirstChild("PodiumRiser", true) :: BasePart?
	local character, humanoid, root = parts(player)
	if not riser or not character or not humanoid or not root or humanoid.Health <= 0 then
		return false
	end
	local seat = humanoid.SeatPart
	local mine: Visit = { player = player, character = character, seat = if seat and seat:IsA("Seat") then seat else nil, from = root.CFrame }
	visit = mine
	humanoid.Sit = false
	task.spawn(function()
		task.wait(0.15) -- the seat has to let go first
		if visit ~= mine or not root.Parent then
			return
		end
		local up = if humanoid.RigType == Enum.HumanoidRigType.R6 then 3 else humanoid.HipHeight + root.Size.Y / 2
		-- Behind the podium, facing the seats.
		root.CFrame = CFrame.new(riser.Position + Vector3.new(0, riser.Size.Y / 2 + up, 0.5)) * CFrame.Angles(0, math.pi, 0)
	end)
	return true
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
	if visit and visit.player == player then
		turn += 1
		visit = nil
	end
end

return Podium
