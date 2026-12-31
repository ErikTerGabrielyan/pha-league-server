-- What makes the hall the FBL's: the floor, the sign boards, the league's ball and the championship banners.
local roblox = require("@lune/roblox")
local Instance, CFrame, Color3, Enum, UDim2, UDim, Vector2 = roblox.Instance, roblox.CFrame, roblox.Color3, roblox.Enum, roblox.UDim2, roblox.UDim, roblox.Vector2
local V, M, rgb, A = roblox.Vector3.new, Enum.Material, Color3.fromRGB, CFrame.Angles
local champions = require("./champions")

local COLORS = {
	yellow = rgb(251, 227, 12), black = rgb(20, 20, 20), white = rgb(245, 245, 242),
}

local F = { colors = COLORS }

-- ---------------------------------------------------------------- signs that never change, drawn into the place itself
local function new(class, props, parent)
	local o = Instance.new(class)
	for k, v in props do
		o[k] = v
	end
	o.Parent = parent
	return o
end

local function box(parent, x, y, w, h, color)
	return new("Frame", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = color, BorderSizePixel = 0 }, parent)
end

local function text(parent, words, x, y, w, h, color, align)
	local t = new("TextLabel", {
		Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundTransparency = 1, Text = words, TextColor3 = color,
		FontFace = roblox.Font.new("rbxasset://fonts/families/Oswald.json", Enum.FontWeight.Bold), TextScaled = true,
		TextXAlignment = Enum.TextXAlignment[align or "Center"],
	}, parent)
	return t
end

