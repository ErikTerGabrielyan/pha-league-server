--!strict
-- The live lottery on this player's screen: the balls in the bowl, the arm reaching in, the ball opening and the banners.
-- Everything here is worked out from the step the server is on and the server's clock, so the whole crowd sees the same
-- thing at the same time. Only the person drawing gets the eyes-closed screen.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")

local Shared = script.Parent
local Config = require(Shared.Config) :: any
local Effects = require(Shared.Effects)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color
local Remotes = Shared:WaitForChild("Remotes")
local ActionFunction = Remotes:WaitForChild("Action") :: RemoteFunction
local Hand = Remotes:WaitForChild("Hand") :: UnreliableRemoteEvent

local LotteryShow = {}

local BALL = 0.84
local REACH = 1.8 -- how far from the middle of the bowl a ball floats
local RISE = 0.95 -- and how far up and down
local TOUCH = 0.24 -- how close the hand has to be to a ball, as a share of the bowl
local PEARL, BAND = Color3.fromRGB(244, 241, 232), Color3.fromRGB(251, 227, 12)

local state: any = nil -- the hall's state
local lottery: any = nil
local bowl: BasePart? = nil
local folder: Folder? = nil
local balls: { [number]: Model } = {}
local banners: { [number]: any } = {} -- place -> { board, bar, gui, home, team }
local halves: { top: BasePart, bottom: BasePart, core: BasePart }? = nil
local blindfold: BasePart? = nil
local hand = Vector2.zero -- where the hand is in the bowl, -1 to 1
local handTo = Vector2.zero

local gui: ScreenGui
local toast: (string, Color3) -> ()
local closeUp: TextButton? = nil
local watching = false -- this player chose the close-up
local cameraOurs = false

local function now(): number
	return workspace:GetServerTimeNow()
end

local function ease(x: number): number
	x = math.clamp(x, 0, 1)
	return x * x * (3 - 2 * x)
end

-- ---------------------------------------------------------------- the balls
-- Where a ball floats, from the middle of the bowl. The same on every screen, because it only depends on the time.
local function drift(ball: number, t: number): Vector3
	local a, b, c = ball * 0.618 % 1, ball * 0.371 % 1, ball * 0.733 % 1
	local angle = ball * 2.39996 + t * (0.35 + 0.35 * b) * (if ball % 2 == 0 then 1 else -1)
	local out = REACH * (0.3 + 0.7 * a)
	return Vector3.new(math.cos(angle) * out, RISE * math.sin(t * (0.5 + 0.4 * c) + ball * 1.7), math.sin(angle) * out)
end

-- The same spot seen from above by the person drawing, who faces the crowd: right is -X and away is +Z.
local function seenFromAbove(at: Vector3): Vector2
	return Vector2.new(-at.X / REACH, at.Z / REACH)
end

local function solid(name: string, size: Vector3, color: Color3, material: Enum.Material, shape: Enum.PartType?): BasePart
	return Ui.new("Part", {
		Name = name, Size = size, Color = color, Material = material, Shape = shape or Enum.PartType.Block, Anchored = true,
		CanCollide = false, CanTouch = false, CanQuery = false, CastShadow = false,
		TopSurface = Enum.SurfaceType.Smooth, BottomSurface = Enum.SurfaceType.Smooth,
	}, folder)
end

local function makeBall(): Model
	local m = Ui.new("Model", { Name = "Ball" }, folder)
	local core = solid("Shell", Vector3.one * BALL, PEARL, Enum.Material.SmoothPlastic, Enum.PartType.Ball)
	core.Reflectance = 0.08
	core.Parent = m
	local band = solid("Band", Vector3.new(0.1, BALL + 0.03, BALL + 0.03), BAND, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder)
	band.Parent = m
	return m
end

local function moveBall(m: Model, cf: CFrame)
	(m:FindFirstChild("Shell") :: BasePart).CFrame = cf
	local band = m:FindFirstChild("Band") :: BasePart
	band.CFrame = cf
end

-- ---------------------------------------------------------------- the arm
type Joint = { joint: any, from: BasePart, c0: CFrame, c1: CFrame }

