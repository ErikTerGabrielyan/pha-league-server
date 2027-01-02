--!strict
-- Building blocks for the big screen. Everything is placed in canvas pixels: the main screen is 1400 x 600 and the
-- side screens are 350 x 600.
local Util = require(script.Parent.Util)
local Config = require(script.Parent.Config) :: any

local Ui = {}

local T = Config.Theme
Ui.color = {
	accent = Util.color(T.Accent),
	bg = Util.color(T.Background),
	panel = Util.color(T.Panel),
	light = Util.color(T.PanelLight),
	text = Util.color(T.Text),
	muted = Util.color(T.Muted),
	good = Util.color(T.Good),
	bad = Util.color(T.Bad),
	line = Util.color(T.Line),
	dark = Util.color(T.Dark), -- text on it is white, or quiet
	quiet = Color3.fromRGB(190, 193, 200),
	black = Color3.fromRGB(20, 20, 20),
	white = Color3.new(1, 1, 1),
}

local fonts = {
	regular = Font.new(T.BodyFont, Enum.FontWeight.Regular),
	medium = Font.new(T.BodyFont, Enum.FontWeight.Bold),
	bold = Font.new(T.Font, Enum.FontWeight.Bold),
}
Ui.fonts = fonts

function Ui.new(class: string, props: { [string]: any }, parent: Instance?): any
	local o = Instance.new(class)
	for k, v in props do
		(o :: any)[k] = v
	end
	o.Parent = parent
	return o
end

function Ui.box(parent: Instance, x: number, y: number, w: number, h: number, color: Color3?, transparency: number?): Frame
	return Ui.new("Frame", {
		Position = UDim2.fromOffset(x, y),
		Size = UDim2.fromOffset(w, h),
		BackgroundColor3 = color or Ui.color.panel,
		BackgroundTransparency = if color then transparency or 0 else 1,
		BorderSizePixel = 0,
	}, parent)
end

function Ui.round(o: GuiObject, radius: number)
	Ui.new("UICorner", { CornerRadius = UDim.new(0, radius) }, o)
end

-- The league's block at the start of a header: yellow, with the one slanted edge a screen gets. Put text and pictures in the
-- frame it returns.
local LEAN = 12
function Ui.plate(parent: Instance, x: number, y: number, w: number, h: number, color: Color3): Frame
	local plate = Ui.box(parent, x, y, w, h)
	local d = math.tan(math.rad(LEAN)) * h / 2 -- how far the slant reaches either side of its middle
	local right = math.max(w - d - h / 2, w / 2)
	Ui.box(plate, 0, 0, math.min(w, math.ceil(right) + 1), h, color) -- overlaps, so no seam shows
	-- The slanted end is a square, cut through its middle by a gradient that goes from solid to clear at once.
	local end_ = Ui.box(plate, w - d - h / 2, 0, h, h, color)
	Ui.new("UIGradient", {
		Rotation = LEAN,
		Transparency = NumberSequence.new({
			NumberSequenceKeypoint.new(0, 0), NumberSequenceKeypoint.new(0.497, 0),
			NumberSequenceKeypoint.new(0.503, 1), NumberSequenceKeypoint.new(1, 1),
		}),
	}, end_)
	return plate
end

-- A short label on a solid block.
function Ui.tag(parent: Instance, x: number, y: number, w: number, h: number, text: string, color: Color3): Frame
	local tag = Ui.box(parent, x, y, w, h, color)
	Ui.text(tag, { Text = text, X = 8, Y = 0, W = w - 16, H = h, Size = math.floor(h * 0.84), Align = "Center", Color = Util.ink(color), Fit = true })
	return tag
end

-- A thin line, as between the rows of a table.
function Ui.rule(parent: Instance, x: number, y: number, w: number, color: Color3?): Frame
	return Ui.box(parent, x, y, w, 2, color or Ui.color.line)
end

