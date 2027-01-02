-- JoinMenu (owner, 2026-11-19): the menu that covers the screen when a player first joins.
-- The camera circles the field behind a see-through menu: FLICKBALL + logo, then Play / Spectate / League Server / Tutorial.
-- First-timers who pick anything but Tutorial get asked by Dr. Flick Monster whether they'd like the tutorial first.
-- Also runs the tutorial Flick Monster by spawn (workspace.TutorialFlickMonster).
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local RS = game:GetService("ReplicatedStorage")
local player = Players.LocalPlayer
local pg = player:WaitForChild("PlayerGui")
local Dialogue = require(RS:WaitForChild("Dialogue"))
local CAST = RS:WaitForChild("FBLCast")
local request = RS:WaitForChild("JoinMenu"):WaitForChild("Request")
local intent = RS:WaitForChild("GameDirector"):WaitForChild("Intent")
local cam = workspace.CurrentCamera

-- ===== TEXT (everything the player reads) =====
local TEXT = {
	title = "FLICKBALL",
	play = "PLAY",
	spectate = "SPECTATE",
	league = "LEAGUE SERVER",
	tutorial = "TUTORIAL",
	hub = "FBL HUB",
	draft = "DRAFT HALL",
	leagueTBD = "IN DEVELOPMENT",
	toTutorial = "Heading to the tutorial...",
	tutorialFailed = "Couldn't reach the tutorial right now. Try again in a moment!",
	toLeague = "Heading to the League Server...",
	leagueFailed = "Couldn't reach the League Server right now. Try again in a moment!",
	-- Dr. Flick Monster (first time only)
	firstAsk = "It looks like you've never played before, would you like to do the tutorial?",
	firstOptions = {"Yes", "No"},
	sureAsk = "Are you sure? This game is hard to play without knowing the rules.",
	sureOptions = {"Yes, I'm sure", "Okay, take me to the tutorial"},
	changeMind = "If you change your mind, visit the Flick Monster near the front of the map.",
	-- the Flick Monster by spawn
	npcGreet = "Flick... Flick... Flick................",
	npcOptions = {"Go To Tutorial", "Join Flickball League", "Become VIP", "Exit Menu"},
	npcSure = "Flick... Flick... (Are you sure?)",
	npcSureOptions = {"Yes", "Exit"},
	npcLeague = "Flick... Flick! (Check the Social Links on the Flickball game page to find out how to join the League.)",
}
local MPS = game:GetService("MarketplaceService")
local VIP_PASS = 2089336937
pcall(function() VIP_PASS = require(RS:WaitForChild("GamePasses", 5)).VIP or VIP_PASS end)
local LOGO = "rbxthumb://type=GroupIcon&id=1179765&w=420&h=420" -- the Flickball group's icon

local YEL = Color3.fromRGB(255, 196, 0)
local GREEN = Color3.fromRGB(46, 160, 90)
local BTN_DARK = Color3.fromRGB(28, 28, 34)
local ITALIC = Font.new("rbxasset://fonts/families/GothamSSm.json", Enum.FontWeight.Heavy, Enum.FontStyle.Italic)

-- ===== first time? (asked in the background while the menu is up) =====
local firstTime = nil
task.spawn(function()
	local ok, r = pcall(function() return request:InvokeServer("status") end)
	firstTime = ok and r and r.firstTime == true or false
end)

local function goToTutorial(statusLabel)
	if statusLabel then statusLabel.Text = TEXT.toTutorial statusLabel.TextColor3 = Color3.new(1, 1, 1) statusLabel.Visible = true end
	local ok, okTeleport = pcall(function() return request:InvokeServer("tutorial") end)
	if ok and okTeleport then
		task.wait(12) -- the teleport is on its way; if we're still here after this, it didn't happen
	end
	if statusLabel then statusLabel.Text = TEXT.tutorialFailed statusLabel.TextColor3 = YEL statusLabel.Visible = true end
	return false
end

