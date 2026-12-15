--!strict
-- FBL account link card. LocalScript named "FBLLinkCard" in StarterPlayer > StarterPlayerScripts.
-- Builds the whole UI in code, so there's nothing to lay out by hand. Restyle it from the THEME table.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local RunService = game:GetService("RunService")
local Lighting = game:GetService("Lighting")
local UserInputService = game:GetService("UserInputService")

local player = Players.LocalPlayer
local remote = ReplicatedStorage:WaitForChild("FBLLink"):WaitForChild("LinkEvent") :: RemoteEvent

----------------------------------------------------------------------------------------------------
-- Theme
----------------------------------------------------------------------------------------------------
local THEME = {
	Ink = Color3.fromRGB(9, 11, 20), -- card
	Panel = Color3.fromRGB(19, 23, 38), -- tiles, pills
	PanelHi = Color3.fromRGB(28, 33, 54),
	Text = Color3.fromRGB(240, 244, 255),
	Muted = Color3.fromRGB(138, 147, 178),
	Teal = Color3.fromRGB(46, 230, 214),
	Violet = Color3.fromRGB(124, 92, 255),
	Green = Color3.fromRGB(61, 220, 151),
	Amber = Color3.fromRGB(255, 181, 71),
	Red = Color3.fromRGB(255, 92, 122),
	Sans = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Regular),
	SansMedium = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Medium),
	SansBold = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.Bold),
	SansHeavy = Font.new("rbxasset://fonts/families/BuilderSans.json", Enum.FontWeight.ExtraBold),
	Mono = Font.new("rbxasset://fonts/families/RobotoMono.json", Enum.FontWeight.Bold),
}

local CODE_LENGTH = 6

----------------------------------------------------------------------------------------------------
-- Tiny UI helpers
----------------------------------------------------------------------------------------------------
local function make(className: string, props: { [string]: any }, children: { Instance }?): any
	local inst = Instance.new(className)
	for k, v in props do
		if k ~= "Parent" then
			(inst :: any)[k] = v
		end
	end
	if children then
		for _, c in children do
			c.Parent = inst
		end
	end
	if props.Parent then
		inst.Parent = props.Parent
	end
	return inst
end

local function corner(r: number): UICorner
	return make("UICorner", { CornerRadius = UDim.new(0, r) })
end

local function stroke(color: Color3, transparency: number, thickness: number?): UIStroke
	return make("UIStroke", {
		Color = color,
		Transparency = transparency,
		Thickness = thickness or 1,
		ApplyStrokeMode = Enum.ApplyStrokeMode.Border,
	})
end

local function label(props: { [string]: any }): TextLabel
	local base = {
		BackgroundTransparency = 1,
		TextColor3 = THEME.Text,
		FontFace = THEME.Sans,
		TextSize = 16,
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Center,
		RichText = true,
	}
	for k, v in props do
		base[k] = v
	end
	return make("TextLabel", base)
end

local function tween(inst: Instance, time: number, goal: { [string]: any }, style: Enum.EasingStyle?, dir: Enum.EasingDirection?): Tween
	local t = TweenService:Create(inst, TweenInfo.new(time, style or Enum.EasingStyle.Quint, dir or Enum.EasingDirection.Out), goal)
	t:Play()
	return t
end

local function gradient(rotation: number?): UIGradient
	return make("UIGradient", {
		Color = ColorSequence.new({
			ColorSequenceKeypoint.new(0, THEME.Teal),
			ColorSequenceKeypoint.new(1, THEME.Violet),
		}),
		Rotation = rotation or 0,
	})
end

----------------------------------------------------------------------------------------------------
-- Build the UI
----------------------------------------------------------------------------------------------------
local gui = make("ScreenGui", {
	Name = "FBLLinkCard",
	ResetOnSpawn = false,
	IgnoreGuiInset = true,
	ZIndexBehavior = Enum.ZIndexBehavior.Sibling,
	DisplayOrder = 50,
	Parent = player:WaitForChild("PlayerGui"),
})

