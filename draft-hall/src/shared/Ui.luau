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
	black = Color3.fromRGB(20, 20, 20),
	white = Color3.new(1, 1, 1),
}

local fonts = {
	regular = Font.new(T.Font, Enum.FontWeight.Regular),
	medium = Font.new(T.Font, Enum.FontWeight.Medium),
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

-- A solid block with a slanted end, like the plates on a scoreboard. Which ends: "right" (default), "left" or "both".
-- Put text and pictures in the frame it returns.
local LEAN = 12
function Ui.plate(parent: Instance, x: number, y: number, w: number, h: number, color: Color3, ends: string?, lean: number?): Frame
	local plate = Ui.box(parent, x, y, w, h)
	local angle = lean or LEAN
	local d = math.tan(math.rad(angle)) * h / 2 -- how far the slant reaches either side of its middle
	local which = ends or "right"
	local left = if which == "right" then 0 else math.min(d + h / 2, w / 2)
	local right = if which == "left" then w else math.max(w - d - h / 2, w / 2)
	left, right = math.max(0, math.floor(left) - 1), math.min(w, math.ceil(right) + 1) -- overlap, so no seam shows
	Ui.box(plate, left, 0, right - left, h, color)
	-- Each slanted end is a square, cut through its middle by a gradient that goes from solid to clear at once.
	local function cut(middle: number, clearFrom: number, clearTo: number)
		local end_ = Ui.box(plate, middle - h / 2, 0, h, h, color)
		Ui.new("UIGradient", {
			Rotation = angle,
			Transparency = NumberSequence.new({
				NumberSequenceKeypoint.new(0, clearFrom), NumberSequenceKeypoint.new(0.497, clearFrom),
				NumberSequenceKeypoint.new(0.503, clearTo), NumberSequenceKeypoint.new(1, clearTo),
			}),
		}, end_)
	end
	if which ~= "right" then
		cut(d, 1, 0)
	end
	if which ~= "left" then
		cut(w - d, 0, 1)
	end
	return plate
end

-- A short label on a slanted plate.
function Ui.tag(parent: Instance, x: number, y: number, w: number, h: number, text: string, color: Color3): Frame
	local tag = Ui.plate(parent, x, y, w, h, color, "both")
	local d = math.tan(math.rad(LEAN)) * h
	Ui.text(tag, { Text = text, X = d + 4, Y = 0, W = w - d * 2 - 8, H = h, Size = math.floor(h * 0.8), Align = "Center", Color = Util.ink(color), Fit = true })
	return tag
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

-- The field, behind everything else: mown stripes and white markings. Faint on charcoal, or as green as the real one.
function Ui.turf(parent: Instance, w: number, h: number, base: Color3, light: Color3, lines: number)
	Ui.box(parent, 0, 0, w, h, base)
	for i = 0, math.ceil(w / 200) - 1 do
		Ui.box(parent, i * 200, 0, math.min(100, w - i * 200), h, light)
	end
	local white = Ui.color.white
	Ui.box(parent, w / 2 - 2, 0, 4, h, white, lines)
	local d = h * 0.62
	local circle = Ui.box(parent, (w - d) / 2, (h - d) / 2, d, d, white, 1)
	Ui.new("UICorner", { CornerRadius = UDim.new(0.5, 0) }, circle)
	Ui.new("UIStroke", { Color = white, Thickness = 4, Transparency = lines }, circle)
	local gw, gh = w * 0.09, h * 0.56
	for _, x in { 0, w - gw } do -- the two goal areas
		Ui.box(parent, x, (h - gh) / 2, gw, 4, white, lines)
		Ui.box(parent, x, (h + gh) / 2 - 4, gw, 4, white, lines)
		Ui.box(parent, if x == 0 then gw - 4 else x, (h - gh) / 2 + 4, 4, gh - 8, white, lines)
	end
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

function Ui.text(parent: Instance, p: TextProps): TextLabel
	-- Roblox caps text at 100, so anything taller is a smaller label scaled up.
	local scale = if p.Size > 100 then p.Size / 100 else 1
	local size = p.Size / scale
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
	Ui.round(back, size // 8)
	local known = string.match(id, "^%d+$")
	local img = Ui.image(back, 0, 0, size, size, if known then `rbxthumb://type=AvatarHeadShot&id={id}&w=150&h=150` else "")
	Ui.round(img, size // 8)
	return img
end

function Ui.avatar(parent: Instance, x: number, y: number, size: number, id: string): ImageLabel
	local known = string.match(id, "^%d+$")
	return Ui.image(parent, x, y, size, size, if known then `rbxthumb://type=Avatar&id={id}&w=420&h=420` else "")
end

-- The team's logo, or a crest with its letters if it doesn't have one yet.
function Ui.crest(parent: Instance, x: number, y: number, size: number, team: any)
	local logo = Util.image(team.Logo)
	if logo ~= "" then
		Ui.image(parent, x, y, size, size, logo)
		return
	end
	local a, b = Util.color(team.Primary), Util.color(team.Secondary)
	local edge = math.max(2, size // 22)
	local outer = Ui.box(parent, x, y, size, size, b)
	Ui.round(outer, size // 5)
	local inner = Ui.box(outer, edge, edge, size - edge * 2, size - edge * 2, a)
	Ui.round(inner, size // 5 - edge // 2)
	-- Letters in the second color unless it's too close to the first to read.
	local ink = if math.abs(Util.luma(a) - Util.luma(b)) > 0.25 then b else Util.ink(a)
	Ui.text(inner, { Text = team.Code, X = edge, Y = 0, W = size - edge * 4, H = size - edge * 2, Size = math.floor(size * 0.66), Color = ink, Align = "Center", Fit = true })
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
			Ui.text(parent, { Text = "★", X = at, Y = y, W = w, Size = size, Align = "Center", Color = Ui.color.white, Clear = 0.78 }).TextTruncate = Enum.TextTruncate.None
		end
		if fill > 0 then -- half a star is a whole one cut off at its middle
			local part = Ui.box(parent, at, y, w * fill, size)
			part.ClipsDescendants = true
			Ui.text(part, { Text = "★", X = 0, Y = 0, W = w, Size = size, Align = "Center", Color = color or Ui.color.accent }).TextTruncate = Enum.TextTruncate.None
		end
	end
	Ui.text(parent, { Text = Util.stars(stars), X = x + 5 * (w + gap) + 6, Y = y, W = size * 3, Size = size, Color = color or Ui.color.accent })
end

-- Star cap bar.
function Ui.cap(parent: Instance, x: number, y: number, w: number, used: number, cap: number, color: Color3)
	Ui.text(parent, { Text = "STAR CAP", X = x, Y = y, W = w / 2, Size = 22, Color = Ui.color.muted, Weight = "medium" })
	Ui.text(parent, { Text = `{Util.stars(used)} / {cap}`, X = x + w / 2, Y = y, W = w / 2, Size = 22, Align = "Right" })
	local bar = Ui.box(parent, x, y + 25, w, 10, Ui.color.white, 0.85)
	Ui.box(bar, 0, 0, w * math.clamp(used / math.max(cap, 1), 0, 1), 10, if used > cap then Ui.color.bad else color)
end

-- A section heading, with a slash in the accent color.
function Ui.heading(parent: Instance, x: number, y: number, w: number, text: string, right: string?, accent: Color3)
	Ui.box(parent, x + 5, y + 4, 9, 38, accent).Rotation = LEAN
	Ui.text(parent, { Text = text, X = x + 28, Y = y, W = w - 28, Size = 46 })
	if right then
		Ui.text(parent, { Text = right, X = x, Y = y + 6, W = w, Size = 30, Color = Ui.color.muted, Align = "Right", Weight = "medium" })
	end
end

-- The title across the top of a side screen, 60 high.
function Ui.sideHeading(parent: Instance, w: number, text: string, accent: Color3)
	Ui.box(parent, 0, 0, w, 54, Ui.color.white)
	Ui.box(parent, 0, 54, w, 6, accent)
	local tag = Ui.plate(parent, 0, 0, w - 58, 54, Ui.color.black)
	Ui.text(tag, { Text = text, X = 18, Y = 0, W = w - 100, H = 54, Size = 40, Fit = true })
	Ui.ball(parent, w - 52, 5, 44)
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
	Ui.box(back, 0, h - 32, w, 32, Ui.color.black)
	Ui.text(back, { Text = string.upper(which), X = 0, Y = h - 32, W = w, H = 32, Size = 26, Align = "Center" })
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
	for _, d in model:GetChildren() do
		if d:IsA("Shirt") or d:IsA("Pants") or d:IsA("ShirtGraphic") then
			d:Destroy()
		end
	end
	local kit = team[which]
	if kit then
		Ui.new("Shirt", { ShirtTemplate = Util.image(kit.Shirt) }, model)
		if kit.Pants and kit.Pants ~= 0 then
			Ui.new("Pants", { PantsTemplate = Util.image(kit.Pants) }, model)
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
