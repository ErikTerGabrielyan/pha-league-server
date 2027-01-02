--!strict
-- A team's jersey as a thing of its own, without a body: held up on stage, and hanging next to every team's sign.
local Shared = script.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)

local Jersey = {}
Jersey.W, Jersey.H = 2.7, 3
local W, H, SLEEVE, CUFF, THICK = Jersey.W, Jersey.H, 0.95, 0.85, 0.22

-- Where the front and back of the cloth are in Roblox's shirt picture. On the sleeves only the cloth is used: below it the
-- picture is empty, where a player's bare arm would be.
local PIECES = {
	Torso = { front = 231, back = 427, y = 74, w = 128, h = 128, size = Vector2.new(540, 600) },
	["Right Arm"] = { front = 217, back = 85, y = 355, w = 64, h = 43, size = Vector2.new(190, 170) },
	["Left Arm"] = { front = 308, back = 440, y = 355, w = 64, h = 43, size = Vector2.new(190, 170) },
}

-- Teams without an away jersey picture get their colors the other way around.
local function colorsOf(team: any, which: string): any
	if which == "Home" then
		return team
	end
	local t = table.clone(team)
	t.Primary, t.Secondary = team.Secondary, team.Primary
	return t
end

-- A flat shirt: the blank figure without its head and legs. nil until the figure has loaded.
function Jersey.make(team: any, which: string): Model?
	local figure = Shared:FindFirstChild("Figure")
	if not figure then
		return nil
	end
	local m = figure:Clone() :: Model
	local humanoid = m:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.RequiresNeck = false
		humanoid.EvaluateStateMachine = false
	end
	for _, d in m:GetDescendants() do
		if d:IsA("Motor6D") or d:IsA("Accessory") or d:IsA("Decal") then
			d:Destroy()
		elseif d:IsA("BasePart") then
			d.Anchored, d.CanCollide, d.CanQuery, d.CanTouch = true, false, false, false
			if not PIECES[d.Name] then
				d.Transparency = 1
			end
		end
	end
	Ui.dress(m, team, which)
	-- Under the cloth, so nothing gray shows where the picture is see-through.
	local t = colorsOf(team, which)
	local colors = m:FindFirstChildOfClass("BodyColors") or Ui.new("BodyColors", {}, m)
	local kit = team[which]
	local cloth = Util.color(if kit and kit.Cloth then kit.Cloth else t.Primary)
	local sleeves = if kit then cloth else Util.color(t.Secondary)
	colors.TorsoColor3 = cloth
	colors.LeftArmColor3, colors.RightArmColor3 = sleeves, sleeves
	return m
end

-- Hangs it from the top middle of the collar. open: 0 folded up, 1 all the way down.
function Jersey.place(m: Model, top: CFrame, open: number, scale: number)
	local h = math.max(0.15, H * open)
	for _, p in m:GetChildren() do
		if p:IsA("BasePart") and not PIECES[p.Name] then
			p.CFrame = top
		end
	end
	local torso = m:FindFirstChild("Torso") :: BasePart
	torso.Size = Vector3.new(W, h, THICK) * scale
	torso.CFrame = top * CFrame.new(0, -h / 2 * scale, 0)
	for _, s in { -1, 1 } do
		local arm = m:FindFirstChild(if s == 1 then "Right Arm" else "Left Arm") :: BasePart
		arm.Size = Vector3.new(SLEEVE, math.max(0.15, CUFF * open), THICK * 0.95) * scale
		arm.CFrame = top * CFrame.new(s * (W / 2 - 0.12) * scale, -0.12 * scale, 0) * CFrame.Angles(0, 0, s * math.rad(32)) * CFrame.new(s * 0.36 * scale, -0.3 * open * scale, 0)
	end
end

-- Roblox blurs shirts this close up, so the same picture goes on top at full size. Teams with no jersey picture get one
-- drawn in their colors, with their logo on the chest.
-- parent: where the prints go. nil puts each one in its own part.
function Jersey.prints(m: Model, team: any, which: string, face: Enum.NormalId, parent: Instance?): { SurfaceGui }
	local guis = {}
	local kit = team[which]
	local function gui(name: string, part: BasePart, size: Vector2, light: number): SurfaceGui
		local g = Ui.new("SurfaceGui", {
			Name = name, Adornee = part, Face = face, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = size, LightInfluence = light, ResetOnSpawn = false,
		}, parent or part)
		table.insert(guis, g)
		return g
	end
	if kit then
		for name, piece in PIECES do
			local part = m:FindFirstChild(name) :: BasePart
			if kit.Sleeveless and name ~= "Torso" then
				part.Transparency = 1
				continue
			end
			Ui.new("ImageLabel", {
				Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Image = Util.image(kit.Shirt),
				ImageRectOffset = Vector2.new(if face == Enum.NormalId.Back then piece.back else piece.front, piece.y), ImageRectSize = Vector2.new(piece.w, piece.h),
			}, gui(if name == "Torso" then "HeldJerseyFront" else "HeldJerseySleeve", part, piece.size, 1))
		end
	else
		local t = colorsOf(team, which)
		local color = Util.color(t.Primary)
		local on = if Util.block(t) == color then Util.onTeam(t) else Util.bright(t)
		local f = Ui.box(gui("HeldJerseyFront", m:FindFirstChild("Torso") :: BasePart, Vector2.new(540, 600), 0.6), 0, 0, 540, 600, color)
		Ui.box(f, 170, 0, 200, 26, on) -- collar
		Ui.crest(f, 160, 80, 220, t, color)
		Ui.text(f, { Text = string.upper(team.Nick), X = 30, Y = 320, W = 480, Size = 110, Align = "Center", Color = Util.ink(color), Fit = true })
		Ui.box(f, 0, 470, 540, 26, on)
		Ui.box(f, 0, 512, 540, 12, on)
		Ui.box(f, 0, 576, 540, 24, on)
	end
	return guis