local uiScale = make("UIScale", { Parent = gui })
local function rescale()
	local cam = workspace.CurrentCamera
	if not cam then
		return
	end
	local vp = cam.ViewportSize
	uiScale.Scale = math.clamp(math.min(vp.X / 560, vp.Y / 470), 0.55, 1)
end

-- Dimmed backdrop + world blur
local scrim = make("TextButton", {
	Name = "Scrim",
	Text = "",
	AutoButtonColor = false,
	Size = UDim2.fromScale(1, 1),
	BackgroundColor3 = Color3.new(0, 0, 0),
	BackgroundTransparency = 1,
	Visible = false,
	Parent = gui,
})
local blur = make("BlurEffect", { Name = "FBLLinkBlur", Size = 0, Enabled = true, Parent = Lighting })

-- Card holder (scaled separately so the open animation doesn't fight UIScale)
local holder = make("Frame", {
	Name = "Holder",
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.fromScale(0.5, 0.5),
	Size = UDim2.fromOffset(470, 380),
	BackgroundTransparency = 1,
	Visible = false,
	Parent = gui,
})
local openScale = make("UIScale", { Scale = 0.92, Parent = holder })
local holderGroup = make("CanvasGroup", {
	Size = UDim2.fromScale(1, 1),
	BackgroundTransparency = 1,
	GroupTransparency = 1,
	Parent = holder,
})

-- Soft glow behind the card
make("Frame", {
	Name = "Glow",
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.fromScale(0.5, 0.52),
	Size = UDim2.new(1, 40, 1, 40),
	BackgroundColor3 = THEME.Violet,
	BackgroundTransparency = 0.9,
	ZIndex = 0,
	Parent = holderGroup,
}, { corner(36), gradient(35) })

local card = make("Frame", {
	Name = "Card",
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.fromScale(0.5, 0.5),
	Size = UDim2.new(1, -24, 1, -24),
	BackgroundColor3 = THEME.Ink,
	BackgroundTransparency = 0.04,
	Parent = holderGroup,
}, { corner(22) })

-- Animated gradient border
local border = stroke(THEME.Teal, 0, 1.6)
border.Parent = card
local borderGradient = make("UIGradient", {
	Color = ColorSequence.new({
		ColorSequenceKeypoint.new(0, THEME.Teal),
		ColorSequenceKeypoint.new(0.5, THEME.Violet),
		ColorSequenceKeypoint.new(1, THEME.Teal),
	}),
	Transparency = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0),
		NumberSequenceKeypoint.new(0.45, 0.75),
		NumberSequenceKeypoint.new(0.55, 0.75),
		NumberSequenceKeypoint.new(1, 0),
	}),
	Parent = border,
})

-- Subtle top sheen on the card surface
make("Frame", {
	Name = "Sheen",
	Size = UDim2.new(1, 0, 0, 120),
	BackgroundColor3 = THEME.Violet,
	BackgroundTransparency = 0.86,
	BorderSizePixel = 0,
	Parent = card,
}, {
	corner(22),
	make("UIGradient", {
		Rotation = 90,
		Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0), NumberSequenceKeypoint.new(1, 1) }),
	}),
})

make("UIPadding", {
	PaddingTop = UDim.new(0, 22),
	PaddingBottom = UDim.new(0, 22),
	PaddingLeft = UDim.new(0, 26),
	PaddingRight = UDim.new(0, 26),
	Parent = card,
})

-- Header: FBL mark, eyebrow, close
local header = make("Frame", { Size = UDim2.new(1, 0, 0, 28), BackgroundTransparency = 1, Parent = card })
local mark = make("Frame", {
	Size = UDim2.fromOffset(44, 24),
	BackgroundColor3 = Color3.new(1, 1, 1),
	Parent = header,
}, { corner(7), gradient(20) })
label({
	Text = "FBL",
	Size = UDim2.fromScale(1, 1),
	TextXAlignment = Enum.TextXAlignment.Center,
	FontFace = THEME.SansHeavy,
	TextSize = 15,
	TextColor3 = THEME.Ink,
	Parent = mark,
})
local eyebrow = label({
	Text = "ACCOUNT LINK",
	Position = UDim2.fromOffset(56, 0),
	Size = UDim2.new(1, -100, 1, 0),
	FontFace = THEME.SansBold,
	TextSize = 13,
	TextColor3 = THEME.Muted,
	Parent = header,
})
local closeBtn = make("TextButton", {
	Name = "Close",
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.fromScale(1, 0),
	Size = UDim2.fromOffset(28, 28),
	BackgroundColor3 = THEME.Panel,
	Text = "✕",
	TextColor3 = THEME.Muted,
	FontFace = THEME.SansBold,
	TextSize = 14,
	AutoButtonColor = false,
	Parent = header,
}, { corner(14) })