-- The FBL ball. Matches Ui.ball on the screens.
local function ball(parent, x, y, size)
	local function disc(on, dx, dy, d, color)
		local c = box(on, dx, dy, d, d, color)
		new("UICorner", { CornerRadius = UDim.new(0.5, 0) }, c)
		return c
	end
	local ring = disc(parent, x, y, size, COLORS.black)
	local edge = size * 0.07
	disc(ring, edge, edge, size - edge * 2, rgb(232, 181, 74))
	disc(ring, edge, edge, size - edge * 2.9, COLORS.yellow)
	local t = text(ring, "FBL", size * 0.14, size * 0.24, size * 0.7, size * 0.5, COLORS.black)
	t.FontFace = roblox.Font.new("rbxasset://fonts/families/Montserrat.json", Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
end

-- lit: how much of the room's light falls on it. 0 shines like the screens.
local function sign(part, face, w, h, back, lit)
	local gui = new("SurfaceGui", {
		Name = "Print", Face = Enum.NormalId[face], SizingMode = Enum.SurfaceGuiSizingMode.FixedSize, CanvasSize = Vector2.new(w, h),
		LightInfluence = lit or 0.5, MaxDistance = 1000,
	}, part)
	return box(gui, 0, 0, w, h, back)
end

return function(part)
	local function paint(parent, name, size, cf, color, material)
		local p = part(parent, name, size, cf, color, material)
		p.CanCollide, p.CanTouch, p.CanQuery, p.CastShadow = false, false, false, false
		return p
	end

	-- A black runner up the middle of the carpet to the stage, with the league's ball halfway.
	function F.floor(parent, X, z0, z1)
		local long, mid = z1 - z0, (z0 + z1) / 2
		paint(parent, "Runner", V(16.6, 0.08, long), V(0, 0.04, mid), rgb(34, 34, 36), M.Fabric)
		for _, s in { -1, 1 } do
			paint(parent, "RunnerEdge", V(0.5, 0.1, long), V(s * 8.05, 0.06, mid), COLORS.yellow)
		end
		local logo = paint(parent, "CenterLogo", V(14, 0.1, 14), CFrame.new(0, 0.13, 6) * A(0, math.pi / 2, 0), COLORS.yellow)
		logo.Transparency = 1
		local f = sign(logo, "Top", 400, 400, COLORS.yellow)
		f.BackgroundTransparency = 1
		ball(f, 0, 0, 400)
		f.Rotation = 180 -- read from the seats
	end

	-- Low sign boards in a black casing.
	function F.boards(parent, cf, long, words)
		local b = part(parent, "Board", V(long, 6, 0.8), cf * CFrame.new(0, 3, 0), COLORS.white)
		part(parent, "BoardKick", V(long, 1, 1), cf * CFrame.new(0, 0.5, 0), COLORS.black)
		part(parent, "BoardRail", V(long, 0.6, 1.2), cf * CFrame.new(0, 6.3, 0), COLORS.black)
		local w, h = math.floor(long * 20), 120
		local f = sign(b, "Front", w, h, COLORS.white)
		local n = math.max(1, long // 28)
		local each = w / n
		for i = 0, n - 1 do
			local say = words[i % #words + 1]
			if i % 2 == 1 then
				box(f, i * each, 0, each, h, COLORS.black)
			end
			ball(f, i * each + 24, 12, 76)
			text(f, say, i * each + 116, 10, each - 136, 80, if i % 2 == 1 then COLORS.yellow else COLORS.black, "Left")
		end
		return b
	end

	-- Black sign with the league's name; faces +Z.
	function F.nameplate(parent, name, size, cf, words, yellow)
		local p = part(parent, name, size, cf, if yellow then COLORS.yellow else COLORS.black)
		local h = 100
		local w = math.floor(h * size.X / size.Y)
		local f = sign(p, "Back", w, h, if yellow then COLORS.yellow else COLORS.black, 0)
		ball(f, 40, 10, 80)
		ball(f, w - 120, 10, 80)
		text(f, words, 140, 6, w - 280, 88, if yellow then COLORS.black else COLORS.yellow)
		return p
	end

	-- The league's ball printed on top of a flat part.
	function F.printBall(part_, size)
		local f = sign(part_, "Top", 400, 400, COLORS.yellow)
		f.BackgroundTransparency = 1
		f.Rotation = 180
		ball(f, 0, 0, size or 400)
	end

	-- A banner for every season's champion, newest nearest the stage.
	-- gap: how far from the middle a row starts, with half its banners on each side.
	function F.champions(parent, rows, top)
		local n = #champions
		local first = n // 2 -- the front row's share: an even number, so both sides match
		first -= first % 2
		for i, c in champions do
			local back = n - i -- 0 is the newest
			local row = if back < first then rows[1] else rows[2]
			local count = if back < first then first else n - first
			local k = count - 1 - (if back < first then back else back - first) -- left to right, oldest to newest
			local x
			if row.gap then
				local half = count / 2
				x = if k >= half then row.gap + 8 + (k - half) * 17 else -(row.gap + 8 + (half - 1 - k) * 17)
			else
				x = (k - (count - 1) / 2) * 21
			end
			local a, b = Color3.fromHex(c.primary), Color3.fromHex(c.secondary)
			local luma = 0.299 * a.R + 0.587 * a.G + 0.114 * a.B
			local ink = if luma > 0.58 then COLORS.black else COLORS.white
			paint(parent, "BannerPole", V(16, 0.5, 0.5), V(x, row.y + 7.2, row.z), COLORS.black, M.Metal)
			for _, e in { -6, 6 } do
				paint(parent, "BannerWire", V(0.12, top - row.y - 7.2, 0.12), V(x + e, (top + row.y + 7.2) / 2, row.z), COLORS.black, M.Metal)
			end
			local p = paint(parent, "ChampionBanner", V(15, 14, 0.3), V(x, row.y, row.z), a, M.Fabric)
			for _, face in { "Back", "Front" } do
				local f = sign(p, face, 300, 280, a)
				box(f, 0, 0, 300, 14, b)
				box(f, 0, 222, 300, 58, b)
				text(f, `SEASON {c.season}`, 14, 22, 272, 52, ink)
				text(f, string.upper(c.city), 14, 76, 272, 44, ink)
				text(f, string.upper(c.nick), 14, 114, 272, 98, ink)
				local lb = 0.299 * b.R + 0.587 * b.G + 0.114 * b.B
				text(f, "CHAMPIONS", 20, 224, 260, 52, if lb > 0.58 then COLORS.black else COLORS.white)
			end
		end
	end
	return F
end
