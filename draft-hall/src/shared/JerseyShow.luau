--!strict
-- The jersey held up on stage, on this player's screen. The server only says who holds it, for which team and since when
-- (attributes on the hall), and whether someone holds the other side; the jersey itself is made here from the team's shirt.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local Shared = script.Parent
local Pose = require(Shared.Pose)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)

local JerseyShow = {}

local W, H, SLEEVE, CUFF, THICK = 2.7, 3, 0.95, 0.85, 0.22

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

-- A flat shirt: the blank figure without its head and legs, squeezed thin. Teams with no jersey picture get one drawn
-- in their colors, with their logo on the chest.
local function make(team: any)
	local figure = Shared:FindFirstChild("Figure")
	if not figure then
		return
	end
	local m = figure:Clone() :: Model
	m.Name = "HeldJersey"
	for _, d in m:GetDescendants() do
		if d:IsA("Motor6D") or d:IsA("Accessory") or d:IsA("Decal") then
			d:Destroy()
		elseif d:IsA("BasePart") then
			d.Anchored, d.CanCollide, d.CanQuery, d.CanTouch = true, false, false, false
			if d.Name ~= "Torso" and d.Name ~= "Left Arm" and d.Name ~= "Right Arm" then
				d.Transparency = 1
			end
		end
	end
	Ui.dress(m, team, "Home")
	-- Under the cloth, so nothing gray shows where the picture is see-through.
	local colors = m:FindFirstChildOfClass("BodyColors") or Ui.new("BodyColors", {}, m)
	local sleeves = Util.color(if team.Home then team.Primary else team.Secondary)
	colors.TorsoColor3 = Util.color(team.Primary)
	colors.LeftArmColor3, colors.RightArmColor3 = sleeves, sleeves
	-- A soft light from the crowd's side, so faces and the jersey aren't lit only from above.
	local lamp = Ui.new("Part", {
		Name = "PhotoLight", Size = Vector3.one, Transparency = 1, Anchored = true, CanCollide = false, CanQuery = false, CanTouch = false, CastShadow = false,
		CFrame = CFrame.lookAt(Vector3.new(0, 14, -34), Vector3.new(0, 7.5, -57.5)),
	}, m)
	Ui.new("SpotLight", { Face = Enum.NormalId.Front, Angle = 45, Range = 45, Brightness = 1.8, Color = Color3.fromRGB(255, 246, 235), Shadows = false }, lamp)
	m.Parent = workspace
	model = m
	if team.Home then
		-- Roblox blurs shirts this close up, so the front of the same picture goes on top at full size.
		-- On the sleeves only the cloth is used: below it the picture is empty, where a player's bare arm would be.
		for name, piece in {
			Torso = { x = 231, y = 74, w = 128, h = 128, size = Vector2.new(540, 600) },
			["Right Arm"] = { x = 217, y = 355, w = 64, h = 43, size = Vector2.new(190, 170) },
			["Left Arm"] = { x = 308, y = 355, w = 64, h = 43, size = Vector2.new(190, 170) },
		} do
			if team.Home.Sleeveless and name ~= "Torso" then
				(m:FindFirstChild(name) :: BasePart).Transparency = 1
				continue
			end
			local g = Ui.new("SurfaceGui", {
				Name = if name == "Torso" then "HeldJerseyFront" else "HeldJerseySleeve", Adornee = m:FindFirstChild(name), Face = Enum.NormalId.Front,
				SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = piece.size, LightInfluence = 1, ResetOnSpawn = false,
			}, Players.LocalPlayer:WaitForChild("PlayerGui"))
			Ui.new("ImageLabel", {
				Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Image = Util.image(team.Home.Shirt),
				ImageRectOffset = Vector2.new(piece.x, piece.y), ImageRectSize = Vector2.new(piece.w, piece.h),
			}, g)
			table.insert(guis, g)
		end
	else
		local color = Util.color(team.Primary)
		local on = if Util.block(team) == color then Util.onTeam(team) else Util.bright(team)
		local g = Ui.new("SurfaceGui", {
			Name = "HeldJerseyFront", Adornee = m:FindFirstChild("Torso"), Face = Enum.NormalId.Front, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
			CanvasSize = Vector2.new(540, 600), LightInfluence = 0.6, ResetOnSpawn = false,
		}, Players.LocalPlayer:WaitForChild("PlayerGui"))
		local f = Ui.box(g, 0, 0, 540, 600, color)
		Ui.box(f, 170, 0, 200, 26, on) -- collar
		Ui.crest(f, 160, 80, 220, team)
		Ui.text(f, { Text = string.upper(team.Nick), X = 30, Y = 320, W = 480, Size = 110, Align = "Center", Color = Util.ink(color), Fit = true })
		Ui.box(f, 0, 470, 540, 26, on)
		Ui.box(f, 0, 512, 540, 12, on)
		Ui.box(f, 0, 576, 540, 24, on)
		table.insert(guis, g)
	end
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
		local h = math.max(0.15, H * open)
		local top = hang(list) * CFrame.Angles(math.sin(t * 1.6) * 0.03, 0, 0)
		local torso = m:FindFirstChild("Torso") :: BasePart
		torso.Size = Vector3.new(W, h, THICK)
		torso.CFrame = top * CFrame.new(0, -h / 2, 0)
		for _, s in { -1, 1 } do
			local arm = m:FindFirstChild(if s == 1 then "Right Arm" else "Left Arm") :: BasePart
			arm.Size = Vector3.new(SLEEVE, math.max(0.15, CUFF * open), THICK * 0.95)
			arm.CFrame = top * CFrame.new(s * (W / 2 - 0.12), -0.12, 0) * CFrame.Angles(0, 0, s * math.rad(32)) * CFrame.new(s * 0.36, -0.3 * open, 0)
		end
	end)
end

return JerseyShow