-- Works for R6 and R15, and for both kinds of joint Roblox characters can have.
local function joint(character: Model, partName: string, jointName: string): Joint?
	local limb = character:FindFirstChild(partName)
	local j: any = limb and limb:FindFirstChild(jointName)
	if not j then
		return nil
	end
	if j:IsA("Motor6D") then
		return if j.Part0 then { joint = j, from = j.Part0, c0 = j.C0, c1 = j.C1 } else nil
	elseif j:IsA("AnimationConstraint") and j.Attachment0 and j.Attachment1 then
		return { joint = j, from = j.Attachment0.Parent, c0 = j.Attachment0.CFrame, c1 = j.Attachment1.CFrame }
	end
	return nil
end

-- Turns a limb to face a way in the world, by weight: 0 leaves the animation alone.
local function turn(j: Joint?, want: CFrame, weight: number)
	if j then
		local goal = (j.from.CFrame * j.c0).Rotation:Inverse() * want * j.c1.Rotation
		j.joint.Transform = j.joint.Transform:Lerp(goal, weight)
	end
end

local function pointing(way: Vector3, right: Vector3): CFrame
	local down = way.Unit
	return CFrame.fromMatrix(Vector3.zero, (right - down * right:Dot(down)).Unit, -down)
end

local function character(): (Model?, BasePart?)
	local who = lottery and lottery.picker
	local player = if who then Players:GetPlayerByUserId(tonumber(who.id) :: number) else nil
	local model = player and player.Character
	local root = model and model:FindFirstChild("HumanoidRootPart") :: BasePart?
	return model, root
end

local function handOf(model: Model?): Vector3?
	local r15 = model and model:FindFirstChild("RightHand") :: BasePart?
	if r15 then
		return r15.Position
	end
	local r6 = model and model:FindFirstChild("Right Arm") :: BasePart?
	return if r6 then (r6.CFrame * CFrame.new(0, -r6.Size.Y / 2 - 0.2, 0)).Position else nil
end

local JOINTS = {
	{ "Torso", "Right Shoulder" }, { "Torso", "Left Shoulder" }, { "HumanoidRootPart", "RootJoint" }, { "UpperTorso", "Waist" },
	{ "RightUpperArm", "RightShoulder" }, { "RightLowerArm", "RightElbow" }, { "RightHand", "RightWrist" },
	{ "LeftUpperArm", "LeftShoulder" }, { "LeftLowerArm", "LeftElbow" }, { "LeftHand", "LeftWrist" },
}
local posed: Model? = nil

-- Hands the body back to the character's own animations.
local function relax()
	local model = posed
	posed = nil
	if model and model.Parent then
		for _, x in JOINTS do
			local j = joint(model, x[1], x[2])
			if j then
				j.joint.Transform = CFrame.identity
			end
		end
	end
end