-- Body (swapped between states)
local body = make("Frame", {
	Name = "Body",
	Position = UDim2.fromOffset(0, 44),
	Size = UDim2.new(1, 0, 1, -44),
	BackgroundTransparency = 1,
	Parent = card,
})

local title = label({
	Text = "Link your Discord",
	Size = UDim2.new(1, 0, 0, 34),
	FontFace = THEME.SansHeavy,
	TextSize = 30,
	Parent = body,
})
local subtitle = label({
	Text = "Run this in the league Discord server to connect your accounts.",
	Position = UDim2.fromOffset(0, 36),
	Size = UDim2.new(1, 0, 0, 38),
	TextYAlignment = Enum.TextYAlignment.Top,
	TextSize = 16,
	TextColor3 = THEME.Muted,
	TextWrapped = true,
	Parent = body,
})

-- Code tiles
local tilesRow = make("Frame", {
	Name = "Tiles",
	Position = UDim2.fromOffset(0, 78),
	Size = UDim2.new(1, 0, 0, 72),
	BackgroundTransparency = 1,
	Parent = body,
}, {
	make("UIListLayout", {
		FillDirection = Enum.FillDirection.Horizontal,
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		Padding = UDim.new(0, 10),
		SortOrder = Enum.SortOrder.LayoutOrder,
	}),
})

type Tile = { frame: Frame, inner: Frame, text: TextLabel, stroke: UIStroke }
local tiles: { Tile } = {}
for i = 1, CODE_LENGTH do
	local frame = make("Frame", {
		Name = "Tile" .. i,
		LayoutOrder = i,
		Size = UDim2.fromOffset(56, 70),
		BackgroundTransparency = 1,
		Parent = tilesRow,
	})
	local inner = make("Frame", {
		Size = UDim2.fromScale(1, 1),
		BackgroundColor3 = THEME.Panel,
		Parent = frame,
	}, { corner(14) })
	local s = stroke(Color3.new(1, 1, 1), 0.88, 1)
	s.Parent = inner
	-- faint top highlight
	make("Frame", {
		Size = UDim2.new(1, 0, 0.5, 0),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BackgroundTransparency = 0.96,
		BorderSizePixel = 0,
		Parent = inner,
	}, { corner(14) })
	local text = label({
		Text = "",
		Size = UDim2.fromScale(1, 1),
		TextXAlignment = Enum.TextXAlignment.Center,
		FontFace = THEME.Mono,
		TextSize = 36,
		Parent = inner,
	})
	tiles[i] = { frame = frame, inner = inner, text = text, stroke = s }
end
-- Command pill: "/link K7QX2M"
local pill = make("Frame", {
	Name = "Command",
	Position = UDim2.fromOffset(0, 166),
	Size = UDim2.new(1, 0, 0, 44),
	BackgroundColor3 = THEME.Panel,
	Parent = body,
}, { corner(12) })
local pillStroke = stroke(THEME.Teal, 0.6, 1)
pillStroke.Parent = pill
local slash = make("Frame", {
	Position = UDim2.fromOffset(8, 8),
	Size = UDim2.fromOffset(28, 28),
	BackgroundColor3 = Color3.new(1, 1, 1),
	Parent = pill,
}, { corner(8), gradient(45) })
label({
	Text = "/",
	Size = UDim2.fromScale(1, 1),
	TextXAlignment = Enum.TextXAlignment.Center,
	FontFace = THEME.SansHeavy,
	TextSize = 18,
	TextColor3 = THEME.Ink,
	Parent = slash,
})
local commandText = label({
	Text = "",
	Position = UDim2.fromOffset(46, 0),
	Size = UDim2.new(1, -56, 1, 0),
	FontFace = THEME.Mono,
	TextSize = 18,
	Parent = pill,
})

