--!strict
-- The people on show: the drafted player's avatar on stage, and the mannequins wearing every team's kits.
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))

local Stage = {}

local current: Model? = nil
local double: Model? = nil
local turn = 0

local function build(description: HumanoidDescription): Model?
	local ok, model = Util.load(Players, "CreateHumanoidModelFromDescription", description, Enum.HumanoidRigType.R6)
	if not ok or not model then
		warn("[DraftHall] couldn't build a character:", model)
		return nil
	end
	local humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
	humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None
	humanoid.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff
	humanoid.BreakJointsOnDeath = false
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	root.Anchored = true
	for _, d in model:GetDescendants() do
		if d:IsA("BasePart") then
			d.CanCollide = false
			d.CanTouch = false
			d.CanQuery = false
		elseif d:IsA("BaseScript") then
			d:Destroy()
		end
	end
	return model
end

function Stage.mannequin(team: any, which: string): Model?
	local description = Instance.new("HumanoidDescription")
	local skin = Color3.fromRGB(163, 162, 165)
	for _, part in { "HeadColor", "TorsoColor", "LeftArmColor", "RightArmColor", "LeftLegColor", "RightLegColor" } do
		(description :: any)[part] = skin
	end
	local model = build(description)
	if model then
		model.Name = `{team.Code} {which}`
		Ui.dress(model, team, which)
	end
	return model
end

-- Leaves a blank figure where the screens can copy it for their jersey views.
function Stage.shareFigure()
	local figure = Stage.mannequin({ Code = "Blank", Primary = "#A3A2A5", Secondary = "#A3A2A5" }, "Home")
	if figure then
		figure.Name = "Figure"
		figure.Parent = Shared
	end
end

-- The drafted player at life size, for the jersey photo when they aren't in the server. False if another pick came first.
function Stage.standIn(parent: Instance, userId: string, team: any, at: CFrame): boolean
	local mine = turn
	local ok, description = Util.load(Players, "GetHumanoidDescriptionFromUserId", tonumber(userId))
	local model = if ok and description then build(description) else nil
	if not model then
		return false
	end
	if turn ~= mine then
		model:Destroy()
		return false
	end
	model.Name = "StandIn"
	Ui.dress(model, team, "Home")
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	root.CFrame = at
	model.Parent = parent
	double = model
	return true
end

function Stage.clear()
	turn += 1
	if double then
		double:Destroy()
		double = nil
	end
	local old = current
	current = nil
	if old then
		old:Destroy()
	end
end

-- Sinks the big avatar back into its pad, so the player isn't in the jersey photo twice.
function Stage.lower()
	turn += 1 -- one that's still loading stays away too
	local old = current
	current = nil
	local root = old and old:FindFirstChild("HumanoidRootPart") :: BasePart?
	if old and root then
		TweenService:Create(root, TweenInfo.new(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { CFrame = root.CFrame - Vector3.new(0, 12, 0) }):Play()
		task.delay(0.5, old.Destroy, old)
	end
end

-- Raises the player's real avatar on the pad in the team's jersey. Yields while Roblox loads the avatar.
function Stage.show(pad: BasePart, userId: string, team: any, settings: any)
	Stage.clear()
	local mine = turn
	local ok, description = Util.load(Players, "GetHumanoidDescriptionFromUserId", tonumber(userId))
	local model = if ok and description then build(description) else Stage.mannequin(team, "Home")
	if not model then
		return
	end
	if turn ~= mine then -- another pick came in while this one loaded
		model:Destroy()
		return
	end
	current = model
	model.Name = "DraftedPlayer"
	Ui.dress(model, team, "Home")
	pcall(function()
		model:ScaleTo(settings.AvatarScale)
	end)
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	-- The pad is a cylinder on its side, so its thickness is Size.X.
	local top = pad.Position + Vector3.new(0, pad.Size.X / 2 + 3 * settings.AvatarScale, 0)
	-- Characters face -Z; the audience is at +Z.
	local up = CFrame.new(top) * CFrame.Angles(0, math.pi, 0)
	root.CFrame = up * CFrame.new(0, -7 * settings.AvatarScale, 0)
	model.Parent = pad.Parent
	TweenService:Create(root, TweenInfo.new(1.6, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), { CFrame = up }):Play()
	if settings.AvatarAnimation and settings.AvatarAnimation ~= 0 then
		local humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
		local animator = humanoid:FindFirstChildOfClass("Animator") or Instance.new("Animator")
		animator.Parent = humanoid
		local animation = Instance.new("Animation")
		animation.AnimationId = Util.image(settings.AvatarAnimation)
		pcall(function()
			local track = (animator :: Animator):LoadAnimation(animation)
			track.Looped = true
			track:Play()
		end)
	end
end

return Stage