-- Just before physics, after the character's own animation has had its say.
local function pose()
	local model, root = character()
	local step, p = lottery.step, now() - lottery.at
	if posed and (posed ~= model or step == "ready" or step == "wait" or step == "done") then
		relax()
	end
	if not model or not root or not bowl then
		return
	end
	local forward, up, right = root.CFrame.LookVector, Vector3.yAxis, root.CFrame.RightVector
	local lean, rightWay, leftWay = 0, nil :: Vector3?, nil :: Vector3?
	local w = 1
	local into: Vector3
	do
		local arm = joint(model, "Torso", "Right Shoulder") or joint(model, "RightUpperArm", "RightShoulder")
		local shoulder = if arm then (arm.from.CFrame * arm.c0).Position else root.Position + right + up * 0.5
		into = bowl.Position + right * hand.X * REACH * 0.8 + forward * math.max(hand.Y * REACH * 0.8 - 0.3, -0.8) + up * 0.1 - shoulder
	end
	if step == "reach" then
		w = ease(p / 0.8)
		lean, rightWay = 26 * w, into
	elseif step == "lift" then
		local k = ease((p - 0.4) / 1.2)
		lean = 26 * (1 - k)
		rightWay = into.Unit:Lerp((forward * 0.6 + up).Unit, k)
	elseif step == "open" then
		w = 1
		rightWay = (forward + up * 0.2 - right * 0.35).Unit
		leftWay = (forward + up * 0.2 + right * 0.35).Unit
		local k = ease(p / 0.4)
		rightWay = (forward * 0.6 + up).Unit:Lerp(rightWay :: Vector3, k)
	elseif step == "show" then
		rightWay, leftWay = (up + right * 0.45).Unit, (up - right * 0.45).Unit
	elseif step == "down" then
		w = 1 - ease(p / 1.2)
		rightWay, leftWay = (up * 0.4 + forward + right * 0.3).Unit, (up * 0.4 + forward - right * 0.3).Unit
	else
		return
	end
	posed = model
	-- R6 bodies lean all in one piece, so they lean less.
	local r6 = model:FindFirstChild("Torso") ~= nil
	local body = root.CFrame.Rotation * CFrame.Angles(math.rad(if r6 then -lean * 0.65 else -lean), 0, 0)
	if r6 then
		turn(joint(model, "HumanoidRootPart", "RootJoint"), body, w)
	else
		turn(joint(model, "UpperTorso", "Waist"), body, w)
	end
	for _, side in { { rightWay, "Right" }, { leftWay, "Left" } } do
		local way, name = side[1] :: any, side[2] :: string
		if way then
			local aim = pointing(way, right)
			turn(joint(model, "Torso", name .. " Shoulder") or joint(model, name .. "UpperArm", name .. "Shoulder"), aim, w)
			turn(joint(model, name .. "LowerArm", name .. "Elbow"), aim, w)
			turn(joint(model, name .. "Hand", name .. "Wrist"), aim, w)
		end
	end
end

-- ---------------------------------------------------------------- the banners
local function home(place: number): CFrame
	local n = lottery.total
	local gap = math.min(9, 100 / n)
	local base = (bowl :: BasePart).Position
	-- A row along the back of the stage, first pick on the crowd's left.
	return CFrame.new((place - (n + 1) / 2) * gap, base.Y - 3.02 + 4.1, base.Z - 21) * CFrame.Angles(math.rad(-4), 0, 0)
end

local function makeBanner(place: number, code: string): any
	local entry = state.rosters[code]
	local team = entry.team
	local board = solid("Banner", Vector3.new(6, 7.4, 0.14), Util.color(team.Primary), Enum.Material.Fabric)
	local bar = solid("BannerBar", Vector3.new(6.6, 0.26, 0.26), Color3.fromRGB(196, 156, 84), Enum.Material.Metal, Enum.PartType.Cylinder)
	-- The stand it will be set down on is out already.
	local spot = home(place)
	local pole = solid("BannerPole", Vector3.new(0.2, 7.7, 0.2), Color3.fromRGB(196, 156, 84), Enum.Material.Metal)
	pole.CFrame = spot * CFrame.new(0, 0, -0.2)
	local foot = solid("BannerFoot", Vector3.new(2.4, 0.2, 1.4), Color3.fromRGB(46, 30, 22), Enum.Material.Wood)
	foot.CFrame = CFrame.new(spot.Position.X, spot.Position.Y - 4, spot.Position.Z)
	local on = Util.onTeam(team)
	local guis = {}
	for _, face in { Enum.NormalId.Back, Enum.NormalId.Front } do
		local g = Ui.new("SurfaceGui", {
			Name = "LotteryBanner", Adornee = board, Face = face, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
			CanvasSize = Vector2.new(480, 592), LightInfluence = 0, ResetOnSpawn = false,
		}, Players.LocalPlayer:WaitForChild("PlayerGui"))
		local f = Ui.box(g, 0, 0, 480, 592, Util.color(team.Primary))
		Ui.fade(f, 0, 300, 480, 292, Util.color(team.Primary), C.black, 90, 0, 0.35)
		Ui.box(f, 0, 0, 480, 12, on)
		Ui.box(f, 0, 580, 480, 12, on)
		Ui.crest(f, 130, 36, 220, team)
		Ui.text(f, { Text = string.upper(team.City), X = 20, Y = 268, W = 440, Size = 46, Align = "Center", Weight = "medium", Fit = true })
		Ui.text(f, { Text = string.upper(team.Nick), X = 20, Y = 312, W = 440, Size = 92, Align = "Center", Fit = true })
		Ui.text(f, { Text = `PICK {place}`, X = 20, Y = 430, W = 440, Size = 130, Align = "Center", Color = on, Fit = true })
		table.insert(guis, g)
	end
	return { board = board, bar = bar, guis = guis, pole = pole, foot = foot, home = spot, team = code }
