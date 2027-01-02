--!strict
-- The live lottery on this player's screen: the balls in the bowl, the arm reaching in, the ball opening and the paper banners.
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
local LotteryBanner = require(Shared.LotteryBanner)
local Pose = require(Shared.Pose)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color
local Remotes = Shared:WaitForChild("Remotes")
local ActionFunction = Remotes:WaitForChild("Action") :: RemoteFunction
local Hand = Remotes:WaitForChild("Hand") :: UnreliableRemoteEvent

local LotteryShow = {}

type Half = { [BasePart]: CFrame }

local BALL = 0.84
local REACH = 1.8 -- how far from the middle of the bowl a ball floats
local RISE = 0.95 -- and how far up and down
local TOUCH = 0.24 -- how close the hand has to be to a ball, as a share of the bowl
local OPEN = BALL * 1.5 -- a ball grows a little on its way up, so the back rows can see it open
local W, H, PAPER = LotteryBanner.W, LotteryBanner.H, LotteryBanner.PAPER
local GOLD = Color3.fromRGB(196, 156, 84)
local PEARL, BAND = Color3.fromRGB(244, 241, 232), Color3.fromRGB(251, 227, 12)

local state: any = nil -- the hall's state
local lottery: any = nil
local bowl: BasePart? = nil
local folder: Folder? = nil
local balls: { [number]: Model } = {}
local banners: { [number]: any } = {} -- place -> the sheet and the stand it ends up on
local opened: { top: Half, bottom: Half, roll: BasePart, ribbon: BasePart, lamp: PointLight }? = nil
local dimmed = false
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

local function moveBall(m: Model, cf: CFrame, size: number?)
	local shell, band = m:FindFirstChild("Shell") :: BasePart, m:FindFirstChild("Band") :: BasePart
	shell.CFrame, band.CFrame = cf, cf
	if size then
		shell.Size, band.Size = Vector3.one * size, Vector3.new(0.1, size + 0.03, size + 0.03)
	end
end

local UPRIGHT = CFrame.Angles(0, 0, math.pi / 2) -- cylinders lie on their side

-- Half a ball, flat side down. Roblox has no such shape, so it's a stack of thin discs.
local function makeHalf(color: Color3): Half
	local half: Half = {}
	local r, n = OPEN / 2, 8
	for i = 1, n do
		local d = 2 * math.sqrt(r * r - (r * (i - 0.5) / n) ^ 2)
		half[solid("Half", Vector3.new(r / n + 0.005, d, d), color, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder)] = CFrame.new(0, r * (i - 0.5) / n, 0) * UPRIGHT
	end
	half[solid("Half", Vector3.new(0.05, OPEN + 0.04, OPEN + 0.04), GOLD, Enum.Material.Metal, Enum.PartType.Cylinder)] = CFrame.new(0, 0.02, 0) * UPRIGHT
	half[solid("Half", Vector3.new(0.02, OPEN * 0.86, OPEN * 0.86), Color3.fromRGB(60, 44, 30), Enum.Material.SmoothPlastic, Enum.PartType.Cylinder)] = CFrame.new(0, -0.01, 0) * UPRIGHT
	return half
end

local function moveHalf(half: Half, cf: CFrame, seen: boolean)
	for p, at in half do
		p.CFrame = cf * at
		p.Transparency = if seen then 0 else 1
	end
end

-- Let go of: a small hop out to the side, past the rim before it's down that far.
local function falling(from: CFrame, t: number, side: number): CFrame
	t = math.max(t, 0)
	return CFrame.new(side * 7.5 * t, 5 * t - 12 * t * t, -0.6 * t) * from * CFrame.Angles(0, 0, -side * 5 * t)
end

-- ---------------------------------------------------------------- the body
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

local function shoulder(model: Model, side: string): Vector3?
	local j = Pose.joint(model, "Torso", side .. " Shoulder") or Pose.joint(model, side .. "UpperArm", side .. "Shoulder")
	return if j then (j.from.CFrame * j.c0).Position else nil
end