end

-- The home jersey as a flat picture, for screens and banners. cx: its middle. h: how tall.
function Jersey.flat(parent: Instance, cx: number, y: number, h: number, team: any)
	local k = h / H
	local kit = team.Home
	local color = Util.color(if kit and kit.Cloth then kit.Cloth else team.Primary)
	local function piece(name: string, x: number, top: number, w: number, tall: number, turn: number): Frame
		local b = Ui.box(parent, x, top, w, tall, color)
		b.Name, b.Rotation = "Jersey" .. name, turn
		if kit then
			local from = PIECES[name]
			local img = Ui.image(b, 0, 0, w, tall, Util.image(kit.Shirt), "Stretch")
			img.ImageRectOffset, img.ImageRectSize = Vector2.new(from.front, from.y), Vector2.new(from.w, from.h)
		end
		return b
	end
	if not (kit and kit.Sleeveless) then
		-- Out from the shoulders and down a little, tucked under the front. Seen from the front, the right sleeve is on the left.
		local w, tall = SLEEVE * k, 1.05 * k
		for _, s in { -1, 1 } do
			piece(if s == 1 then "Right Arm" else "Left Arm", cx - s * 1.354 * k - w / 2, y + 0.646 * k - tall / 2, w, tall, s * 58)
		end
	end
	local front = piece("Torso", cx - W * k / 2, y, W * k, h, 0)
	if not kit then
		local on = if Util.block(team) == color then Util.onTeam(team) else Util.bright(team)
		Ui.box(front, W * k * 0.32, 0, W * k * 0.36, h * 0.045, on)
		Ui.crest(front, W * k / 2 - h * 0.19, h * 0.2, h * 0.38, team, color)
		Ui.box(front, 0, h * 0.78, W * k, h * 0.045, on)
		Ui.box(front, 0, h * 0.96, W * k, h * 0.04, on)
	end
end

-- The logo and name on the chest of someone whose team has no jersey picture. Takes the last team's off first.
function Jersey.crest(character: Model, team: any, which: string)
	local chest = (character:FindFirstChild("UpperTorso") or character:FindFirstChild("Torso")) :: BasePart?
	if not chest then
		return
	end
	local old = chest:FindFirstChild("JerseyCrest")
	if old then
		old:Destroy()
	end
	if team[which] then
		return
	end
	local t = colorsOf(team, which)
	local h = math.round(400 * chest.Size.Y / chest.Size.X)
	local size = math.min(210, h * 0.56)
	local g = Ui.new("SurfaceGui", {
		Name = "JerseyCrest", Face = Enum.NormalId.Front, SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = Vector2.new(400, h), LightInfluence = 0.8,
	}, chest)
	Ui.crest(g, 200 - size / 2, h * 0.1, size, t, Util.color(t.Primary))
	Ui.text(g, { Text = string.upper(team.Nick), X = 30, Y = h * 0.1 + size + 8, W = 340, Size = h * 0.2, Align = "Center", Color = Util.ink(Util.color(t.Primary)), Fit = true })
end

-- 3D clothes would hide the jersey.
local COVERS = {
	[Enum.AccessoryType.Jacket] = true, [Enum.AccessoryType.Sweater] = true, [Enum.AccessoryType.Shirt] = true, [Enum.AccessoryType.TShirt] = true,
}

-- Puts it on someone, over their own look: only what they wear on top changes.
function Jersey.wear(character: Model, team: any, which: string)
	for _, d in character:GetChildren() do
		if d:IsA("Shirt") or d:IsA("ShirtGraphic") or (d:IsA("Accessory") and COVERS[d.AccessoryType]) then
			d:Destroy()
		end
	end
	Jersey.crest(character, team, which)
	local kit = team[which]
	if kit then
		Ui.new("Shirt", { ShirtTemplate = Util.image(kit.Shirt) }, character)
		return
	end
	local t = colorsOf(team, which)
	local colors = character:FindFirstChildOfClass("BodyColors") or Ui.new("BodyColors", {}, character)
	colors.TorsoColor3 = Util.color(t.Primary)
	colors.LeftArmColor3, colors.RightArmColor3 = Util.color(t.Primary), Util.color(t.Primary)
end

return Jersey