end

local function dropBanner(place: number)
	local b = banners[place]
	banners[place] = nil
	b.board:Destroy()
	b.bar:Destroy()
	b.pole:Destroy()
	b.foot:Destroy()
	for _, g in b.guis do
		g:Destroy()
	end
end

local function clearHalves()
	if halves then
		halves.top:Destroy()
		halves.bottom:Destroy()
		halves.core:Destroy()
		halves = nil
	end
end

-- ---------------------------------------------------------------- every frame
local function draw()
	local t = now()
	local step, p = lottery.step, t - lottery.at
	local middle = (bowl :: BasePart).Position
	hand = hand:Lerp(handTo, 0.3)
	local model, root = character()

	for id, m in balls do
		if id ~= lottery.ball then
			local at = drift(id, t)
			moveBall(m, CFrame.new(middle + at) * CFrame.Angles(t * 0.6 + id, id * 1.3, t * 0.4))
		end
	end

	-- The ball that was taken: from where it floated to the hand, then opened between both hands.
	local taken = lottery.ball and balls[lottery.ball]
	local front = if root then root.Position + root.CFrame.LookVector * 1.9 + Vector3.new(0, 0.9, 0) else middle + Vector3.new(0, 4.6, 0)
	if taken and step == "lift" then
		local held = handOf(model) or middle:Lerp(front, ease(p / 1.4))
		moveBall(taken, CFrame.new((middle + drift(lottery.ball, lottery.at)):Lerp(held, ease(p / 0.4))))
	end
	if step == "open" then
		if taken then
			taken:Destroy()
			balls[lottery.ball] = nil
		end
		if not halves then
			local size = BALL * 1.3
			halves = {
				top = solid("Half", Vector3.one * size, PEARL, Enum.Material.SmoothPlastic, Enum.PartType.Ball),
				bottom = solid("Half", Vector3.one * size * 0.99, BAND, Enum.Material.SmoothPlastic, Enum.PartType.Ball),
				core = solid("Core", Vector3.one * size * 0.8, Color3.fromRGB(255, 246, 214), Enum.Material.Neon, Enum.PartType.Ball),
			}
			Ui.new("PointLight", { Range = 14, Brightness = 0, Color = Color3.fromRGB(255, 238, 190) }, (halves :: any).core)
		end
		local h = halves :: any
		-- It rattles, then comes apart.
		local shake = if p < 1.4 then math.sin(p * 40) * 0.05 * p else 0
		local open = ease((p - 1.4) / 0.8)
		local at = CFrame.new(front + Vector3.new(shake, 0, 0))
		h.top.CFrame = at * CFrame.new(0, open * 0.8, 0)
		h.bottom.CFrame = at * CFrame.new(0, -open * 0.5, 0)
		h.core.CFrame = at
		h.core.Size = Vector3.one * BALL * (1 + open * 0.5)
		h.core:FindFirstChildOfClass("PointLight").Brightness = open * 6
	elseif halves then
		clearHalves()
	end

	-- Banners: the newest is held up, then set down with the others.
	for place, b in banners do
		local cf, wide = b.home, 1
		if place == lottery.place and (step == "show" or step == "down") then
			local held = CFrame.new((if root then root.Position + root.CFrame.LookVector * 0.7 + Vector3.new(0, 2.5, 0) else middle + Vector3.new(0, 3, 0)) + Vector3.new(0, 3.7, 0))
			if step == "show" then
				cf = held
				wide = math.max(0.02, ease(p / 0.5))
			else
				local k = ease(p / 1.6)
				cf = held:Lerp(b.home, k) + Vector3.new(0, math.sin(k * math.pi) * 3, 0)
			end
		end
		b.board.Size = Vector3.new(6 * wide, 7.4, 0.14)
		b.board.CFrame = cf
		b.bar.CFrame = cf * CFrame.new(0, 3.75, 0)
	end

	-- The crowd can see that they aren't looking.
	local head = model and model:FindFirstChild("Head") :: BasePart?
	if head and (step == "reach" or (step == "lift" and p < 1)) then
		if not blindfold then
			blindfold = solid("Blindfold", Vector3.new(1.3, 0.34, 1.3), Color3.fromRGB(16, 16, 20), Enum.Material.SmoothPlastic, Enum.PartType.Block)
		end
		(blindfold :: BasePart).CFrame = head.CFrame * CFrame.new(0, head.Size.Y * 0.2, 0)
	elseif blindfold then
		blindfold:Destroy()
		blindfold = nil
	end