-- So far up and in front of whoever is at the bowl. With nobody there it all still happens, in the same place.
local function ahead(root: BasePart?, out: number, up: number): Vector3
	local from = if root then root.Position else (bowl :: BasePart).Position + Vector3.new(0, 1.68, -3)
	return from + (if root then root.CFrame.LookVector else Vector3.zAxis) * out + Vector3.new(0, up, 0)
end

-- The brass rim. Nothing that's held up goes lower than this, whoever holds it, so it never cuts through the glass.
local function rim(): number
	return (bowl :: BasePart).Position.Y + 1.66
end

-- The open ball: in front of their chest.
local function frontOf(root: BasePart?): Vector3
	local at = ahead(root, 1.8, 0.5)
	return Vector3.new(at.X, math.max(at.Y, rim() + OPEN / 2 + 0.35), at.Z)
end

-- How far the roll is out of the ball, 0 to 1, so many seconds after the ball got to their hands.
local function pulled(p: number): number
	return ease((p - 1.5) / 1.5)
end

local SOMEBODY = { head = 2.1, deep = 0.6, shoulder = 0.5, wide = 1, arm = 1.5, off = 0.5, thick = 0.5 } -- with nobody at the bowl

-- The sheet: its middle, and how much of it is unrolled. It opens in front of their face, well over the bowl, and then
-- goes up over their head.
local function sheetAt(step: string, p: number, root: BasePart?): (Vector3, number)
	local b = if root and root.Parent then Pose.build(root.Parent :: Model) else SOMEBODY
	local function held(out: number, bottom: number): Vector3
		local at = ahead(root, out, bottom)
		return Vector3.new(at.X, math.max(at.Y, rim() + 0.45) + H / 2, at.Z)
	end
	-- Just over the head, or as high as their arms go if that's lower.
	local above = held(math.max(0.8, b.deep + 0.3), math.min(b.head + 0.1, b.shoulder + b.arm + 0.2))
	if step == "show" then
		return above, 1
	end
	local face = held(math.max(1.5, b.deep + 0.6), math.min(b.shoulder + 0.3, b.head - 0.7))
	local open, up = math.clamp((p - 0.5) / 1.6, 0, 1), ease((p - 2.1) / 0.95)
	open = open * open * (3 - 2 * open)
	return (frontOf(root) + Vector3.new(0, H / 2 + 0.1, 0)):Lerp(face, ease(p / 0.5)):Lerp(above, up), open
end

-- Where a hand holds the sheet: on its bottom edge, as far out as the arm goes. from: the shoulder. side: 1 right, -1 left.
local function grip(middle: Vector3, open: number, from: Vector3, right: Vector3, side: number, arm: number): Vector3
	local edge = middle - Vector3.new(0, H / 2 - 0.25, 0)
	local to = edge - from
	local across = to:Dot(right) * side -- from the shoulder to the middle of the sheet
	local rest = (to - right * to:Dot(right)).Magnitude
	local far = math.sqrt(math.max(arm * arm - rest * rest, 0.09)) - across
	return edge + right * side * math.clamp(far, 0.1, math.max(open * W / 2 - 0.2, 0.1))
end

local posed: Model? = nil