-- Status row: pulsing dot + text, countdown on the right
local statusRow = make("Frame", {
	Name = "Status",
	Position = UDim2.fromOffset(0, 226),
	Size = UDim2.new(1, 0, 0, 20),
	BackgroundTransparency = 1,
	Parent = body,
})
local dot = make("Frame", {
	AnchorPoint = Vector2.new(0, 0.5),
	Position = UDim2.new(0, 0, 0.5, 0),
	Size = UDim2.fromOffset(8, 8),
	BackgroundColor3 = THEME.Teal,
	Parent = statusRow,
}, { corner(4) })
local statusText = label({
	Text = "Waiting for you to run /link…",
	Position = UDim2.fromOffset(16, 0),
	Size = UDim2.new(0.65, -16, 1, 0),
	TextSize = 14,
	TextColor3 = THEME.Muted,
	Parent = statusRow,
})
local countdownText = label({
	Text = "",
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.fromScale(1, 0),
	Size = UDim2.new(0.35, 0, 1, 0),
	TextXAlignment = Enum.TextXAlignment.Right,
	FontFace = THEME.SansMedium,
	TextSize = 14,
	TextColor3 = THEME.Muted,
	Parent = statusRow,
})

-- Progress bar
local barTrack = make("Frame", {
	Name = "Bar",
	Position = UDim2.fromOffset(0, 254),
	Size = UDim2.new(1, 0, 0, 4),
	BackgroundColor3 = THEME.PanelHi,
	Parent = body,
}, { corner(2) })
local barFill = make("Frame", {
	Size = UDim2.fromScale(1, 1),
	BackgroundColor3 = Color3.new(1, 1, 1),
	Parent = barTrack,
}, { corner(2), gradient(0) })

-- Action button (new code / retry), hidden unless needed
local actionBtn = make("TextButton", {
	Name = "Action",
	AnchorPoint = Vector2.new(0.5, 0),
	Position = UDim2.new(0.5, 0, 0, 166),
	Size = UDim2.new(1, 0, 0, 44),
	BackgroundColor3 = Color3.new(1, 1, 1),
	Text = "Get a new code",
	TextColor3 = THEME.Ink,
	FontFace = THEME.SansHeavy,
	TextSize = 17,
	AutoButtonColor = false,
	Visible = false,
	Parent = body,
}, { corner(12), gradient(0) })

-- Success view
local success = make("CanvasGroup", {
	Name = "Success",
	Size = UDim2.fromScale(1, 1),
	BackgroundTransparency = 1,
	GroupTransparency = 1,
	Visible = false,
	Parent = body,
})
local ring = make("Frame", {
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.new(0.5, 0, 0, 74),
	Size = UDim2.fromOffset(96, 96),
	BackgroundTransparency = 1,
	Parent = success,
}, { corner(48) })
local ringStroke = stroke(THEME.Green, 0.2, 3)
ringStroke.Parent = ring
local check = make("Frame", {
	AnchorPoint = Vector2.new(0.5, 0.5),
	Position = UDim2.new(0.5, 0, 0, 74),
	Size = UDim2.fromOffset(72, 72),
	BackgroundColor3 = THEME.Green,
	Parent = success,
}, { corner(36) })
local checkScale = make("UIScale", { Scale = 0, Parent = check })
label({
	Text = "✓",
	Size = UDim2.fromScale(1, 1),
	TextXAlignment = Enum.TextXAlignment.Center,
	FontFace = THEME.SansHeavy,
	TextSize = 40,
	TextColor3 = THEME.Ink,
	Parent = check,
})
local successTitle = label({
	Text = "You're linked",
	Position = UDim2.fromOffset(0, 136),
	Size = UDim2.new(1, 0, 0, 36),
	TextXAlignment = Enum.TextXAlignment.Center,
	FontFace = THEME.SansHeavy,
	TextSize = 30,
	Parent = success,
})
local successSub = label({
	Text = "",
	Position = UDim2.fromOffset(0, 176),
	Size = UDim2.new(1, 0, 0, 44),
	TextXAlignment = Enum.TextXAlignment.Center,
	TextWrapped = true,
	TextSize = 16,
	TextColor3 = THEME.Muted,
	Parent = success,
})