-- LEAGUE SERVER button (owner, 2026-11-22): sends the player to the Flickball League Server place (same experience)
local function goToLeague(statusLabel)
	if statusLabel then statusLabel.Text = TEXT.toLeague statusLabel.TextColor3 = Color3.new(1, 1, 1) statusLabel.Visible = true end
	local ok, okTeleport = pcall(function() return request:InvokeServer("league") end)
	if ok and okTeleport then
		task.wait(12) -- the teleport is on its way; if we're still here after this, it didn't happen
	end
	if statusLabel then statusLabel.Text = TEXT.leagueFailed statusLabel.TextColor3 = YEL statusLabel.Visible = true end
	return false
end

-- ===== portal under the player (the Flick Monster opens it), then off to the tutorial =====
local function portalToTutorial(npc)
	local char = player.Character
	local hrp = char and char:FindFirstChild("HumanoidRootPart")
	local hum = char and char:FindFirstChildOfClass("Humanoid")
	if not hrp or not hum then return goToTutorial(nil) end
	local fadeGui = Instance.new("ScreenGui") fadeGui.Name = "PortalFade" fadeGui.IgnoreGuiInset = true fadeGui.DisplayOrder = 100 fadeGui.ResetOnSpawn = false
	local fade = Instance.new("Frame") fade.Size = UDim2.fromScale(1, 1) fade.BackgroundColor3 = Color3.new(0, 0, 0) fade.BackgroundTransparency = 1 fade.BorderSizePixel = 0 fade.Parent = fadeGui
	fadeGui.Parent = pg
	hum.WalkSpeed, hum.JumpPower, hum.JumpHeight = 0, 0, 0
	-- the Flick Monster points at the player
	local rs = npc and npc:FindFirstChild("Right Shoulder", true)
	local rsBase = rs and rs.C0
	-- turn so the face (the ball's front) looks at the player
	local ballPart = npc and npc:FindFirstChild("ball")
	if ballPart then
		local piv = npc:GetPivot()
		local f = Vector3.new(ballPart.CFrame.LookVector.X, 0, ballPart.CFrame.LookVector.Z)
		local d = Vector3.new(hrp.Position.X - piv.Position.X, 0, hrp.Position.Z - piv.Position.Z)
		if f.Magnitude > 0.01 and d.Magnitude > 0.01 then
			local turn = CFrame.lookAt(Vector3.zero, d.Unit) * CFrame.lookAt(Vector3.zero, f.Unit):Inverse()
			npc:PivotTo(CFrame.new(piv.Position) * turn * (piv - piv.Position))
		end
	end
	-- find the ground under the player
	local params = RaycastParams.new() params.FilterDescendantsInstances = {char, npc} params.FilterType = Enum.RaycastFilterType.Exclude
	local hit = workspace:Raycast(hrp.Position, Vector3.new(0, -12, 0), params)
	local groundY = hit and hit.Position.Y or (hrp.Position.Y - 3)
	local C = Vector3.new(hrp.Position.X, groundY + 0.06, hrp.Position.Z)
	local function disc(dia, color, transp, dy)
		local p = Instance.new("Part")
		p.Shape = Enum.PartType.Cylinder p.Anchored = true p.CanCollide = false p.CanQuery = false p.CanTouch = false p.CastShadow = false
		p.Material = Enum.Material.Neon p.Color = color p.Transparency = transp p.Size = Vector3.new(0.1, 0.01, 0.01) p.Parent = workspace
		return {p = p, dia = dia, dy = dy}
	end
	local discs = {disc(8.5, Color3.fromRGB(190, 90, 255), 0, 0), disc(7.6, Color3.fromRGB(40, 0, 70), 0, 0.02), disc(5.6, Color3.fromRGB(120, 40, 220), 0.35, 0.04)}
	local light = Instance.new("PointLight") light.Color = Color3.fromRGB(190, 90, 255) light.Range = 16 light.Brightness = 0 light.Parent = discs[2].p
	local function frame(open, t)
		for k, d in ipairs(discs) do
			d.p.Size = Vector3.new(0.1, d.dia * open + 0.01, d.dia * open + 0.01)
			local spin = (k == 1 and t * 3) or (k == 3 and -t * 6) or 0
			d.p.CFrame = CFrame.new(C + Vector3.new(0, d.dy, 0)) * CFrame.Angles(0, spin, math.rad(90))
		end
		light.Brightness = 3 * open
	end
	local start = hrp.CFrame
	hrp.Anchored = true
	local t0 = os.clock()
	local function run(dur, fn) local s = os.clock() while os.clock() - s < dur do fn(os.clock() - s) RunService.RenderStepped:Wait() end fn(dur) end
	-- point + open
	run(0.9, function(t)
		if rs then rs.C0 = rsBase * CFrame.Angles(0, 0, math.rad(80) * math.min(1, t / 0.25)) end
		local x = math.clamp((t - 0.15) / 0.6, 0, 1)
		frame(x * x * (3 - 2 * x), os.clock() - t0)
	end)
	-- the player drops in
	run(0.8, function(t)
		frame(1, os.clock() - t0)
		local x = t / 0.8
		hrp.CFrame = start - Vector3.new(0, 7 * x * x, 0)
		fade.BackgroundTransparency = 1 - math.clamp((t - 0.35) / 0.45, 0, 1)
	end)
	-- closes behind them
	run(0.4, function(t) frame(1 - t / 0.4, os.clock() - t0) end)
	for _, d in ipairs(discs) do d.p:Destroy() end
	if rs then rs.C0 = rsBase end
	goToTutorial(nil)
	-- still here: the teleport didn't happen, put them back
	hrp.CFrame = start
	hrp.Anchored = false
	hum.WalkSpeed, hum.JumpPower, hum.JumpHeight = 16, 50, 7.2
	fade.BackgroundTransparency = 0
	game:GetService("TweenService"):Create(fade, TweenInfo.new(0.4), {BackgroundTransparency = 1}):Play()
	Dialogue.speaker("Flick Monster", CAST.FlickMonster)
	Dialogue.say(TEXT.tutorialFailed)
	Dialogue.hide()
	fadeGui:Destroy()
end

-- ===== the tutorial Flick Monster by spawn =====
local talking = false
task.spawn(function()
	local npc = workspace:WaitForChild("TutorialFlickMonster", 30)
	local prompt = npc and npc:FindFirstChild("TutorialPrompt", true)
	if not prompt then return end
	prompt.Triggered:Connect(function()
		if talking then return end
		talking = true
		prompt.Enabled = false
		Dialogue.speaker("Flick Monster", CAST.FlickMonster)
		while true do
			local pick = Dialogue.choose(TEXT.npcGreet, TEXT.npcOptions)
			if pick == 1 then
				if Dialogue.choose(TEXT.npcSure, TEXT.npcSureOptions) == 1 then
					Dialogue.hide()
					portalToTutorial(npc)
				end
				break
			elseif pick == 2 then
				Dialogue.say(TEXT.npcLeague)
			elseif pick == 3 then
				pcall(function() MPS:PromptGamePassPurchase(player, VIP_PASS) end)
				break
			else
				break
			end
		end
		Dialogue.hide()
		prompt.Enabled = true
		talking = false
	end)
end)

-- ===== build the menu =====
local gui = Instance.new("ScreenGui")
gui.Name = "JoinMenu" gui.IgnoreGuiInset = true gui.ResetOnSpawn = false gui.DisplayOrder = 50
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling

-- a soft dark wash so the text reads over the field, but the field still shows through
local wash = Instance.new("Frame")
wash.Size = UDim2.fromScale(1, 1) wash.BackgroundColor3 = Color3.new(0, 0, 0) wash.BackgroundTransparency = 0.45 wash.BorderSizePixel = 0
local wg = Instance.new("UIGradient")
wg.Transparency = NumberSequence.new({NumberSequenceKeypoint.new(0, 0.15), NumberSequenceKeypoint.new(0.5, 0.75), NumberSequenceKeypoint.new(1, 0.2)})
wg.Rotation = 90 wg.Parent = wash
wash.Parent = gui

local col = Instance.new("Frame")
col.AnchorPoint = Vector2.new(0.5, 0) col.Position = UDim2.new(0.5, 0, 0, 40) col.Size = UDim2.new(0, 420, 1, -60)
col.BackgroundTransparency = 1 col.Name = "Column" col.Parent = gui
local list = Instance.new("UIListLayout")
list.HorizontalAlignment = Enum.HorizontalAlignment.Center list.SortOrder = Enum.SortOrder.LayoutOrder list.Padding = UDim.new(0, 12)
list.Parent = col
-- shrink to fit short screens (phones, small windows): the whole column is about 640 px tall at full size
local fit = Instance.new("UIScale") fit.Parent = col
-- and the live schedule (RS.MatchCenter) goes beside it, as big as the room allows. Without room for it, the column stays in the middle
local games, logo
local function refit()
	local h, w = cam.ViewportSize.Y, gui.AbsoluteSize.X > 0 and gui.AbsoluteSize.X or cam.ViewportSize.X
	local short = h < 560
	if logo then logo.Size = short and UDim2.fromOffset(64, 64) or UDim2.fromOffset(150, 150) end
	fit.Scale = math.clamp((h - 40) / (short and 640 or 726), 0.5, 1.15)
	local colW, gap, edge = 420 * fit.Scale, short and 14 or 40, 16
	local room = w - colW - gap - edge * 2
	local size = math.min(short and 0.95 or fit.Scale, room / 440)
	local fits = games ~= nil and size >= 0.6
	if games then games.show(fits) end
	if not fits then col.Position = UDim2.new(0.5, 0, 0, 20) return end
	local left = (w - colW - gap - 440 * size) / 2
	col.Position = UDim2.fromOffset(left + colW / 2, 20)
	games.place(left + colW + gap, short and 12 or 48, math.min((h - (short and 24 or 96)) / size, 680), size)
end
cam:GetPropertyChangedSignal("ViewportSize"):Connect(refit)
gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(refit)

logo = Instance.new("ImageLabel")
logo.LayoutOrder = 1 logo.Size = UDim2.fromOffset(150, 150) logo.BackgroundTransparency = 1 logo.Image = LOGO
logo.ScaleType = Enum.ScaleType.Fit
local lc = Instance.new("UICorner") lc.CornerRadius = UDim.new(0, 24) lc.Parent = logo
logo.Parent = col

local title = Instance.new("TextLabel")
title.LayoutOrder = 2 title.Size = UDim2.fromOffset(420, 84) title.BackgroundTransparency = 1
title.Text = TEXT.title title.FontFace = ITALIC title.TextSize = 76 title.TextColor3 = YEL
local ts = Instance.new("UIStroke") ts.Thickness = 4 ts.Color = Color3.new(0, 0, 0) ts.Parent = title
title.Parent = col

local spacer = Instance.new("Frame") spacer.LayoutOrder = 3 spacer.Size = UDim2.fromOffset(10, 14) spacer.BackgroundTransparency = 1 spacer.Parent = col

local buttons = {}
local function button(name, order, text, color, textColor)
	local b = Instance.new("TextButton")
	b.Name = name
	b.LayoutOrder = order b.Size = UDim2.fromOffset(360, 62) b.BackgroundColor3 = color b.BackgroundTransparency = 0.08
	b.AutoButtonColor = false b.Text = text b.FontFace = ITALIC b.TextSize = 30 b.TextColor3 = textColor or Color3.new(1, 1, 1)
	local c = Instance.new("UICorner") c.CornerRadius = UDim.new(0, 12) c.Parent = b
	local st = Instance.new("UIStroke") st.Thickness = 2.5 st.Color = YEL st.Transparency = 0.35 st.ApplyStrokeMode = Enum.ApplyStrokeMode.Border st.Parent = b
	local sc = Instance.new("UIScale") sc.Parent = b
	b.MouseEnter:Connect(function() TweenService:Create(sc, TweenInfo.new(0.12), {Scale = 1.05}):Play() st.Transparency = 0 end)
	b.MouseLeave:Connect(function() TweenService:Create(sc, TweenInfo.new(0.12), {Scale = 1}):Play() st.Transparency = 0.35 end)
	b.Parent = col
	table.insert(buttons, b)
	return b
end
local playBtn = button("PlayButton", 4, TEXT.play, GREEN)
local specBtn = button("SpectateButton", 5, TEXT.spectate, BTN_DARK)
local leagueBtn = button("LeagueButton", 6, TEXT.league, BTN_DARK)
local tutBtn = button("TutorialButton", 7, TEXT.tutorial, YEL, Color3.fromRGB(16, 22, 38))

-- the other FBL games, side by side
local pair = Instance.new("Frame")
pair.Name = "Places" pair.LayoutOrder = 8 pair.Size = UDim2.fromOffset(360, 54) pair.BackgroundTransparency = 1 pair.Parent = col
local hubBtn = button("HubButton", 8, TEXT.hub, BTN_DARK)
local draftBtn = button("DraftButton", 8, TEXT.draft, BTN_DARK)
for k, b in ipairs({hubBtn, draftBtn}) do
	b.Size = UDim2.fromOffset(174, 54) b.TextSize = 22 b.Parent = pair
	b.AnchorPoint = Vector2.new(0.5, 0.5) b.Position = UDim2.fromOffset(k == 1 and 87 or 273, 27)
end

local status = Instance.new("TextLabel")
status.LayoutOrder = 9 status.Size = UDim2.fromOffset(420, 76) status.BackgroundTransparency = 1 status.Visible = false
status.FontFace = ITALIC status.TextYAlignment = Enum.TextYAlignment.Top status.TextSize = 22 status.TextColor3 = YEL status.TextWrapped = true
local sts = Instance.new("UIStroke") sts.Thickness = 2 sts.Color = Color3.new(0, 0, 0) sts.Parent = status
status.Parent = col

-- the live schedule. The menu works as before if it can't load
local okGames, made = pcall(function()
	return require(RS:WaitForChild("MatchCenter", 10)).make(gui, function(ok, text)
		status.Text, status.TextColor3, status.Visible = text, ok and Color3.new(1, 1, 1) or YEL, true
	end)
end)
if okGames then games = made else warn("[JoinMenu] no schedule: " .. tostring(made)) end
refit()

-- ===== while the menu is up: other HUD hidden, camera circling the field, no walking =====
local hidden = {}
local menuOpen = true
local function hideOthers()
	for _, g in ipairs(pg:GetChildren()) do
		if g:IsA("ScreenGui") and g ~= gui and g.Name ~= "DialogueUI" and g.Enabled then
			g.Enabled = false
			hidden[g] = true
		end
	end
end
local controls
pcall(function() controls = require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls() end)
if controls then pcall(function() controls:Disable() end) end

local CENTER = Vector3.new(-262.8, 826, 114.5)
local RADIUS, HEIGHT, PERIOD = 185, 80, 90
local t0 = os.clock()
RunService:BindToRenderStep("JoinMenuCamera", Enum.RenderPriority.Camera.Value + 5, function()
	if not menuOpen then return end
	hideOthers()
	local a = (os.clock() - t0) / PERIOD * math.pi * 2
	cam.CameraType = Enum.CameraType.Scriptable
	cam.CFrame = CFrame.lookAt(CENTER + Vector3.new(math.cos(a) * RADIUS, HEIGHT, math.sin(a) * RADIUS), CENTER)
	cam.FieldOfView = 60
end)
gui.Parent = pg

local function closeMenu()
	menuOpen = false
	if games then games.close() games = nil end
	RunService:UnbindFromRenderStep("JoinMenuCamera")
	for _, b in ipairs(buttons) do b.Active = false end
	local tweens = {}
	for _, d in ipairs(gui:GetDescendants()) do
		if d:IsA("TextButton") or d:IsA("TextLabel") then table.insert(tweens, TweenService:Create(d, TweenInfo.new(0.35), {TextTransparency = 1, BackgroundTransparency = 1}))
		elseif d:IsA("ImageLabel") then table.insert(tweens, TweenService:Create(d, TweenInfo.new(0.35), {ImageTransparency = 1}))
		elseif d:IsA("UIStroke") then table.insert(tweens, TweenService:Create(d, TweenInfo.new(0.35), {Transparency = 1}))
		elseif d:IsA("Frame") and d == wash then table.insert(tweens, TweenService:Create(d, TweenInfo.new(0.5), {BackgroundTransparency = 1})) end
	end
	for _, tw in ipairs(tweens) do tw:Play() end
	-- back to the player's own camera, right where they would have loaded in
	local char = player.Character or player.CharacterAdded:Wait()
	local hum = char:FindFirstChildOfClass("Humanoid") or char:WaitForChild("Humanoid", 5)
	cam.CameraType = Enum.CameraType.Custom
	cam.CameraSubject = hum
	cam.FieldOfView = 70
	if controls then pcall(function() controls:Enable() end) end
	for g in pairs(hidden) do if g.Parent then g.Enabled = true end end
	table.clear(hidden)
	task.wait(0.55)
	gui:Destroy()
end

local function setButtonsVisible(on)
	for _, b in ipairs(buttons) do b.Visible = on end
	if games then
		if on then refit() else games.show(false) end
	end
end

local busy = false
local function leagueTBD()
	leagueBtn.Text = TEXT.leagueTBD
	task.delay(2.5, function()
		if leagueBtn.Parent then leagueBtn.Text = TEXT.league end
		if status.Parent and status.Text == TEXT.leagueTBD then status.Visible = false end
	end)
end

-- first time? Dr. Flick Monster asks about the tutorial. Returns true if they're off to the tutorial.
local asked = false
local function firstTimeCheck()
	if asked then return false end
	local w = os.clock()
	while firstTime == nil and os.clock() - w < 6 do task.wait(0.1) end
	if not firstTime then return false end
	asked = true
	setButtonsVisible(false)
	status.Visible = false
	Dialogue.speaker("Dr. Flick Monster", CAST.DrFlickMonster)
	local toTutorial = false
	if Dialogue.choose(TEXT.firstAsk, TEXT.firstOptions) == 1 then
		toTutorial = true
	elseif Dialogue.choose(TEXT.sureAsk, TEXT.sureOptions) == 2 then
		toTutorial = true
	else
		Dialogue.say(TEXT.changeMind)
		task.spawn(function() pcall(function() request:InvokeServer("seen") end) end)
	end
	Dialogue.hide()
	setButtonsVisible(true)
	if toTutorial then
		goToTutorial(status)
		return true
	end
	return false
end

local function onChoice(which)
	if busy then return end
	busy = true
	if which == "tutorial" then
		setButtonsVisible(true)
		goToTutorial(status)
		busy = false
		return
	end
	if which == "league" then -- (no first-time tutorial question on the way to the League Server)
		setButtonsVisible(true)
		goToLeague(status)
		busy = false
		return
	end
	if firstTimeCheck() then busy = false return end
	if which == "play" then
		if (player:GetAttribute("GD_Status") or "Fan") == "Fan" then intent:FireServer("Play") end
		closeMenu()
	elseif which == "spectate" then
		local st = player:GetAttribute("GD_Status") or "Fan"
		if st == "Queued" then intent:FireServer("Spectate") end
		closeMenu()
	end
	busy = false
end
playBtn.Activated:Connect(function() onChoice("play") end)
specBtn.Activated:Connect(function() onChoice("spectate") end)
leagueBtn.Activated:Connect(function() onChoice("league") end)
tutBtn.Activated:Connect(function() onChoice("tutorial") end)
hubBtn.Activated:Connect(function() if not busy and games then games.go("hub") end end)
draftBtn.Activated:Connect(function() if not busy and games then games.go("draft") end end)