end

-- ---------------------------------------------------------------- the person drawing
local mine: { root: Frame, lids: { Frame }, dark: TextButton, dish: Frame, hand: Frame, glow: { [number]: Frame }, line: TextLabel, card: Frame, title: TextLabel }? = nil
local touching: number? = nil
local lastSent = 0
local sentStep: number? = nil

local function ask(name: string, arg: any?)
	task.spawn(function()
		local sent, ok, text = pcall(function()
			return ActionFunction:InvokeServer(name, arg)
		end)
		if not sent then
			toast("That didn't reach the server. Try again.", C.bad)
		elseif text then
			toast(text, if ok then C.good else C.bad)
		end
	end)
end

local DISH = 440

local grabbed = 0
local function grab()
	if touching and os.clock() - grabbed > 0.3 then -- a double click is one grab
		grabbed = os.clock()
		ask("lotteryGrab", touching)
	end
end

local function moveHand(position: Vector2)
	if not mine then
		return
	end
	local dish = mine.dish
	local size = math.max(dish.AbsoluteSize.X, 1)
	local center = dish.AbsolutePosition + dish.AbsoluteSize / 2
	local at = (position - center) / (size / 2)
	at = Vector2.new(at.X, -at.Y) -- up on the screen is away from you
	handTo = if at.Magnitude > 1 then at.Unit else at
end