-- The FBL ball, or the logo from Config if there is one.
function Ui.ball(parent: Instance, x: number, y: number, size: number)
	local logo = Util.image(Config.Event.Logo)
	if logo ~= "" then
		Ui.image(parent, x, y, size, size, logo)
		return
	end
	local function disc(on: Instance, at: number, d: number, color: Color3): Frame
		local c = Ui.box(on, at, at, d, d, color)
		Ui.new("UICorner", { CornerRadius = UDim.new(0.5, 0) }, c)
		return c
	end
	local ring = disc(parent, 0, size, Ui.color.black)
	ring.Position = UDim2.fromOffset(x, y)
	local edge = size * 0.07
	disc(ring, edge, size - edge * 2, Color3.fromRGB(232, 181, 74))
	disc(ring, edge, size - edge * 2.9, Util.color("#FBE30C"))
	local t = Ui.text(ring, { Text = "FBL", X = size * 0.12, Y = size * 0.24, W = size * 0.74, H = size * 0.5, Size = math.floor(size * 0.36), Align = "Center", Color = Ui.color.black, Fit = true })
	t.FontFace = Font.new("rbxasset://fonts/families/Montserrat.json", Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
end

export type TextProps = {
	Text: string,
	X: number,
	Y: number,
	W: number,
	Size: number, -- line height in canvas pixels
	H: number?,
	Color: Color3?,
	Align: string?, -- "Left" (default), "Center", "Right"
	Weight: string?, -- "regular", "medium", "bold" (default)
	Fit: boolean?, -- shrink to fit the width instead of cutting off
	Wrap: boolean?,
	Clear: number?, -- transparency
}

-- The body font fills more of its line than the headline font, so the same size would look bigger.
local BODY = 0.84

function Ui.text(parent: Instance, p: TextProps): TextLabel
	-- Roblox caps text at 100, so anything taller is a smaller label scaled up.
	local scale = if p.Size > 100 then p.Size / 100 else 1
	local size = p.Size / scale
	if p.Weight and p.Weight ~= "bold" then
		size *= BODY
	end
	local label = Ui.new("TextLabel", {
		BackgroundTransparency = 1,
		Position = UDim2.fromOffset(p.X, p.Y),
		Size = UDim2.fromOffset(p.W / scale, (p.H or p.Size) / scale),
		Text = p.Text,
		TextSize = size,
		TextColor3 = p.Color or Ui.color.text,
		TextTransparency = p.Clear or 0,
		FontFace = fonts[p.Weight or "bold"],
		TextXAlignment = (Enum.TextXAlignment :: any)[p.Align or "Left"],
		TextYAlignment = if p.Wrap then Enum.TextYAlignment.Top else Enum.TextYAlignment.Center,
		TextWrapped = p.Wrap == true,
		TextTruncate = if p.Fit or p.Wrap then Enum.TextTruncate.None else Enum.TextTruncate.AtEnd,
	}, parent)
	if p.Fit then
		label.TextScaled = true
		Ui.new("UITextSizeConstraint", { MaxTextSize = size, MinTextSize = 6 }, label)
	end
	if scale > 1 then
		Ui.new("UIScale", { Scale = scale }, label)
	end
	return label
end

function Ui.image(parent: Instance, x: number, y: number, w: number, h: number, image: string, fit: string?): ImageLabel
	return Ui.new("ImageLabel", {
		BackgroundTransparency = 1,
		Position = UDim2.fromOffset(x, y),
		Size = UDim2.fromOffset(w, h),
		Image = image,
		ScaleType = (Enum.ScaleType :: any)[fit or "Fit"],
	}, parent)
end

-- ---------------------------------------------------------------- league pieces
function Ui.head(parent: Instance, x: number, y: number, size: number, id: string, color: Color3?): ImageLabel
	local back = Ui.box(parent, x, y, size, size, color or Ui.color.light)
	local known = string.match(id, "^%d+$")
	if not known then
		-- Someone without a linked Roblox account: an outline of a person instead of an empty square.
		back.ClipsDescendants = true
		local gray = Ui.color.line:Lerp(Ui.color.muted, 0.35)
		Ui.round(Ui.box(back, size * 0.31, size * 0.18, size * 0.38, size * 0.38, gray), size)
		Ui.round(Ui.box(back, size * 0.14, size * 0.64, size * 0.72, size * 0.72, gray), size)
	end
	local img = Ui.image(back, 0, 0, size, size, if known then `rbxthumb://type=AvatarHeadShot&id={id}&w=150&h=150` else "")
	return img
end

function Ui.avatar(parent: Instance, x: number, y: number, size: number, id: string): ImageLabel
	local known = string.match(id, "^%d+$")
	return Ui.image(parent, x, y, size, size, if known then `rbxthumb://type=Avatar&id={id}&w=420&h=420` else "")
end

-- The team's logo, or a block in its color with its letters if it doesn't have one yet. on: the color behind it. A team's block
-- on its own color turns white, so it never disappears.
-- Logos Roblox couldn't load (Client fills this in). Those teams get their letters.
Ui.broken = {} :: { [string]: boolean }

function Ui.crest(parent: Instance, x: number, y: number, size: number, team: any, on: Color3?)
	local logo = Util.image(team.Logo)
	if logo ~= "" and not Ui.broken[logo] then
		-- No tile behind it: the white edge drawn around each logo stands out on any color. A little over size, because the
		-- picture has a margin.
		local extra = size * 0.06
		Ui.image(parent, x - extra, y - extra, size + extra * 2, size + extra * 2, logo)
		return
	end
	local a, b = Util.color(team.Primary), Util.color(team.Secondary)
	local ink = if math.abs(Util.luma(a) - Util.luma(b)) > 0.45 then b else Util.ink(a)
	if on and math.abs(a.R - on.R) + math.abs(a.G - on.G) + math.abs(a.B - on.B) < 0.45 then
		a, ink = Ui.color.white, Util.deep(team)
	end
	local block = Ui.box(parent, x, y, size, size, a)
	local edge = size * 0.07
	Ui.text(block, { Text = team.Code, X = edge, Y = 0, W = size - edge * 2, H = size, Size = math.floor(size * 0.7), Color = ink, Align = "Center", Fit = true })
end

-- Five stars, with halves. Players with no rating show NR.
function Ui.stars(parent: Instance, x: number, y: number, size: number, stars: number?, color: Color3?)
	if not stars then
		Ui.text(parent, { Text = "NOT RATED", X = x, Y = y, W = size * 6, Size = size, Color = Ui.color.muted, Weight = "medium" })
		return
	end
	local w, gap = size, size * 0.08
	for i = 1, 5 do
		local at = x + (i - 1) * (w + gap)
		local fill = math.clamp(stars - (i - 1), 0, 1)
		if fill < 1 then
			Ui.text(parent, { Text = "★", X = at, Y = y, W = w, Size = size, Align = "Center", Color = color or Ui.color.text, Clear = 0.8 }).TextTruncate = Enum.TextTruncate.None
		end
		if fill > 0 then -- half a star is a whole one cut off at its middle
			local part = Ui.box(parent, at, y, w * fill, size)
			part.ClipsDescendants = true
			Ui.text(part, { Text = "★", X = 0, Y = 0, W = w, Size = size, Align = "Center", Color = color or Ui.color.text }).TextTruncate = Enum.TextTruncate.None
		end
	end
	Ui.text(parent, { Text = Util.stars(stars), X = x + 5 * (w + gap) + 6, Y = y, W = size * 3, Size = size, Color = color or Ui.color.text })
end

-- Star cap bar. dark: on a dark background.
function Ui.cap(parent: Instance, x: number, y: number, w: number, used: number, cap: number, color: Color3, dark: boolean?)
	Ui.text(parent, { Text = "STAR CAP", X = x, Y = y, W = w / 2, Size = 24, Color = if dark then Ui.color.quiet else Ui.color.muted, Weight = "medium" })
	Ui.text(parent, { Text = `{Util.stars(used)} / {cap}`, X = x + w / 2, Y = y - 8, W = w / 2, Size = 30, Align = "Right", Color = if dark then Ui.color.white else Ui.color.text })
	local bar = Ui.box(parent, x, y + 26, w, 10, if dark then Ui.color.muted else Ui.color.line)
	Ui.box(bar, 0, 0, w * math.clamp(used / math.max(cap, 1), 0, 1), 10, if used > cap then Ui.color.bad else color)
end

-- A section heading over a line, like the top of a newspaper section.
function Ui.heading(parent: Instance, x: number, y: number, w: number, text: string, right: string?, accent: Color3)
	Ui.box(parent, x, y + 6, 12, 36, accent)
	Ui.text(parent, { Text = text, X = x + 24, Y = y, W = w - 24, Size = 48 })
	if right then
		Ui.text(parent, { Text = right, X = x, Y = y + 8, W = w, Size = 32, Color = Ui.color.muted, Align = "Right", Weight = "medium" })
	end
	Ui.rule(parent, x, y + 48, w, Ui.color.text)
end

-- The title across the top of a side screen, 60 high.
-- The bar between two rounds in a list of picks.
function Ui.roundBar(parent: Instance, x: number, y: number, w: number, h: number, round: number, accent: Color3): Frame
	local bar = Ui.box(parent, x, y, w, h, Ui.color.dark)
	bar.Name = "RoundBar"
	Ui.box(bar, 0, 0, 8, h, accent)
	Ui.text(bar, { Text = `ROUND {round}`, X = 20, Y = 0, W = w - 32, H = h, Size = h * 0.84, Color = Ui.color.white, Fit = true })
	return bar
end

function Ui.sideHeading(parent: Instance, w: number, text: string, accent: Color3)
	Ui.box(parent, 0, 0, w, 56, Ui.color.dark)
	Ui.box(parent, 0, 56, w, 4, accent)
	Ui.text(parent, { Text = text, X = 18, Y = 0, W = w - 84, H = 56, Size = 42, Color = Ui.color.white, Fit = true })
	Ui.ball(parent, w - 54, 6, 44)
end

-- A figure wearing one of the team's kits, turning slowly. Needs the blank figure the server leaves in DraftHall.
function Ui.kit(parent: Instance, x: number, y: number, w: number, h: number, team: any, which: string)
	local back = Ui.box(parent, x, y, w, h, Ui.color.light)
	local view = Ui.new("ViewportFrame", {
		Name = `Kit{which}`,
		BackgroundTransparency = 1,
		Size = UDim2.fromOffset(w, h - 32),
		Ambient = Color3.fromRGB(190, 190, 190),
		LightColor = Color3.new(1, 1, 1),
		LightDirection = Vector3.new(-1, -1, 1),
	}, back)
	view:SetAttribute("Team", team.Code)
	Ui.box(back, 0, h - 32, w, 32, Ui.color.dark)
	Ui.text(back, { Text = string.upper(which), X = 0, Y = h - 32, W = w, H = 32, Size = 26, Align = "Center", Color = Ui.color.white })
	local blank = script.Parent:FindFirstChild("Figure")
	if not blank then
		return
	end
	local world = Ui.new("WorldModel", {}, view)
	local figure = blank:Clone()
	Ui.dress(figure, team, which)
	figure:PivotTo(CFrame.new())
	figure.Parent = world
	local camera = Ui.new("Camera", { FieldOfView = 30 }, view)
	-- Figures face -Z. Look from just off to the side.
	camera.CFrame = CFrame.lookAt(Vector3.new(3, 0.8, -11), Vector3.new(0, -0.4, 0))
	view.CurrentCamera = camera
end

-- Puts a team's kit on a character. Teams with no jersey yet get plain team colors.
function Ui.dress(model: Model, team: any, which: string)
	local kit = team[which]
	local ownPants = kit and (not kit.Pants or kit.Pants == 0) -- a jersey without pants goes with whatever they're wearing
	for _, d in model:GetChildren() do
		if d:IsA("Shirt") or (d:IsA("Pants") and not ownPants) or d:IsA("ShirtGraphic") then
			d:Destroy()
		end
	end
	if kit then
		Ui.new("Shirt", { ShirtTemplate = Util.image(kit.Shirt) }, model)
		if kit.Pants and kit.Pants ~= 0 then
			Ui.new("Pants", { PantsTemplate = Util.image(kit.Pants) }, model)
		end
		if ownPants and not model:FindFirstChildOfClass("Pants") then -- the blank figure: bare gray legs would look unfinished
			local colors = model:FindFirstChildOfClass("BodyColors") or Ui.new("BodyColors", {}, model)
			colors.LeftLegColor3, colors.RightLegColor3 = Util.color(team.Secondary), Util.color(team.Secondary)
		end
		return
	end
	local home = which == "Home"
	local top = Util.color(if home then team.Primary else team.Secondary)
	local legs = Util.color(if home then team.Secondary else team.Primary)
	local colors = model:FindFirstChildOfClass("BodyColors") or Ui.new("BodyColors", {}, model)
	for _, part in { "TorsoColor3", "LeftArmColor3", "RightArmColor3" } do
		colors[part] = top
	end
	colors.LeftLegColor3 = legs
	colors.RightLegColor3 = legs
end

return Ui