-- HUD pill to reopen the card
local hud = make("TextButton", {
	Name = "LinkPill",
	AnchorPoint = Vector2.new(1, 0),
	Position = UDim2.new(1, -16, 0, 64),
	Size = UDim2.fromOffset(150, 36),
	BackgroundColor3 = THEME.Ink,
	BackgroundTransparency = 0.12,
	Text = "",
	AutoButtonColor = false,
	Visible = false,
	Parent = gui,
}, { corner(18) })
local hudStroke = stroke(THEME.Amber, 0.5, 1)
hudStroke.Parent = hud
local hudDot = make("Frame", {
	AnchorPoint = Vector2.new(0, 0.5),
	Position = UDim2.new(0, 14, 0.5, 0),
	Size = UDim2.fromOffset(8, 8),
	BackgroundColor3 = THEME.Amber,
	Parent = hud,
}, { corner(4) })
local hudText = label({
	Text = "Link Discord",
	Position = UDim2.fromOffset(30, 0),
	Size = UDim2.new(1, -40, 1, 0),
	FontFace = THEME.SansBold,
	TextSize = 15,
	Parent = hud,
})

----------------------------------------------------------------------------------------------------
-- State
----------------------------------------------------------------------------------------------------
local isOpen = false
local isLinked = false
local currentCode: string? = nil
local expiresAt = 0 -- os.clock()
local totalTtl = 600
local mode: "loading" | "code" | "expired" | "error" | "linked" = "loading"

local codeViews = { tilesRow, pill, statusRow, barTrack }

local function setCodeViewsVisible(v: boolean)
	for _, inst in codeViews do
		(inst :: GuiObject).Visible = v
	end
end

local function open()
	if isOpen then
		return
	end
	isOpen = true
	rescale()
	scrim.Visible = true
	holder.Visible = true
	openScale.Scale = 0.92
	holderGroup.GroupTransparency = 1
	tween(scrim, 0.35, { BackgroundTransparency = 0.45 })
	tween(blur, 0.35, { Size = 14 })
	tween(holderGroup, 0.35, { GroupTransparency = 0 })
	tween(openScale, 0.5, { Scale = 1 }, Enum.EasingStyle.Back)
end

local function close()
	if not isOpen then
		return
	end
	isOpen = false
	tween(scrim, 0.25, { BackgroundTransparency = 1 })
	tween(blur, 0.25, { Size = 0 })
	tween(openScale, 0.25, { Scale = 0.95 })
	local t = tween(holderGroup, 0.25, { GroupTransparency = 1 })
	t.Completed:Once(function()
		if not isOpen then
			scrim.Visible = false
			holder.Visible = false
		end
	end)
end

local function setHud()
	hud.Visible = true
	if isLinked then
		hudText.Text = "Discord linked"
		hudStroke.Color = THEME.Green
		hudDot.BackgroundColor3 = THEME.Green
	else
		hudText.Text = "Link Discord"
		hudStroke.Color = THEME.Amber
		hudDot.BackgroundColor3 = THEME.Amber
	end
end