-- Hands the body back to the character's own animations.
local function relax()
	Pose.relax(posed)
	posed = nil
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
		local arm = Pose.joint(model, "Torso", "Right Shoulder") or Pose.joint(model, "RightUpperArm", "RightShoulder")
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
	elseif step == "open" or step == "unroll" or step == "show" or step == "down" then
		local rs, ls = shoulder(model, "Right") or root.Position, shoulder(model, "Left") or root.Position
		if step == "open" then
			-- Both hands on the ball, then one stays under it while the other draws the paper out.
			local front = frontOf(root)
			local k = ease(p / 0.4)
			local side = front + right * OPEN * 0.5
			leftWay = front - right * 0.35 - up * 0.3 - ls
			rightWay = (forward * 0.6 + up).Unit:Lerp((side:Lerp(front + up * (H * pulled(p) + 0.1) + right * 0.1, ease((p - 1.15) / 0.35)) - rs).Unit, k)
		else
			-- A hand on each side of the bottom edge: apart as it unrolls, then up with it.
			local middle, open = sheetAt(if step == "down" then "show" else step, p, root)
			local b = Pose.build(model)
			middle -= forward * (b.thick + 0.1) -- the hands hold it from behind, so nothing covers the picture
			local arm = b.arm
			-- The arm hangs beside its joint, not under it, so it has to aim a little further in.
			local function aimed(way: Vector3, side: number): Vector3
				local d = way.Unit
				return way - (right - d * right:Dot(d)).Unit * b.off * side
			end
			local k = if step == "unroll" then ease(p / 0.3) else 1 -- from how they pulled it out of the ball
			local front = frontOf(root)
			rightWay = aimed((front + up * (H + 0.1) + right * 0.1):Lerp(grip(middle, open, rs, right, 1, arm), k) - rs, 1)
			leftWay = aimed((front - right * 0.35 - up * 0.3):Lerp(grip(middle, open, ls, right, -1, arm), k) - ls, -1)
			if step == "down" then
				w = 1 - ease(p / 1.2)
			end
		end
	else
		return
	end
	posed = model
	-- R6 bodies lean all in one piece, so they lean less.
	local r6 = model:FindFirstChild("Torso") ~= nil
	local body = root.CFrame.Rotation * CFrame.Angles(math.rad(if r6 then -lean * 0.65 else -lean), 0, 0)
	if r6 then
		Pose.turn(Pose.joint(model, "HumanoidRootPart", "RootJoint"), body, w)
	else
		Pose.turn(Pose.joint(model, "UpperTorso", "Waist"), body, w)
	end
	Pose.arms(model, right, rightWay, leftWay, w)
end

-- ---------------------------------------------------------------- the banners
local function home(place: number): (CFrame, number)
	local n = lottery.total
	local gap = math.min(W + 0.6, 100 / n)
	local base = (bowl :: BasePart).Position
	-- A row along the back of the stage, first pick on the crowd's left. They get smaller when there are a lot of teams.
	return CFrame.new((place - (n + 1) / 2) * gap, base.Y - 3.02 + 4.8, base.Z - 21) * CFrame.Angles(math.rad(-4), 0, 0), (gap - 0.6) / W
end

local CANVAS = 120 -- pixels per stud of paper

local function makeBanner(place: number, code: string): any
	local team = state.rosters[code].team
	local spot, scale = home(place)
	local b: any = { home = spot, scale = scale, team = code, parts = {} }
	local function add(p: BasePart): BasePart
		table.insert(b.parts, p)
		return p
	end
	b.board = add(solid("Banner", Vector3.new(W, H, 0.05), PAPER, Enum.Material.SmoothPlastic))
	b.left = add(solid("BannerCurl", Vector3.new(H, 0.2, 0.2), PAPER, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder))
	b.right = add(solid("BannerCurl", Vector3.new(H, 0.2, 0.2), PAPER, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder))
	-- The stand it will be set down on is out already: a post behind each end.
	local floor = (bowl :: BasePart).Position.Y - 3.02
	for _, s in { -1, 1 } do
		local top = (spot * CFrame.new(s * W * scale / 2, H * scale / 2 + 0.2, -0.2)).Position
		local pole = add(solid("BannerPole", Vector3.new(top.Y - floor, 0.18, 0.18), GOLD, Enum.Material.Metal, Enum.PartType.Cylinder))
		pole.CFrame = CFrame.new(top.X, (top.Y + floor) / 2, top.Z) * UPRIGHT
		local foot = add(solid("BannerFoot", Vector3.new(0.16, 1, 1), Color3.fromRGB(46, 30, 22), Enum.Material.Wood, Enum.PartType.Cylinder))
		foot.CFrame = CFrame.new(top.X, floor + 0.08, top.Z) * UPRIGHT
	end
	b.gui = Ui.new("SurfaceGui", {
		Name = "LotteryBanner", Adornee = b.board, Face = Enum.NormalId.Back, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
		CanvasSize = Vector2.new(W * CANVAS, H * CANVAS), LightInfluence = 0.25, ClipsDescendants = true, ResetOnSpawn = false,
	}, Players.LocalPlayer:WaitForChild("PlayerGui"))
	LotteryBanner.draw(b.gui, 0, 0, H * CANVAS, team, place)
	return b
