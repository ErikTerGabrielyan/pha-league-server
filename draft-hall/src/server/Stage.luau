--!strict
-- The people on show: the drafted player's avatar on stage, and the blank figure that jerseys are made from.
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Jersey = require(Shared:WaitForChild("Jersey"))
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))
local Stance = require(script.Parent.Stance)

local Stage = {}

local current: Model? = nil
local double: Model? = nil
local turn = 0

local function build(description: HumanoidDescription, rig: Enum.HumanoidRigType?): Model?
	local ok, model = Util.load(Players, "CreateHumanoidModelFromDescription", description, rig or Enum.HumanoidRigType.R6)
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

-- Leaves a blank figure where the screens can copy it for their jersey views, and the sections for theirs. Yields.
local sharing = false
function Stage.shareFigure(): boolean
	while sharing do
		task.wait(0.1)
	end
	if not Shared:FindFirstChild("Figure") then
		sharing = true
		local figure = Stage.mannequin({ Code = "Blank", Primary = "#A3A2A5", Secondary = "#A3A2A5" }, "Home")
		if figure then
			figure.Name = "Figure"
			figure.Parent = Shared
		end
		sharing = false
	end
	return Shared:FindFirstChild("Figure") ~= nil
end

-- 3D clothes would hide the jersey.
local COVERS = {
	[Enum.AccessoryType.Jacket] = true, [Enum.AccessoryType.Sweater] = true, [Enum.AccessoryType.Shirt] = true, [Enum.AccessoryType.TShirt] = true,
	[Enum.AccessoryType.Pants] = true, [Enum.AccessoryType.Shorts] = true, [Enum.AccessoryType.DressSkirt] = true,
}

-- Their avatar in a team's jersey, standing any way. Yields. nil if Roblox can't load them.
function Stage.figure(userId: string, team: any?, body: string, stance: number): Model?
	local ok, description = Util.load(Players, "GetHumanoidDescriptionFromUserId", tonumber(userId))
	local model = if ok and description then build(description, if body == "R6" then Enum.HumanoidRigType.R6 else Enum.HumanoidRigType.R15) else nil
	if model then
		if team then
			for _, a in model:GetChildren() do
				if a:IsA("Accessory") and COVERS[a.AccessoryType] then
					a:Destroy()
				end
			end
			Ui.dress(model, team, "Home")
		end
		model:SetAttribute("Feet", Stance.strike(model, stance))
	end
	return model
end

-- The player's avatar, in the team's jersey and a pose of their own. The last one is kept, so the stage and the big screen share
-- one load, and it can be made ready before the name is out. Yields. nil if Roblox can't load them.
type Made = { key: string, model: Model?, done: boolean }
local made: Made? = nil

local function posed(userId: string, team: any?, settings: any): Model?
	local key = `{userId}/{if team then team.Code else ""}`
	local old = made
	if old and old.key == key then
		while not old.done do
			task.wait(0.1)
		end
		return if old.model then old.model:Clone() else nil
	end
	local mine: Made = { key = key, model = nil, done = false }
	made = mine
	if old and old.model then
		old.model:Destroy()
		old.model = nil
	end
	local model = Stage.figure(userId, team, settings.AvatarBody, Stance.of(userId))
	mine.done = true
	if not model then
		if made == mine then
			made = nil -- try again next time
		end
		return nil
	end
	local copy = model:Clone()
	if made == mine then
		mine.model = model
	else
		model:Destroy()
	end
	return copy
end

-- Loads the avatar ahead of the reveal. Nothing leaves the server, so nobody can peek.
function Stage.prepare(userId: string, team: any, settings: any)
	local copy = posed(userId, team, settings)
	if copy then
		copy:Destroy()
	end
end

-- Leaves the posed avatar where every player's big screen can copy it. slot keeps the pick and the spotlight apart.
local onScreen: { [string]: { model: Model? } } = {}
function Stage.toScreen(slot: string, userId: string, team: any?, settings: any)
	local mine: { model: Model? } = {}
	local old = onScreen[slot]
	onScreen[slot] = mine
	if old and old.model then
		old.model:Destroy()
	end
	local model = posed(userId, team, settings)
	if not model then
		return
	end
	if onScreen[slot] ~= mine then
		model:Destroy()
		return
	end
	for _, d in model:GetDescendants() do
		if d:IsA("Camera") then
			d:Destroy() -- some old hats have one. Cameras never reach the players, so the count below would be off.
		end
	end
	model.Name = `Hero{slot}`
	model:SetAttribute("Hero", userId)
	model:SetAttribute("Team", if team then team.Code else "")
	model:SetAttribute("Pieces", #model:GetDescendants())
	mine.model = model
	model.Parent = Shared
end

-- The drafted player at life size, for the jersey photo when they aren't in the server. Loads them out of sight and gives back
-- what puts them on stage. Yields. nil if another pick came first or Roblox can't load them.
function Stage.standIn(parent: Instance, userId: string, team: any, at: CFrame): (() -> ())?
	local mine = turn
	local ok, description = Util.load(Players, "GetHumanoidDescriptionFromUserId", tonumber(userId))
	local model = if ok and description then build(description) else nil
	if not model then
		return nil
	end
	if turn ~= mine then
		model:Destroy()
		return nil
	end
	model.Name = "StandIn"
	Ui.dress(model, team, "Home")
	Jersey.crest(model, team, "Home")
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	root.CFrame = at
	double = model
	return function()
		if double == model then
			model.Parent = parent
		end
	end
end

-- The stand-in leaves with the owner.
function Stage.dismiss()
	if double then
		double:Destroy()
		double = nil
	end
end

function Stage.clear()
	turn += 1
	Stage.dismiss()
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
	local animated = settings.AvatarAnimation and settings.AvatarAnimation ~= 0
	local model: Model? = nil
	if animated then
		local ok, description = Util.load(Players, "GetHumanoidDescriptionFromUserId", tonumber(userId))
		model = if ok and description then build(description, if settings.AvatarBody == "R6" then Enum.HumanoidRigType.R6 else Enum.HumanoidRigType.R15) else nil
		if model then
			Ui.dress(model, team, "Home")
		end
	else
		model = posed(userId, team, settings)
	end
	if not model then
		model = Stage.mannequin(team, "Home")
		if not model then
			return
		end
		if not animated then
			model:SetAttribute("Feet", Stance.strike(model, Stance.of(userId)))
		end
	end
	if turn ~= mine then -- another pick came in while this one loaded
		model:Destroy()
		return
	end
	current = model
	model.Name = "DraftedPlayer"
	Jersey.crest(model, team, "Home")
	pcall(function()
		model:ScaleTo(settings.AvatarScale)
	end)
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	-- The pad is a cylinder on its side, so its thickness is Size.X.
	local humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
	local feet: number = model:GetAttribute("Feet") or (if humanoid.RigType == Enum.HumanoidRigType.R6 then 3 else humanoid.HipHeight + root.Size.Y / settings.AvatarScale / 2)
	local top = pad.Position + Vector3.new(0, pad.Size.X / 2 + feet * settings.AvatarScale, 0)
	-- Characters face -Z; the audience is at +Z.
	local up = CFrame.new(top) * CFrame.Angles(0, math.pi, 0)
	root.CFrame = up * CFrame.new(0, -7 * settings.AvatarScale, 0)
	model.Parent = pad.Parent
	TweenService:Create(root, TweenInfo.new(1.6, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), { CFrame = up }):Play()
	if animated then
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
