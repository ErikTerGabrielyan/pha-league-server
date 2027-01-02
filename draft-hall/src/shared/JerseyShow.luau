--!strict
-- The jersey held up on stage, on this player's screen. The server only says who holds it, for which team and since when
-- (attributes on the hall), and whether someone holds the other side; the jersey itself is made here from the team's shirt.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local Shared = script.Parent
local Jersey = require(Shared.Jersey)
local Pose = require(Shared.Pose)
local Ui = require(Shared.Ui)

local JerseyShow = {}

local W = Jersey.W

local state: any = nil
local key = ""
local model: Model? = nil
local guis: { SurfaceGui } = {}
local posed: { Model } = {}

local function clear()
	if model then
		model:Destroy()
		model = nil
	end
	for _, g in guis do
		g:Destroy()
	end
	guis = {}
	for _, m in posed do
		Pose.relax(m)
	end
	posed = {}
end

local function make(team: any)
	local m = Jersey.make(team, "Home")
	if not m then
		return
	end
	m.Name = "HeldJersey"
	-- A soft light from the crowd's side, so faces and the jersey aren't lit only from above.
	local lamp = Ui.new("Part", {
		Name = "PhotoLight", Size = Vector3.one, Transparency = 1, Anchored = true, CanCollide = false, CanQuery = false, CanTouch = false, CastShadow = false,
	}, m)
	Ui.new("SpotLight", { Face = Enum.NormalId.Front, Angle = 45, Range = 45, Brightness = 1.8, Color = Color3.fromRGB(255, 246, 235), Shadows = false }, lamp)
	m.Parent = workspace
	model = m
	guis = Jersey.prints(m, team, "Home", Enum.NormalId.Front, Players.LocalPlayer:WaitForChild("PlayerGui"))
end

function JerseyShow.set(newState: any)
	state = newState
end

local function characterOf(userId: any): (Model?, BasePart?)
	local character: Instance? = nil
	if userId == 0 then
		local hall = workspace:FindFirstChild("DraftHall")
		character = hall and hall:FindFirstChild("StandIn")
	elseif type(userId) == "number" then
		local player = Players:GetPlayerByUserId(userId)
		character = player and player.Character
	end
	return character :: Model?, (character and character:FindFirstChild("HumanoidRootPart")) :: BasePart?
end

type Holder = { model: Model, root: BasePart }

-- Who is holding it, and for how long. The first one is on the crowd's left.
local function holders(): ({ Holder }, number)
	local hall = workspace:FindFirstChild("DraftHall")
	local code, at = hall and hall:GetAttribute("JerseyTeam"), hall and hall:GetAttribute("JerseyAt")
	local entry = if state and state.rosters and type(code) == "string" then state.rosters[code] else nil
	local list: { Holder } = {}
	if hall and entry and type(at) == "number" then
		for _, name in { "JerseyBy", "JerseyWith" } do
			local character, root = characterOf(hall:GetAttribute(name))
			if character and root then
				table.insert(list, { model = character, root = root })
			end
		end
	end
	local now = if #list > 0 then `{code}{at}` else ""
	if now ~= key then
		key = now
		clear()
		if now ~= "" then
			make(entry.team)
		end
	end
	return list, if now ~= "" then workspace:GetServerTimeNow() - (at :: number) else 0
end

-- The top middle of the jersey, facing the way they face.
local function hang(list: { Holder }): CFrame
	local first = list[1].root.CFrame
	if #list == 1 then
		return first * CFrame.new(0, 0.85, -1.75)
	end
	local middle = (first.Position + list[2].root.Position) / 2
	return first.Rotation + middle + first.LookVector * 1.75 + Vector3.new(0, 0.85, 0)
end

local function shoulder(who: Holder, side: string): Vector3
	local j = Pose.joint(who.model, "Torso", side .. " Shoulder") or Pose.joint(who.model, side .. "UpperArm", side .. "Shoulder")
	return if j then (j.from.CFrame * j.c0).Position else who.root.Position
end

function JerseyShow.start()
	RunService.PreSimulation:Connect(function()
		local list, t = holders()
		if #list == 0 then
			return
		end
		posed = {}
		local top, w = hang(list), math.clamp(t / 0.4, 0, 1)
		for i, who in list do
			table.insert(posed, who.model)
			local right, left = (top * CFrame.new(W / 2 - 0.1, 0, 0)).Position, (top * CFrame.new(-W / 2 + 0.1, 0, 0)).Position
			local rightWay, leftWay = nil :: Vector3?, nil :: Vector3?
			if #list == 1 then
				rightWay, leftWay = right - shoulder(who, "Right"), left - shoulder(who, "Left")
			elseif i == 1 then -- one corner each, with the arm nearest the jersey
				leftWay = right - shoulder(who, "Left")
			else
				rightWay = left - shoulder(who, "Right")
			end
			Pose.arms(who.model, who.root.CFrame.RightVector, rightWay, leftWay, w)
		end
	end)
	RunService.RenderStepped:Connect(function()
		local list, t = holders()
		local m = model
		if not m or #list == 0 then
			return
		end
		-- It drops open from the shoulders, then hangs with a little sway.
		local open = 1 - (1 - math.clamp(t / 0.5, 0, 1)) ^ 3
		Jersey.place(m, hang(list) * CFrame.Angles(math.sin(t * 1.6) * 0.03, 0, 0), open, 1)
		local lamp = m:FindFirstChild("PhotoLight") :: BasePart
		lamp.CFrame = CFrame.lookAt(Vector3.new(0, 14, -36), Vector3.new(0, 7.5, -59.5))
	end)
end

return JerseyShow