end

-- open: 0 rolled up, 1 stretched out. The left end stays flat and the roll runs off to the right, so the pick comes out
-- first, then the name, then the jersey.
local function moveBanner(b: any, cf: CFrame, open: number, scale: number)
	local w = math.max(W * open, 0.05)
	b.board.Size = Vector3.new(w * scale, H * scale, 0.05)
	b.board.CFrame = cf
	local thin, thick = (0.1 + 0.08 * math.min(open * 4, 1)) * scale, (0.44 - 0.26 * open) * scale
	b.left.Size = Vector3.new(H * scale + 0.02, thin, thin)
	b.right.Size = Vector3.new(H * scale + 0.02, thick, thick)
	b.left.CFrame = cf * CFrame.new(-w / 2 * scale, 0, 0) * UPRIGHT
	b.right.CFrame = cf * CFrame.new(w / 2 * scale, 0, 0) * UPRIGHT
	if b.open ~= open then
		b.open = open
		b.gui.Enabled = open > 0.01
		b.gui.CanvasSize = Vector2.new(math.max(1, math.round(w * CANVAS)), H * CANVAS)
	end
end

local function dropBanner(place: number)
	local b = banners[place]
	banners[place] = nil
	for _, p in b.parts do
		p:Destroy()
	end
	b.gui:Destroy()
end