local function fmtTime(seconds: number): string
	seconds = math.max(0, math.floor(seconds))
	return string.format("%d:%02d", seconds // 60, seconds % 60)
end

local function revealCode(code: string)
	for i, t in tiles do
		local ch = string.sub(code, i, i)
		t.text.Text = ch
		t.text.TextTransparency = 1
		t.inner.Position = UDim2.fromOffset(0, 14)
		t.inner.BackgroundTransparency = 1
		t.stroke.Transparency = 1
		task.delay((i - 1) * 0.06, function()
			tween(t.inner, 0.55, { Position = UDim2.fromOffset(0, 0), BackgroundTransparency = 0 }, Enum.EasingStyle.Back)
			tween(t.stroke, 0.55, { Transparency = 0.88 })
			tween(t.text, 0.45, { TextTransparency = 0 })
		end)
	end
	commandText.Text = `<font color="#8A93B2">link</font>  {code}`
end

local function showLoading()
	mode = "loading"
	success.Visible = false
	actionBtn.Visible = false
	setCodeViewsVisible(true)
	title.Text = "Link your Discord"
	subtitle.Text = "Getting your code from the league office…"
	for _, t in tiles do
		t.text.Text = "•"
		t.text.TextTransparency = 0.6
		t.inner.Position = UDim2.fromOffset(0, 0)
		t.inner.BackgroundTransparency = 0
		t.stroke.Transparency = 0.88
	end
	commandText.Text = `<font color="#8A93B2">link  ······</font>`
	statusText.Text = "Connecting…"
	countdownText.Text = ""
	barFill.Size = UDim2.fromScale(1, 1)
end

local function showCode(code: string, ttlSeconds: number)
	mode = "code"
	currentCode = code
	totalTtl = math.max(ttlSeconds, 1)
	expiresAt = os.clock() + ttlSeconds
	success.Visible = false
	actionBtn.Visible = false
	setCodeViewsVisible(true)
	title.Text = "Link your Discord"
	subtitle.Text = "Run this in the league Discord server to connect your accounts."
	statusText.Text = "Waiting for you to run /link…"
	dot.BackgroundColor3 = THEME.Teal
	pillStroke.Color = THEME.Teal
	revealCode(code)
end

local function showExpired()
	mode = "expired"
	statusText.Text = "This code expired."
	dot.BackgroundColor3 = THEME.Red
	countdownText.Text = "0:00"
	pill.Visible = false
	actionBtn.Text = "Get a new code"
	actionBtn.Visible = true
	for _, t in tiles do
		tween(t.text, 0.3, { TextTransparency = 0.7 })
	end
end

local function showError(message: string)
	mode = "error"
	success.Visible = false
	setCodeViewsVisible(false)
	title.Text = "Can't reach the league office"
	subtitle.Text = message
	actionBtn.Text = "Try again"
	actionBtn.Visible = true
end

local function showLinked(discordUsername: string?, linkType: string?, announce: boolean)
	mode = "linked"
	isLinked = true
	setHud()
	if not announce then
		return
	end
	-- Celebrate
	open()
	setCodeViewsVisible(false)
	actionBtn.Visible = false
	title.Text = ""
	subtitle.Text = ""
	success.Visible = true
	success.GroupTransparency = 1
	checkScale.Scale = 0
	ring.Size = UDim2.fromOffset(72, 72)
	ringStroke.Transparency = 0
	successTitle.Text = if linkType == "alt" then "Alt account linked" else "You're linked"
	successSub.Text = if discordUsername and discordUsername ~= ""
		then `Connected to <b><font color="#F0F4FF">@{discordUsername}</font></b> on Discord`
		else "Your Discord is connected."
	eyebrow.Text = "ACCOUNT LINKED"
	tween(success, 0.3, { GroupTransparency = 0 })
	tween(checkScale, 0.6, { Scale = 1 }, Enum.EasingStyle.Back)
	tween(ring, 0.9, { Size = UDim2.fromOffset(150, 150) })
	tween(ringStroke, 0.9, { Transparency = 1 })
	task.delay(4, function()
		if mode == "linked" then
			close()
		end
	end)
end

----------------------------------------------------------------------------------------------------
-- Animation loop: rotating border, pulsing dot, countdown, tile sheen
----------------------------------------------------------------------------------------------------
local nextSweep = os.clock() + 1.2
RunService.RenderStepped:Connect(function(dt)
	if not isOpen then
		return
	end
	borderGradient.Rotation = (borderGradient.Rotation + dt * 40) % 360
	local pulse = (math.sin(os.clock() * 4) + 1) / 2
	dot.BackgroundTransparency = 0.1 + pulse * 0.6

	if mode == "code" then
		local left = expiresAt - os.clock()
		if left <= 0 then
			showExpired()
			barFill.Size = UDim2.fromScale(0, 1)
		else
			countdownText.Text = "Expires in " .. fmtTime(left)
			barFill.Size = UDim2.fromScale(math.clamp(left / totalTtl, 0, 1), 1)
			countdownText.TextColor3 = if left < 60 then THEME.Amber else THEME.Muted
		end
		if os.clock() >= nextSweep then
			nextSweep = os.clock() + 4
			-- sweep a highlight across each tile in turn
			for i, t in tiles do
				task.delay((i - 1) * 0.04, function()
					local g = t.stroke:FindFirstChild("Shine") :: UIGradient?
					if not g then
						return
					end
					g.Offset = Vector2.new(-1, 0)
					tween(g, 0.6, { Offset = Vector2.new(1, 0) }, Enum.EasingStyle.Sine)
				end)
			end
		end
	end
end)

-- Per-tile shine: a teal glint that runs along each tile's border
for _, t in tiles do
	local g = make("UIGradient", {
		Name = "Shine",
		Rotation = 25,
		Color = ColorSequence.new({
			ColorSequenceKeypoint.new(0, Color3.new(1, 1, 1)),
			ColorSequenceKeypoint.new(0.5, THEME.Teal),
			ColorSequenceKeypoint.new(1, Color3.new(1, 1, 1)),
		}),
		Offset = Vector2.new(-1, 0),
	})
	g.Parent = t.stroke
end

----------------------------------------------------------------------------------------------------
-- Input
----------------------------------------------------------------------------------------------------
local function hoverable(btn: GuiButton, base: Color3, hover: Color3)
	btn.MouseEnter:Connect(function()
		tween(btn, 0.15, { BackgroundColor3 = hover })
	end)
	btn.MouseLeave:Connect(function()
		tween(btn, 0.15, { BackgroundColor3 = base })
	end)
end
hoverable(closeBtn, THEME.Panel, THEME.PanelHi)
hoverable(hud, THEME.Ink, THEME.Panel)

closeBtn.Activated:Connect(close)
scrim.Activated:Connect(close)
actionBtn.Activated:Connect(function()
	showLoading()
	remote:FireServer("request")
end)
hud.Activated:Connect(function()
	if isOpen then
		close()
		return
	end
	if isLinked then
		eyebrow.Text = "ACCOUNT LINKED"
		showLinked(player:GetAttribute("FBLDiscord") :: string?, player:GetAttribute("FBLLinkType") :: string?, true)
		return
	end
	open()
	if mode ~= "code" then
		showLoading()
		remote:FireServer("request")
	end
end)
UserInputService.InputBegan:Connect(function(input, processed)
	if processed then
		return
	end
	if input.KeyCode == Enum.KeyCode.Escape or input.KeyCode == Enum.KeyCode.ButtonB then
		close()
	end
end)

local cam = workspace.CurrentCamera
if cam then
	cam:GetPropertyChangedSignal("ViewportSize"):Connect(rescale)
end
rescale()

----------------------------------------------------------------------------------------------------
-- Server messages
----------------------------------------------------------------------------------------------------
remote.OnClientEvent:Connect(function(msg: any)
	if typeof(msg) ~= "table" then
		return
	end
	if msg.kind == "unlinked" then
		isLinked = false
		setHud()
	elseif msg.kind == "loading" then
		if isOpen or not isLinked then
			open()
			showLoading()
		end
	elseif msg.kind == "code" then
		open()
		showCode(tostring(msg.code), tonumber(msg.ttlSeconds) or 600)
	elseif msg.kind == "error" then
		open()
		showError(tostring(msg.message))
	elseif msg.kind == "linked" then
		showLinked(msg.discordUsername, msg.linkType, msg.announce == true)
	end
end)

-- Don't leave the blur behind if the script is ever removed
gui.Destroying:Connect(function()
	blur:Destroy()
end)