local function buildMine(): any
	local root = Ui.new("Frame", { Name = "LotteryHands", BackgroundTransparency = 1, Size = UDim2.fromScale(1, 1), ZIndex = 20 }, gui)
	-- Bigger than the screen, because the HUD stops below Roblox's top bar and left a strip to peek through.
	local shut = Ui.new("Frame", {
		Name = "Eyelids", BackgroundTransparency = 1, AnchorPoint = Vector2.new(0.5, 0.5), Position = UDim2.fromScale(0.5, 0.5),
		Size = UDim2.new(1, 600, 1, 400), ZIndex = 20,
	}, root)
	local lids = {}
	for i = 0, 1 do
		local lid = Ui.new("Frame", {
			Name = "Lid", BackgroundColor3 = Color3.new(), BorderSizePixel = 0, AnchorPoint = Vector2.new(0, i), Position = UDim2.fromScale(0, i),
			Size = UDim2.fromScale(1, 0), ZIndex = 20,
		}, shut)
		table.insert(lids, lid)
	end
	local dark = Ui.new("TextButton", { Name = "Dark", Text = "", BackgroundTransparency = 1, AutoButtonColor = false, Size = UDim2.fromScale(1, 1), Visible = false, ZIndex = 21 }, root)
	-- Sized to fit whatever they're on.
	local middle = Ui.box(dark, 0, 0, 900, 620)
	middle.AnchorPoint = Vector2.new(0.5, 0.5)
	middle.Position = UDim2.fromScale(0.5, 0.5)
	local camera = workspace.CurrentCamera
	local v = camera.ViewportSize
	Ui.new("UIScale", { Scale = math.clamp(math.min((v.Y - 20) / 620, (v.X - 20) / 900), 0.3, 1.4) }, middle)
	local dish = Ui.box(middle, 0, 0, DISH, DISH, C.black, 1)
	dish.AnchorPoint = Vector2.new(0.5, 0.5)
	dish.Position = UDim2.fromScale(0.5, 0.5)
	Ui.new("UIStroke", { Color = Color3.fromRGB(70, 80, 100), Thickness = 2, Transparency = 0.5 }, dish)
	Ui.round(dish, DISH / 2)
	local title = Ui.text(middle, { Text = "YOUR EYES ARE CLOSED", X = 0, Y = 0, W = 900, Size = 44, Align = "Center" })
	title.AnchorPoint = Vector2.new(0.5, 0)
	title.Position = UDim2.new(0.5, 0, 0.5, -DISH / 2 - 84)
	local line = Ui.text(middle, { Text = "", X = 0, Y = 0, W = 900, Size = 30, Align = "Center", Color = C.muted, Weight = "medium" })
	line.AnchorPoint = Vector2.new(0.5, 0)
	line.Position = UDim2.new(0.5, 0, 0.5, DISH / 2 + 22)
	local mark = Ui.box(dish, 0, 0, 46, 46, C.text, 0.72)
	mark.AnchorPoint = Vector2.new(0.5, 0.5)
	mark.ZIndex = 23
	Ui.round(mark, 23)
	Ui.new("UIStroke", { Color = C.text, Thickness = 2, Transparency = 0.2 }, mark)

	local card = Ui.box(root, 0, 0, 460, 150, C.bg, 0.05)
	card.AnchorPoint = Vector2.new(0.5, 1)
	card.Position = UDim2.new(0.5, 0, 1, -64)
	Ui.new("UIScale", { Scale = math.clamp(math.min(v.Y / 700, (v.X - 20) / 460), 0.5, 1.25) }, card)
	Ui.round(card, 10)
	local top = Ui.text(card, { Text = "", X = 20, Y = 10, W = 420, Size = 30, Align = "Center", Fit = true })
	top.Name = "Title"
	local function button(text: string, x: number, w: number, color: Color3, click: () -> ())
		local b = Ui.new("TextButton", {
			Text = text, Position = UDim2.fromOffset(x, 62), Size = UDim2.fromOffset(w, 68), BorderSizePixel = 0, BackgroundColor3 = color,
			TextColor3 = Util.ink(color), FontFace = Ui.fonts.bold, TextSize = 28, AutoButtonColor = true,
		}, card)
		Ui.round(b, 8)
		b.Activated:Connect(click)
	end
	button("Close your eyes", 20, 300, C.accent, function()
		ask("lotteryEyes")
	end)
	button("Pass", 332, 108, C.light, function()
		ask("lotteryPass")
	end)

	dark.InputChanged:Connect(function(input)
		if input.UserInputType == Enum.UserInputType.MouseMovement or input.UserInputType == Enum.UserInputType.Touch then
			moveHand(Vector2.new(input.Position.X, input.Position.Y))
		end
	end)
	dark.InputBegan:Connect(function(input)
		if input.UserInputType == Enum.UserInputType.Touch then
			moveHand(Vector2.new(input.Position.X, input.Position.Y))
		end
	end)
	dark.Activated:Connect(grab)
	return { root = root, lids = lids, dark = dark, dish = dish, hand = mark, glow = {}, line = line, card = card, title = top }
end

local function eyes(closed: boolean, seconds: number)
	if mine then
		for _, lid in mine.lids do
			TweenService:Create(lid, TweenInfo.new(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.InOut), { Size = UDim2.fromScale(1, if closed then 0.5 else 0) }):Play()
		end
	end
end

