-- GAMES, HUB & DRAFT HALL (League Server): the league's other games, and the way to them, the FBL Hub and the Draft Hall.
-- It stays hidden and has no button of its own: SETTINGS opens it with PlayerGui.OpenGamesMenu:Fire().
-- The list is ReplicatedStorage.MatchCenter, and the server side is ServerScriptService.MenuBoard.
-- Someone who is part of a game that has started is asked first, so one wrong tap can't take them out of it.
local RS = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")
local player = Players.LocalPlayer
local gui = script.Parent
local Center = require(RS:WaitForChild("MatchCenter"))

local YEL, BLK, WHT = Color3.fromRGB(255, 196, 0), Color3.new(), Color3.new(1, 1, 1)
local DARK, GREEN, RED = Color3.fromRGB(38, 38, 44), Color3.fromRGB(46, 160, 90), Color3.fromRGB(214, 48, 49)
local GOTHAM = "rbxasset://fonts/families/GothamSSm.json"
local ITALIC = Font.new(GOTHAM, Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
local BOLD = Font.new(GOTHAM, Enum.FontWeight.Bold)
local W, TOP = 440, 54 -- the list's width and the buttons above it

local function make(class, props, parent)
	local o = Instance.new(class)
	for k, v in props do o[k] = v end
	o.Parent = parent
	return o
end
local function button(name, x, y, w, h, color, ink, str, parent, fn)
	local b = make("TextButton", { Name = name, Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = color, BorderSizePixel = 0, Text = str, TextColor3 = ink, TextSize = 18, FontFace = ITALIC }, parent)
	make("UICorner", { CornerRadius = UDim.new(0, 10) }, b)
	make("UIStroke", { Thickness = 2, Color = YEL, Transparency = .35, ApplyStrokeMode = Enum.ApplyStrokeMode.Border }, b)
	b.Activated:Connect(fn)
	return b
end

---------------------------------------------------------------- the question before leaving a game
local shade = make("TextButton", { Name = "Leave", Size = UDim2.fromScale(1, 1), BackgroundColor3 = BLK, BackgroundTransparency = .45, BorderSizePixel = 0, Text = "", AutoButtonColor = false, Visible = false, ZIndex = 50 }, gui)
local card = make("Frame", { AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(.5, .5), Size = UDim2.fromOffset(380, 176), BackgroundColor3 = Color3.fromRGB(16, 16, 20), BorderSizePixel = 0 }, shade)
make("UICorner", { CornerRadius = UDim.new(0, 14) }, card)
make("UIStroke", { Thickness = 2.5, Color = YEL }, card)
make("TextLabel", { Position = UDim2.fromOffset(20, 16), Size = UDim2.fromOffset(340, 28), BackgroundTransparency = 1, Text = "LEAVE THIS GAME?", TextColor3 = YEL, TextSize = 24, FontFace = ITALIC }, card)
make("TextLabel", { Position = UDim2.fromOffset(20, 50), Size = UDim2.fromOffset(340, 48), BackgroundTransparency = 1, Text = "It has already started, and the game would go on without you.", TextColor3 = WHT, TextSize = 16, FontFace = BOLD, TextWrapped = true }, card)
local yes
button("Stay", 20, 112, 164, 46, GREEN, WHT, "STAY", card, function() shade.Visible, yes = false, nil end)
button("LeaveNow", 196, 112, 164, 46, RED, WHT, "LEAVE", card, function()
	local f = yes
	shade.Visible, yes = false, nil
	if f then f() end
end)
local function playing()
	local setup = RS:FindFirstChild("LeagueSetup")
	local team = player.Team and player.Team.Name
	return setup ~= nil and (setup:GetAttribute("LeagueState") or "setup") ~= "setup" and (team == "Home" or team == "Away" or team == "Refs")
end
local function ask(fn)
	if not playing() then fn() return end
	yes, shade.Visible = fn, true
end

---------------------------------------------------------------- the panel, made the first time it's opened
local root, scale, panel, note, list
local token = 0
local function say(ok, text)
	token += 1
	local mine = token
	note.Text, note.TextColor3, note.Visible = text, ok and WHT or YEL, true
	task.delay(ok and 12 or 6, function() if token == mine then note.Visible = false end end)
end
local function fit()
	local s = gui.AbsoluteSize
	local size = math.clamp(math.min(s.Y / 900, (s.X - 16) / W), .75, 1)
	local side = s.X * .5 > W * size + 190 -- wide screens: beside STATS, STORE and SETTINGS. Small ones: in the middle
	local h = math.min(s.Y - (side and 60 or 16), 640 * size) / size
	scale.Scale = size
	root.AnchorPoint = side and Vector2.new(1, 1) or Vector2.new(.5, .5)
	root.Position = side and UDim2.new(1, -182, 1, -26) or UDim2.fromScale(.5, .5)
	panel.place(0, TOP, h - TOP, 1)
end
local function show(on)
	if on and not root then
		root = make("Frame", { Name = "Games", Size = UDim2.fromOffset(W, 600), BackgroundTransparency = 1, Visible = false }, gui)
		scale = make("UIScale", {}, root)
		note = make("TextLabel", { Name = "Note", AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, 8, 1, -8), Size = UDim2.fromOffset(W - 16, 46), ZIndex = 5, BackgroundColor3 = BLK, BackgroundTransparency = .1, BorderSizePixel = 0, Text = "", TextSize = 16, TextColor3 = WHT, FontFace = BOLD, TextWrapped = true, Visible = false }, root)
		make("UICorner", { CornerRadius = UDim.new(0, 10) }, note)
		panel = Center.make(root, say, ask)
		list = root.MatchCenter
		local function wrap() root.Size = UDim2.fromOffset(W, TOP + list.Size.Y.Offset) end -- a short list stays down by the buttons
		list:GetPropertyChangedSignal("Size"):Connect(wrap)
		wrap()
		button("Hub", 0, 0, 188, 44, DARK, WHT, "FBL HUB", root, function() panel.go("hub") end)
		button("Draft", 196, 0, 188, 44, DARK, WHT, "DRAFT HALL", root, function() panel.go("draft") end)
		button("Close", 392, 0, 48, 44, YEL, BLK, "X", root, function() show(false) end)
		gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
		fit()
	end
	if on then player:SetAttribute("OpenWindow", "games") end -- one window at a time, shared with STATS, STORE and SETTINGS
	if root then root.Visible = on end
	if not on then shade.Visible, yes = false, nil end
end
player:GetAttributeChangedSignal("OpenWindow"):Connect(function()
	if player:GetAttribute("OpenWindow") ~= "games" then show(false) end
end)
-- and it closes when the Play / Spectate panel is minimized, like they do
task.spawn(function()
	local director = player:WaitForChild("PlayerGui"):WaitForChild("GameDirectorUI", 30)
	if not director then return end
	director:GetAttributeChangedSignal("Minimized"):Connect(function()
		if director:GetAttribute("Minimized") == true then show(false) end
	end)
end)
-- SETTINGS looks for this to know there's something to open. Roblox clears it out of PlayerGui on every respawn, so it's made again
local function offer()
	local open = make("BindableEvent", { Name = "OpenGamesMenu" }, player:WaitForChild("PlayerGui"))
	open.Event:Connect(function() show(not (root and root.Visible)) end)
	open.AncestryChanged:Connect(function()
		if open.Parent then return end
		open:Destroy()
		task.defer(offer)
	end)
end
offer()