local function clearOpened()
	local o = opened
	if o then
		opened = nil
		for _, half in { o.top, o.bottom } do
			for p in half do
				p:Destroy()
			end
		end
		o.roll:Destroy()
		o.ribbon:Destroy()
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
	local front = frontOf(root)
	if taken and step == "lift" then
		local held = handOf(model) or middle:Lerp(front, ease(p / 1.4))
		moveBall(taken, CFrame.new((middle + drift(lottery.ball, lottery.at)):Lerp(held, ease(p / 0.4))), BALL + (OPEN - BALL) * ease(p / 1.4))
	end
	if step == "open" and p < 1.2 and taken then
		-- Down in front of them, and it starts to rattle.
		local from = handOf(model) or front
		local shake = math.sin(p * 42) * 0.06 * p
		moveBall(taken, CFrame.new(from:Lerp(front, ease(p / 0.4)) + Vector3.new(shake, 0, 0)) * CFrame.Angles(0, 0, math.pi / 2 + shake), OPEN)
	elseif step == "open" or (step == "unroll" and p < 1) then
		if taken then
			taken:Destroy()
			balls[lottery.ball] = nil
		end
		if not opened then
			local roll = solid("Roll", Vector3.new(0.1, 0.44, 0.44), PAPER, Enum.Material.SmoothPlastic, Enum.PartType.Cylinder)
			opened = {
				top = makeHalf(PEARL), bottom = makeHalf(BAND), roll = roll,
				ribbon = solid("Ribbon", Vector3.new(0.3, 0.5, 0.5), BAND, Enum.Material.Fabric, Enum.PartType.Cylinder),
				lamp = Ui.new("PointLight", { Range = 12, Brightness = 0, Color = Color3.fromRGB(255, 238, 190) }, roll),
			}
		end
		local o = opened :: any
		local since = if step == "open" then p - 1.2 else p + 3.3 - 1.2
		-- The lid hops off, and the roll comes up out of the half that's left: far longer than the ball it was in.
		moveHalf(o.top, falling(CFrame.new(front), since, 1), since < 1)
		moveHalf(o.bottom, if step == "open" then CFrame.new(front) * CFrame.Angles(math.pi, 0, 0) else falling(CFrame.new(front) * CFrame.Angles(math.pi, 0, 0), p, -1), true)
		local out = pulled(if step == "open" then p else 99)
		local long = math.max(H * out, 0.05)
		local foot = CFrame.new(front + Vector3.new(0, long / 2 + 0.1 * out, 0))
		o.roll.Size = Vector3.new(long, 0.44, 0.44)
		o.roll.CFrame = foot * UPRIGHT
		o.roll.Transparency = if step == "open" then 0 else 1 -- the sheet itself takes over
		o.lamp.Brightness = if step == "open" then ease(since / 0.5) * 4 else 4 * (1 - p)
		-- The ribbon is pulled off just before it's stretched out.
		o.ribbon.CFrame = (if step == "open" then foot else falling(CFrame.new((sheetAt(step, math.min(p, 0.35), root))), p - 0.35, 1)) * UPRIGHT
		o.ribbon.Transparency = if out * H > H / 2 + 0.3 then 0 else 1
	elseif opened then
		clearOpened()
	end

	-- Banners: the newest is stretched out and held up, then set down with the others.
	for place, b in banners do
		if place == lottery.place and (step == "unroll" or step == "show") then
			local at, open = sheetAt(step, p, root)
			local up = if step == "show" then 1 else ease((p - 2.1) / 0.95)
			local sway = if step == "show" then math.sin(p * 1.5) * 0.02 else 0
			moveBanner(b, CFrame.new(at) * CFrame.Angles(0.06 * up, sway, sway * 0.6), open, 1)
		elseif place == lottery.place and step == "down" then
			local k = ease(p / 1.6)
			moveBanner(b, CFrame.new((sheetAt("show", 0, root))):Lerp(b.home, k) + Vector3.new(0, math.sin(k * math.pi) * 2, 0), 1, 1 + (b.scale - 1) * k)
		else
			moveBanner(b, b.home, 1, b.scale)
		end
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
	Ui.new("UIStroke", { Color = C.quiet, Thickness = 2, Transparency = 0.5 }, dish)
	Ui.round(dish, DISH / 2)
	local title = Ui.text(middle, { Text = "YOUR EYES ARE CLOSED", X = 0, Y = 0, W = 900, Size = 44, Align = "Center", Color = C.white })
	title.AnchorPoint = Vector2.new(0.5, 0)
	title.Position = UDim2.new(0.5, 0, 0.5, -DISH / 2 - 84)
	local line = Ui.text(middle, { Text = "", X = 0, Y = 0, W = 900, Size = 32, Align = "Center", Color = C.quiet, Weight = "medium" })
	line.AnchorPoint = Vector2.new(0.5, 0)
	line.Position = UDim2.new(0.5, 0, 0.5, DISH / 2 + 22)
	local mark = Ui.box(dish, 0, 0, 46, 46, C.white, 0.72)
	mark.AnchorPoint = Vector2.new(0.5, 0.5)
	mark.ZIndex = 23
	Ui.round(mark, 23)
	Ui.new("UIStroke", { Color = C.white, Thickness = 2, Transparency = 0.2 }, mark)

	local card = Ui.box(root, 0, 0, 460, 150, C.bg)
	card.AnchorPoint = Vector2.new(0.5, 1)
	card.Position = UDim2.new(0.5, 0, 1, -64)
	Ui.new("UIScale", { Scale = math.clamp(math.min(v.Y / 700, (v.X - 20) / 460), 0.5, 1.25) }, card)
	Ui.box(card, 0, 0, 460, 6, C.accent)
	local top = Ui.text(card, { Text = "", X = 20, Y = 10, W = 420, Size = 30, Align = "Center", Fit = true })
	top.Name = "Title"
	local function button(text: string, x: number, w: number, color: Color3, click: () -> ())
		local b = Ui.new("TextButton", {
			Text = text, Position = UDim2.fromOffset(x, 62), Size = UDim2.fromOffset(w, 68), BorderSizePixel = 0, BackgroundColor3 = color,
			TextColor3 = Util.ink(color), FontFace = Ui.fonts.bold, TextSize = 28, AutoButtonColor = true,
		}, card)
		b.Activated:Connect(click)
	end
	button("Close your eyes", 20, 300, C.accent, function()
		ask("lotteryEyes")
	end)
	button("Pass", 332, 108, C.dark, function()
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
	m.line.TextColor3 = if best then BAND else C.quiet
	if t - lastSent > 0.06 then
		lastSent = t
		Hand:FireServer(handTo.X, handTo.Y)
	end
end

local function isMe(): boolean
	return lottery ~= nil and lottery.picker ~= nil and lottery.picker.id == tostring(Players.LocalPlayer.UserId)
end

-- wide: studs that have to fit across the screen. A narrow one, like a phone held upright, steps back until they do.
local function view(eye: Vector3, target: Vector3, wide: number?)
	local camera = workspace.CurrentCamera
	if wide then
		local v = camera.ViewportSize
		local need = wide / (2 * math.tan(math.rad(camera.FieldOfView) / 2) * v.X / math.max(v.Y, 1))
		local back = eye - target
		eye = target + back.Unit * math.max(back.Magnitude, need)
	end
	camera.CameraType = Enum.CameraType.Scriptable
	local goal = CFrame.lookAt(eye, target)
	camera.CFrame = if cameraOurs then camera.CFrame:Lerp(goal, 0.12) else goal
	cameraOurs = true
end

local function giveBackCamera()
	if cameraOurs then
		cameraOurs = false
		-- Roblox doesn't point the camera at the new character when somebody respawns meanwhile.
		local character = Players.LocalPlayer.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			workspace.CurrentCamera.CameraSubject = humanoid
		end
		workspace.CurrentCamera.CameraType = Enum.CameraType.Custom
	end
end

-- In front of the banner, close enough to read it and with whoever holds it in the picture.
local function viewBanner(step: string, middle: Vector3)
	local _, root = character()
	local held = sheetAt("show", 0, root)
	middle += Vector3.new(0, math.max(held.Y - middle.Y - 5.5, 0), 0) -- somebody tall holds it higher
	if step == "down" then
		view(middle + Vector3.new(3, 4, 17), middle + Vector3.new(0, 4, -3))
	else
		view(middle + Vector3.new(1.5, 5, 6.5), middle + Vector3.new(0, 4.5, -3.6), W + 4)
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
		elseif step == "unroll" or step == "show" or step == "down" then
			viewBanner(step, middle)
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
			if step == "unroll" or step == "show" or step == "down" then
				viewBanner(step, middle)
			elseif step == "open" then
				view(middle + Vector3.new(2, 2.5, 6), middle + Vector3.new(0, 2.6, -3))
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
	clearOpened()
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
	if lottery.ball and (lottery.step == "lift" or (lottery.step == "open" and now() - lottery.at < 1.2)) then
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
	if lottery.step == "unroll" then
		placed[lottery.place] = lottery.team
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

-- The hall goes dark while the ball opens. The reveal brings the lights back up in the team's color.
local function dim()
	local step = lottery and lottery.step
	local dark = step == "open" or step == "unroll"
	if dark == dimmed then
		return
	end
	dimmed = dark
	if dark and Effects.on and Config.Reveal.Lights then
		Effects.tint(Util.color(state.screen.accent), 0.8, 0.35)
	elseif not dark and not (step == "show" and Effects.on) and Config.Reveal.Lights then
		Effects.tint(Util.color(state.screen.accent), 0.8, 1)
	end
end

function LotteryShow.set(newState: any)
	state = newState
	lottery = state.draft and state.draft.lottery
	dim()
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

-- Is this player the one drawing?
function LotteryShow.drawing(): boolean
	return bowl ~= nil and isMe()
end

-- Is this player's camera at the bowl?
function LotteryShow.hasCamera(): boolean
	return bowl ~= nil and (isMe() or watching)
end

-- The close-up of the bowl, on or off.
function LotteryShow.look(on: boolean)
	watching = on
	if not on and not isMe() then
		giveBackCamera()
	end
end

function LotteryShow.start(screen: ScreenGui, addButton: (string, () -> ()) -> TextButton, say: (string, Color3) -> ())
	gui, toast = screen, say
	closeUp = addButton("Watch the bowl", function()
		LotteryShow.look(not watching)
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