-- Feeling around in the dark: a ball only shows once the hand is almost on it.
local function feel(t: number)
	local m = mine :: any
	local best, near = nil, TOUCH
	for _, id in lottery.balls do
		local at = seenFromAbove(drift(id, t))
		local d = (at - hand).Magnitude
		local dot = m.glow[id]
		if d < TOUCH * 2 then
			if not dot then
				dot = Ui.box(m.dish, 0, 0, 74, 74, PEARL, 1)
				dot.AnchorPoint = Vector2.new(0.5, 0.5)
				dot.ZIndex = 22
				Ui.round(dot, 37)
				m.glow[id] = dot
			end
			dot.Position = UDim2.fromScale(0.5 + at.X / 2, 0.5 - at.Y / 2)
			dot.BackgroundTransparency = 0.35 + 0.65 * math.clamp(d / (TOUCH * 2), 0, 1)
			dot.BackgroundColor3 = PEARL
		elseif dot then
			dot:Destroy()
			m.glow[id] = nil
		end
		if d < near then
			best, near = id, d
		end
	end
	if best and m.glow[best] then
		m.glow[best].BackgroundColor3 = BAND
		m.glow[best].BackgroundTransparency = 0.15
	end
	touching = best
	m.hand.Position = UDim2.fromScale(0.5 + hand.X / 2, 0.5 - hand.Y / 2)
	m.line.Text = if best then `You've got hold of one. {if UserInputService.MouseEnabled then "Click to take it." else "Let go to take it."}` else "Move your hand around and feel for a ball."
	m.line.TextColor3 = if best then BAND else C.muted
	if t - lastSent > 0.06 then
		lastSent = t
		Hand:FireServer(handTo.X, handTo.Y)
	end
end

local function isMe(): boolean
	return lottery ~= nil and lottery.picker ~= nil and lottery.picker.id == tostring(Players.LocalPlayer.UserId)
end

local function view(eye: Vector3, target: Vector3)
	local camera = workspace.CurrentCamera
	camera.CameraType = Enum.CameraType.Scriptable
	local goal = CFrame.lookAt(eye, target)
	camera.CFrame = if cameraOurs then camera.CFrame:Lerp(goal, 0.12) else goal
	cameraOurs = true
end

local function giveBackCamera()
	if cameraOurs then
		cameraOurs = false
		workspace.CurrentCamera.CameraType = Enum.CameraType.Custom
	end
end

local function drawMine(t: number)
	local step, p = lottery.step, t - lottery.at
	if isMe() then
		if not mine then
			mine = buildMine()
			sentStep = nil
		end
		local m = mine :: any
		if sentStep ~= lottery.at then
			sentStep = lottery.at
			eyes(step == "reach", if step == "reach" then 0.7 else 0.4)
			hand, handTo = Vector2.zero, if step == "reach" then Vector2.zero else handTo
			for _, dot in m.glow do
				dot:Destroy()
			end
			m.glow = {}
		end
		m.card.Visible = step == "ready"
		m.title.Text = `You're drawing ball {#lottery.shown + 1} of {lottery.total}`
		m.dark.Visible = step == "reach" and p > 0.7
		if m.dark.Visible then
			feel(t)
		end
		local middle = (bowl :: BasePart).Position
		if step == "ready" or step == "reach" then
			view(middle + Vector3.new(0, 6, -1), middle) -- over the bowl, in front of their own head
		elseif step == "show" or step == "down" then
			view(middle + Vector3.new(3, 4, 17), middle + Vector3.new(0, 5, -3))
		else
			view(middle + Vector3.new(2, 2.5, 7), middle + Vector3.new(0, 2.4, -3))
		end
	else
		if mine then
			mine.root:Destroy()
			mine = nil
			touching = nil
			giveBackCamera()
		end
		if watching then
			local middle = (bowl :: BasePart).Position
			if step == "show" or step == "down" then
				view(middle + Vector3.new(3, 5, 14), middle + Vector3.new(0, 4.6, -2.5))
			else
				view(middle + Vector3.new(3, 2.8, 7), middle + Vector3.new(0, 1.1, -1.4))
			end
		end
	end
end

-- ---------------------------------------------------------------- the voice
local voice: Instance? = nil

-- Reads the banner out loud. Every player's own game says it, so it follows their sound setting; if Roblox's
-- text-to-speech is busy or off, everything else carries on.
function LotteryShow.announce(team: any, place: number)
	if not Config.Draft.Lottery.Voice or not Effects.soundOn then
		return
	end
	if voice then
		voice:Destroy()
	end
	local holder = Ui.new("Folder", { Name = "LotteryVoice" }, SoundService)
	voice = holder
	task.spawn(function()
		pcall(function()
			local speech = Ui.new("AudioTextToSpeech", {
				Name = "Speech", VoiceId = Config.Draft.Lottery.VoiceId, Volume = 2,
				Text = if place == 1 then `With the first pick in the draft: the {team.Name}!` else `Pick number {place}: the {team.Name}!`,
			}, holder)
			local out = Ui.new("AudioDeviceOutput", {}, holder)
			Ui.new("Wire", { SourceInstance = speech, TargetInstance = out }, holder)
			speech:LoadAsync()
			speech:Play()
		end)
	end)
