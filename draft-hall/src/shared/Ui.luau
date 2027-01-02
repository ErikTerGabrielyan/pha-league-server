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
	black = Color3.fromRGB(6, 8, 12),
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

-- A rectangle that fades from one color to another. angle 0 = left to right, 90 = top to bottom.
function Ui.fade(parent: Instance, x: number, y: number, w: number, h: number, from: Color3, to: Color3, angle: number?, clearFrom: number?, clearTo: number?): Frame
	local f = Ui.box(parent, x, y, w, h, Ui.color.white)
	Ui.new("UIGradient", {
		Color = ColorSequence.new(from, to),
		Transparency = NumberSequence.new(clearFrom or 0, clearTo or 0),
		Rotation = angle or 0,
	}, f)
	return f
end

function Ui.round(o: GuiObject, radius: number)
	Ui.new("UICorner", { CornerRadius = UDim.new(0, radius) }, o)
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
	-- Drawn as pips so half stars are exact and no font is needed.
	local w, gap = size * 0.9, size * 0.22
	for i = 1, 5 do
		local pip = Ui.box(parent, x + (i - 1) * (w + gap), y + size * 0.3, w, size * 0.42, Ui.color.white, 0.85)
		local fill = math.clamp(stars - (i - 1), 0, 1)
		if fill > 0 then
			Ui.box(pip, 0, 0, w * fill, size * 0.42, color or Ui.color.accent)
		end
	end
	Ui.text(parent, { Text = `{Util.stars(stars)}★`, X = x + 5 * (w + gap) + 4, Y = y, W = size * 3, Size = size, Color = color or Ui.color.accent })
end

-- Star cap bar.
function Ui.cap(parent: Instance, x: number, y: number, w: number, used: number, cap: number, color: Color3)
	Ui.text(parent, { Text = "STAR CAP", X = x, Y = y, W = w / 2, Size = 22, Color = Ui.color.muted, Weight = "medium" })
	Ui.text(parent, { Text = `{Util.stars(used)} / {cap}`, X = x + w / 2, Y = y, W = w / 2, Size = 22, Align = "Right" })
	local bar = Ui.box(parent, x, y + 26, w, 8, Ui.color.white, 0.88)
	Ui.box(bar, 0, 0, w * math.clamp(used / math.max(cap, 1), 0, 1), 8, if used > cap then Ui.color.bad else color)
end

-- A section heading with a short rule in the accent color.
function Ui.heading(parent: Instance, x: number, y: number, w: number, text: string, right: string?, accent: Color3)
	Ui.box(parent, x, y + 6, 6, 32, accent)
	Ui.text(parent, { Text = text, X = x + 18, Y = y, W = w - 18, Size = 44 })
	if right then
		Ui.text(parent, { Text = right, X = x, Y = y + 6, W = w, Size = 30, Color = Ui.color.muted, Align = "Right", Weight = "medium" })
	end
end

-- A figure wearing one of the team's kits, turning slowly. Needs the blank figure the server leaves in DraftHall.
function Ui.kit(parent: Instance, x: number, y: number, w: number, h: number, team: any, which: string)
	local back = Ui.box(parent, x, y, w, h, Ui.color.light)
	Ui.fade(back, 0, h * 0.35, w, h * 0.65, Util.bright(team), Util.bright(team), 90, 1, 0.65)
	local view = Ui.new("ViewportFrame", {
		Name = `Kit{which}`,
		BackgroundTransparency = 1,
		Size = UDim2.fromOffset(w, h - 26),
		Ambient = Color3.fromRGB(190, 190, 190),
		LightColor = Color3.new(1, 1, 1),
		LightDirection = Vector3.new(-1, -1, 1),
	}, back)
	view:SetAttribute("Team", team.Code)
	Ui.text(back, { Text = string.upper(which), X = 0, Y = h - 30, W = w, Size = 24, Align = "Center", Color = Ui.color.text, Weight = "medium" })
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