end

-- ---------------------------------------------------------------- starting and stopping
local function clear()
	for _, m in balls do
		m:Destroy()
	end
	balls = {}
	for place in table.clone(banners) do
		dropBanner(place)
	end
	clearHalves()
	if blindfold then
		blindfold:Destroy()
		blindfold = nil
	end
	if mine then
		mine.root:Destroy()
		mine = nil
	end
	if folder then
		folder:Destroy()
		folder = nil
	end
	relax()
	watching = false
	giveBackCamera()
	bowl = nil
end

local function findBowl(): BasePart?
	local hall = workspace:FindFirstChild("DraftHall")
	local set = hall and hall:FindFirstChild("LotterySet")
	return if set then set:FindFirstChild("Bowl") :: BasePart else nil
end

local function sync()
	if not folder then
		folder = Ui.new("Folder", { Name = "LotteryShow" }, workspace)
	end
	local want = {}
	for _, id in lottery.balls do
		want[id] = true
	end
	if lottery.ball and (lottery.step == "lift") then
		want[lottery.ball] = true
	end
	for id, m in table.clone(balls) do
		if not want[id] then
			m:Destroy()
			balls[id] = nil
		end
	end
	for id in want do
		if not balls[id] then
			balls[id] = makeBall()
		end
	end
	local placed = {}
	for _, s in lottery.shown do
		placed[s.place] = s.team
	end
	for place, b in table.clone(banners) do
		if placed[place] ~= b.team then
			dropBanner(place)
		end
	end
	for place, code in placed do
		if not banners[place] and state.rosters[code] then
			banners[place] = makeBanner(place, code)
		end
	end
end

function LotteryShow.set(newState: any)
	state = newState
	lottery = state.draft and state.draft.lottery
	if closeUp then
		closeUp.Visible = lottery ~= nil and lottery.step ~= "done" and not isMe()
	end
	if not lottery then
		if folder then
			clear()
		end
		return
	end
	if lottery.step == "done" then
		watching = false
		if not isMe() then
			giveBackCamera()
		end
	end
	bowl = bowl or findBowl()
	if bowl and bowl.Parent then
		sync()
	end
end

function LotteryShow.start(screen: ScreenGui, addButton: (string, () -> ()) -> TextButton, say: (string, Color3) -> ())
	gui, toast = screen, say
	closeUp = addButton("Watch the bowl", function()
		watching = not watching
		if not watching then
			giveBackCamera()
		end
	end)
	closeUp.Visible = false
	Hand.OnClientEvent:Connect(function(x: number, y: number)
		if not isMe() then -- the person drawing already sees their own hand, sooner
			handTo = Vector2.new(x, y)
		end
	end)
	-- Controller: left stick moves the hand, A takes the ball.
	UserInputService.InputChanged:Connect(function(input)
		if mine and mine.dark.Visible and input.KeyCode == Enum.KeyCode.Thumbstick1 then
			local at = Vector2.new(input.Position.X, input.Position.Y)
			handTo = if at.Magnitude > 1 then at.Unit else at
		end
	end)
	UserInputService.InputBegan:Connect(function(input)
		if not mine or input.KeyCode ~= Enum.KeyCode.ButtonA then
			return
		end
		if mine.dark.Visible then
			grab()
		elseif lottery and lottery.step == "ready" then
			ask("lotteryEyes")
		end
	end)
	RunService.PreSimulation:Connect(function()
		if lottery and bowl then
			pose()
		end
	end)
	RunService.RenderStepped:Connect(function()
		if not lottery then
			return
		end
		if bowl and not bowl:IsDescendantOf(workspace) then
			bowl = nil -- a new lottery brings out a new one
		end
		if not bowl then
			-- The set can arrive a moment after the news of it.
			bowl = findBowl()
			if bowl then
				sync()
			end
			return
		end
		draw()
		drawMine(now())
	end)
end

return LotteryShow
