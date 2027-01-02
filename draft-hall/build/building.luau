-- The building around the stage, after FBL's first draft and awards hall: red glass doors, the brick and tile lobby, red
-- carpet stairs, the hallway of statues, and a dark theater with a striped drape and a gold floor. All sizes are in studs.
--
-- Walking in goes toward -Z: plaza, lobby (ground level), stairs up, Hall of Fame (HIGH studs up), and out at the top of
-- the theater, looking down at the stage.
local roblox = require("@lune/roblox")
local Instance, CFrame, Color3, Enum = roblox.Instance, roblox.CFrame, roblox.Color3, roblox.Enum
local V, M, rgb, A = roblox.Vector3.new, Enum.Material, Color3.fromRGB, CFrame.Angles
local champions = require("./champions")
local UP = A(0, 0, math.pi / 2) -- cylinders lie along X; this stands them up

local C = {
	-- The reds are only used on cloth, which comes out about half as bright in Roblox.
	red = rgb(244, 16, 28), redDark = rgb(190, 20, 34), glassRed = rgb(188, 30, 44), cream = rgb(232, 222, 198), creamDark = rgb(204, 192, 166),
	tile = rgb(238, 238, 234), gold = rgb(188, 140, 38), brass = rgb(206, 164, 84), wood = rgb(150, 104, 66), woodDark = rgb(92, 58, 38),
	black = rgb(20, 20, 20), night = rgb(24, 23, 27), white = rgb(240, 240, 236), yellow = rgb(251, 227, 12), gray = rgb(120, 120, 124), warm = rgb(255, 226, 170),
}
-- The colors of the old hall's bricks.
local BRICKS = { rgb(138, 66, 76), rgb(122, 58, 68), rgb(212, 184, 104), rgb(198, 170, 96), rgb(146, 130, 134), rgb(172, 150, 128) }

local HIGH = 50 -- the top of the theater, and the Hall of Fame's floor
local CENTER = -400 -- every row of seats is part of a circle around this point on the middle line
local ROWS, FIRST, DEEP, RISE = 22, 480.5, 5, 2
local HALF = 22 -- degrees of seats on each side of the middle
local BACK = FIRST + ROWS * DEEP -- where the landing behind the last row starts
local WALL = BACK + 22
local FAME0, FAME1 = CENTER + WALL + 1, CENTER + WALL + 191
local STAIR1 = FAME1 + 104
local LOBBY1 = STAIR1 + 120

local F = { colors = C, HIGH = HIGH }

return function(part, arena, addSeat)
	local function deco(parent, name, size, cf, color, material, shape)
		local p = part(parent, name, size, cf, color, material)
		p.CanCollide, p.CanTouch, p.CanQuery, p.CastShadow = false, false, false, false
		if shape then
			p.Shape = Enum.PartType[shape]
		end
		return p
	end
	local function glow(parent, size, cf, color)
		return deco(parent, "Glow", size, cf, color or C.warm, M.Neon)
	end
	local function light(parent, cf, range, brightness, down, color)
		local p = part(parent, "Fill", V(1, 1, 1), cf, C.white)
		p.Transparency, p.CanCollide, p.CanQuery, p.CanTouch, p.CastShadow = 1, false, false, false, false
		local l = Instance.new(if down then "SpotLight" else "PointLight")
		if down then
			l.Face, l.Angle = Enum.NormalId.Bottom, down
		end
		l.Range, l.Brightness, l.Color = range, brightness, color or rgb(255, 240, 214)
		l.Parent = p
		return l
	end
	-- A round slab. y is its top.
	local function disc(parent, name, d, h, at, color, material, solid)
		local p = part(parent, name, V(h, d, d), at * CFrame.new(0, -h / 2, 0) * UP, color, material)
		p.Shape = Enum.PartType.Cylinder
		p.CanCollide = solid ~= false
		p.CastShadow = false
		return p
	end
	F.disc = disc
	F.light = light
	F.deco = deco

	-- A wall of the old hall's big bricks, standing slightly proud of each other. cf: the middle of its face, facing +Z.
	-- hole: { x, y, w, h } from the middle, left open.
	local function bricks(parent, cf, w, h, hole, bw, bh)
		bw, bh = bw or 8, bh or 2.6
		local random = math.floor(w * 7 + h * 13)
		local function roll(n)
			random = (random * 1103 + 12345) % 1048576
			return math.floor(random / 64) % n
		end
		local rows = math.round(h / bh)
		bh = h / rows
		local function inside(x0, x1, y0, y1)
			return hole and x1 > hole[1] - hole[3] / 2 + 0.01 and x0 < hole[1] + hole[3] / 2 - 0.01 and y1 > hole[2] - hole[4] / 2 + 0.01 and y0 < hole[2] + hole[4] / 2 - 0.01
		end
		for r = 1, rows do
			local y1 = h / 2 - (r - 1) * bh
			local y0 = y1 - bh
			local spans = { { -w / 2, w / 2 } }
			if inside(-1e5, 1e5, y0 + bh * 0.4, y1 - bh * 0.4) then
				spans = { { -w / 2, hole[1] - hole[3] / 2 }, { hole[1] + hole[3] / 2, w / 2 } }
			end
			for _, s in spans do
				local x = s[1]
				local first = true
				while x < s[2] - 0.05 do
					local long = if first and r % 2 == 0 then bw / 2 else bw * (0.8 + roll(5) * 0.1)
					first = false
					local to = math.min(x + long, s[2])
					if s[2] - to < bw * 0.25 then
						to = s[2]
					end
					local out = roll(4) * 0.09
					deco(parent, "Brick", V(to - x - 0.14, bh - 0.14, 0.5), cf * CFrame.new((x + to) / 2, (y0 + y1) / 2, out - 0.25), BRICKS[roll(#BRICKS) + 1], M.Concrete)
					x = to
				end
			end
		end
	end
	F.bricks = bricks

	-- One big yellow FBL ball on a brass ring.
	function F.bigBall(parent, at, d)
		disc(parent, "BallRing", d * 0.72, 0.5, at * CFrame.new(0, 0.5, 0), C.brass, M.Metal)
		local b = part(parent, "BigBall", V(d, d, d), at * CFrame.new(0, 0.3 + d / 2, 0), C.yellow, M.SmoothPlastic)
		b.Shape = Enum.PartType.Ball
		b.Reflectance = 0.04
		return b
	end

	-- White stage truss: a frame with crossed bars, like the ones at the sides of the old stage.
	function F.lattice(parent, cf, w, h)
		local function bar(x0, y0, x1, y1, d)
			local long = math.sqrt((x1 - x0) ^ 2 + (y1 - y0) ^ 2)
			deco(parent, "TrussBar", V(long, d, d), cf * CFrame.new((x0 + x1) / 2, (y0 + y1) / 2, 0) * A(0, 0, math.atan2(y1 - y0, x1 - x0)), C.white, M.Metal, "Cylinder")
		end
		for _, x in { -w / 2, w / 2 } do
			bar(x, -h / 2, x, h / 2, 0.9)
		end
		local n = math.round(h / w)
		for i = 0, n do
			local y = -h / 2 + i * h / n
			bar(-w / 2, y, w / 2, y, 0.6)
			if i < n then
				bar(-w / 2, y, w / 2, y + h / n, 0.6)
				bar(w / 2, y, -w / 2, y + h / n, 0.6)
			end
		end
	end

	local function around(deg, r, y)
		return CFrame.new(0, y, CENTER) * A(0, math.rad(deg), 0) * CFrame.new(0, 0, r)
	end
	F.around = around
	-- Straight pieces end to end along a circle. depth: how deep, measured from r outward.
	local function ring(parent, name, from, to, n, r, depth, y, tall, color, material, each)
		local step = (to - from) / n
		for i = 1, n do
			local deg = from + (i - 0.5) * step
			local w = 2 * (r + depth) * math.tan(math.rad(math.abs(step)) / 2)
			local p = part(parent, name, V(w + 0.05, tall, depth), around(deg, r + depth / 2, y - tall / 2 - 0.004 * (i % 2)), color, material)
			p.CastShadow = false
			if each then
				each(p, deg, w)
			end
		end
	end
	F.ring = ring

	-- ------------------------------------------------------------ the theater
	function F.theater(room, seats)
		local top = 126
		-- The gold floor, and a red border where the seats begin.
		part(room, "Floor", V(470, 2, 260), V(0, -1, 0), C.gold, M.WoodPlanks)
		ring(room, "FloorBorder", -HALF, HALF, 12, FIRST - 15, 10, 0.08, 0.1, C.red, M.Fabric)
		part(room, "Ceiling", V(480, 2, 340), V(0, top + 1, 52), C.night)
		part(room, "StageWall", V(470, top, 2), V(0, top / 2, -113), C.night)
		for _, s in { -1, 1 } do
			part(room, "SideWall", V(2, top, 130), V(s * 234, top / 2, -48), C.night)
			-- From the side walls in to the first row.
			local a, b = V(s * 234, top / 2, 16), around(s * (HALF + 0.3), FIRST - 8, top / 2).Position
			part(room, "SideWall", V(2, top, (b - a).Magnitude + 1), CFrame.lookAt((a + b) / 2, b), C.night)
			-- Along the ends of the rows: walnut ribs with light between them.
			local long = WALL - FIRST + 9
			local wall = around(s * (HALF + 0.3), FIRST - 8 + long / 2, top / 2)
			part(room, "SideWall", V(2, top, long), wall, C.redDark, M.Fabric)
			for k = 0, 20 do
				local at = wall * CFrame.new(-s * 1.4, 0, -long / 2 + 3 + k * (long - 6) / 20)
				deco(room, "Rib", V(top, 2.6, 2.6), at * UP, C.woodDark, M.Wood, "Cylinder")
				if k % 2 == 1 then
					glow(room, V(0.3, 22, 0.3), at * CFrame.new(-s * 0.2, 22, (long - 6) / 40))
				end
			end
		end
		-- A sky of small lights, as the old hall had.
		local seed = 11
		for i = 1, 150 do
			seed = (seed * 7919 + 101) % 1000003
			local x = seed % 420 - 210
			seed = (seed * 7919 + 101) % 1000003
			local d = 0.5 + seed % 3 * 0.25
			deco(room, "Star", V(d, d, d), V(x, top - 0.3, seed % 270 - 90), C.white, M.Neon, "Ball")
		end

		-- The rows: red carpet, curved around the stage.
		for r = 1, ROWS do
			local at, y = FIRST + (r - 1) * DEEP, 4 + r * RISE
			ring(seats, "Row", -HALF, HALF, 12, at, DEEP, y, y, C.red, M.Fabric)
			for _, s in { -1, 1 } do
				for _, block in { { 1.25, 11 }, { 12, HALF - 0.1 } } do
					local wide = (block[2] - block[1]) / 3
					for k = 0, 2 do
						local deg = s * (block[1] + (k + 0.5) * wide)
						local w = 2 * (at + 2) * math.tan(math.rad(wide) / 2)
						local base = around(deg, at + 3, y)
						local n = math.floor(w / 4.6)
						local each = w / n
						for i = 1, n do
							addSeat(seats, "Seat", base * CFrame.new((i - (n + 1) / 2) * each, 1.5, -0.1), V(each - 0.5, 0.7, 2.2), C.redDark)
						end
						-- The backs are one piece per block: a padded roll along the top, and wood behind.
						local back = base * CFrame.new(0, 1.6, 1.25) * A(math.rad(8), 0, 0)
						local b = part(seats, "SeatBack", V(w - 0.3, 2.6, 0.5), back * CFrame.new(0, 1.3, 0), C.redDark, M.Fabric)
						b.CastShadow = false
						deco(seats, "SeatRoll", V(w - 0.3, 0.9, 0.9), back * CFrame.new(0, 2.6, -0.05), C.redDark, M.Fabric, "Cylinder")
						deco(seats, "SeatWood", V(w - 0.2, 3.9, 0.16), back * CFrame.new(0, 0.7, 0.34), C.wood, M.Wood)
					end
				end
			end
		end
		-- The front of the first row, and the landing behind the last one.
		ring(seats, "RowFront", -HALF, HALF, 12, FIRST - 0.4, 0.4, 5.9, 5.9, C.woodDark, M.Wood)
		ring(seats, "RowFrontTrim", -HALF, HALF, 12, FIRST - 0.6, 0.3, 6.1, 0.5, C.brass, M.Metal)
		ring(seats, "Landing", -HALF, HALF, 12, BACK, WALL - BACK, HIGH, HIGH, C.red, M.Fabric)
		ring(room, "BackWall", 1.35, HALF + 0.4, 6, WALL, 2, top, top - HIGH, C.night)
		ring(room, "BackWall", -1.35, -HALF - 0.4, 6, WALL, 2, top, top - HIGH, C.night)
		part(room, "BackWall", V(32, top - HIGH - 22, 2), V(0, (top + HIGH + 22) / 2, CENTER + WALL + 1), C.night)
		-- Steps between the rows, down to the floor: two to a row.
		for r = -1, ROWS do
			local at, y = FIRST + (r - 1) * DEEP, 4 + r * RISE
			for _, aisle in { { 0, 18 }, { -11.5, 5.4 }, { 11.5, 5.4 } } do
				local deg, w = aisle[1], aisle[2]
				if r < 1 then
					part(seats, "AisleStep", V(w, y, DEEP), around(deg, at + DEEP / 2, y / 2), C.red, M.Fabric)
				end
				if y > 1 then
					part(seats, "AisleStep", V(w, math.min(y - 1, 2), 2.5), around(deg, at - 1.25, y - 1 - math.min(y - 1, 2) / 2), C.red, M.Fabric).CastShadow = false
				end
				for _, edge in { { at + 0.15, y }, { at - 2.35, y - 1 } } do
					deco(seats, "Nosing", V(w, 0.14, 0.3), around(deg, edge[1], edge[2] + 0.03), C.brass, M.Metal)
				end
			end
			if r % 2 == 0 then
				for _, s in { -1, 1 } do
					glow(seats, V(0.3, 0.3, 1.6), around(0, at + 2.5, y + 0.2) * CFrame.new(s * 9.3, 0, 0))
				end
			end
		end
	end

	-- ------------------------------------------------------------ the stage's surroundings
	-- Striped drapes behind the stage, brick walls around the side screens, and white truss between them.
	function F.proscenium(stage)
		for i = 0, 39 do
			local white = i // 2 % 2 == 0
			local p = deco(stage, "Drape", V(122, 6.4, 6.4), CFrame.new((i - 19.5) * 5.75, 65, -112.6) * UP, if white then C.white else rgb(38, 38, 41), M.SmoothPlastic, "Cylinder")
			p.CastShadow = false
		end
	end
	-- A brick wall with a screen in it. cf: the middle of the screen's face.
	function F.brickFrame(parent, cf, w, h)
		local W, H = w + 20, h + 22
		part(parent, "BrickWall", V(W, H, 2.4), cf * CFrame.new(0, 0, -1.9), rgb(70, 52, 50), M.Concrete)
		bricks(parent, cf * CFrame.new(0, 0, -0.35), W, H, { 0, 0, w + 4, h + 4 }, 11, 3.6)
		for _, e in { -1, 1 } do
			deco(parent, "BrickCap", V(W + 2, 1.6, 3.4), cf * CFrame.new(0, e * (H / 2 + 0.6), -1.4), C.brass, M.Metal)
			glow(parent, V(W - 2, 0.3, 0.3), cf * CFrame.new(0, e * (H / 2 - 0.4), 0.7))
		end
	end

	-- ------------------------------------------------------------ the Hall of Fame
	function F.fame(parent)
		local mid, long = (FAME0 + FAME1) / 2, FAME1 - FAME0
		part(parent, "FameFloor", V(78, 2, long + 2), V(0, HIGH - 1, mid), C.white, M.Marble).Reflectance = 0.04
		deco(parent, "Carpet", V(18, 0.12, long + 2), V(0, HIGH + 0.06, mid), C.red, M.Fabric)
		for _, s in { -1, 1 } do
			deco(parent, "CarpetEdge", V(0.5, 0.16, long + 2), V(s * 9.1, HIGH + 0.07, mid), C.brass, M.Metal)
			part(parent, "FameWall", V(2, 24, long), V(s * 38, HIGH + 12, mid), C.cream, M.Plaster)
			part(parent, "Skirting", V(0.6, 1.6, long), V(s * 36.8, HIGH + 0.8, mid), C.woodDark, M.Wood).CanCollide = false
			deco(parent, "Cornice", V(1.6, 1.4, long), V(s * 36.4, HIGH + 23.6, mid), C.brass, M.Metal)
			glow(parent, V(0.5, 0.4, long - 2), V(s * 35.9, HIGH + 24.7, mid))
			for _, z in { FAME0 + 0.4, FAME1 - 0.4 } do -- beside the doorways at both ends
				part(parent, "FameEnd", V(24, 42, 1.4), V(s * 27, HIGH + 21, z), C.cream, M.Plaster)
			end
		end
		for _, z in { FAME0 + 0.4, FAME1 - 0.4 } do
			part(parent, "FameEnd", V(32, 20, 1.4), V(0, HIGH + 32, z), C.cream, M.Plaster)
		end
		-- A barrel vault, with brass ribs.
		local R, half, n = 47, math.asin(37 / 47), 10
		local cy = HIGH + 24 - R * math.cos(half)
		for i = 1, n do
			local a = -half + (i - 0.5) * 2 * half / n
			local at = CFrame.new(0, cy, 0) * A(0, 0, a) * CFrame.new(0, R + 0.5, 0)
			local w = 2 * R * math.tan(half / n) + 0.12
			part(parent, "Vault", V(w, 1, long), CFrame.new(0, 0, mid) * at, if i % 2 == 0 then C.cream else rgb(238, 229, 207))
			for k = 0, 7 do
				deco(parent, "VaultRib", V(w, 0.7, 1.4), CFrame.new(0, 0, FAME0 + 0.8 + k * (long - 1.6) / 7) * at * CFrame.new(0, -0.7, 0), C.brass, M.Metal)
			end
		end
		-- The stands. The statues and their names are put on them when the place starts, from the league's history.
		local gap = (long - 1.6) / 12
		for i = 1, 24 do
			local s, k = if i % 2 == 1 then -1 else 1, (i - 1) // 2
			-- The first ones are the ones you meet first, coming up the stairs.
			local at = CFrame.new(s * 24.5, HIGH, FAME1 - 0.8 - (k + 0.5) * gap)
			for j, t in { { 11.4, rgb(134, 134, 140) }, { 9.4, C.brass }, { 8.8, rgb(226, 226, 228) } } do
				disc(parent, "FameStand", t[1], 0.7, at * CFrame.new(0, j * 0.7, 0), t[2], if j == 2 then M.Metal else M.Marble)
			end
			local spot = deco(parent, "FameSpot", V(4, 0.1, 4), at * CFrame.new(0, 2.1, 0) * A(0, s * math.pi / 2, 0), C.white)
			spot.Transparency = 1
			spot:SetAttribute("Place", i)
			-- An arched niche behind, with light around it.
			local wall = CFrame.new(s * 36.9, HIGH, at.Position.Z) * A(0, s * -math.pi / 2, 0)
			for j, t in { { 12.6, C.brass, 0 }, { 11.4, C.redDark, 0.12 } } do
				deco(parent, "Niche", V(t[1], 12, 0.2), wall * CFrame.new(0, 6, t[3]), t[2], if j == 1 then M.Metal else M.Fabric)
				deco(parent, "Niche", V(0.2, t[1], t[1]), wall * CFrame.new(0, 12, t[3]) * A(0, math.pi / 2, 0), t[2], if j == 1 then M.Metal else M.Fabric, "Cylinder")
			end
			local plaque = part(parent, "FamePlaque", V(7, 2.6, 0.3), at * A(0, s * -math.pi / 2, 0) * CFrame.new(0, 1.9, 6.5) * A(math.rad(-38), 0, 0), C.black, M.Metal)
			plaque:SetAttribute("Place", i)
			light(parent, at * CFrame.new(-s * 5, 19, 0) * A(0, 0, s * 0.3), 26, 2, 50)
		end
		for k = 0, 3 do
			light(parent, V(0, HIGH + 20, FAME0 + (k + 0.5) * long / 4), 44, 0.7)
		end
		-- The invisible door, a few steps in from the top of the stairs. The Doors script decides who can walk through it.
		local door = part(parent, "HallDoor", V(75.9, 46, 2), V(0, HIGH + 23, FAME1 - 16), C.white)
		door.Transparency, door.CanQuery, door.CanTouch, door.CastShadow = 1, false, false, false
		arena.nameplate(parent, "FameSign", V(30, 4.4, 0.6), V(0, HIGH + 27, FAME1 - 1.6) , "FBL HALL OF FAME", true)
		arena.nameplate(parent, "FameSign", V(30, 4.4, 0.6), V(0, HIGH + 27, FAME0 + 1.6), "DRAFT HALL", true)
	end

	-- ------------------------------------------------------------ the red stairs
	function F.stairs(parent)
		local steps, run, rest = HIGH, 1.92, 8
		local z = STAIR1
		for i = 1, steps do
			local deep = run + (if i == steps / 2 then rest else 0)
			part(parent, "GrandStep", V(30, 4, deep + 0.02), V(0, i - 2, z - deep / 2), C.red, M.Fabric).CastShadow = false
			deco(parent, "Nosing", V(30, 0.14, 0.3), V(0, i + 0.03, z - 0.1), C.brass, M.Metal)
			z -= deep
		end
		local long, mid = STAIR1 - FAME1, (STAIR1 + FAME1) / 2
		local slope = math.atan2(HIGH, long)
		for _, s in { -1, 1 } do
			part(parent, "StairWall", V(2, 100, long), V(s * 16, 50, mid), C.cream, M.Plaster)
			deco(parent, "Handrail", V(math.sqrt(HIGH ^ 2 + long ^ 2), 0.6, 0.6), CFrame.new(s * 14.2, HIGH / 2 + 4, mid) * A(slope, 0, 0) * A(0, math.pi / 2, 0), C.brass, M.Metal, "Cylinder")
			glow(parent, V(0.3, 0.3, math.sqrt(HIGH ^ 2 + long ^ 2)), CFrame.new(s * 14.8, HIGH / 2 + 3.4, mid) * A(slope, 0, 0))
		end
		part(parent, "StairCeiling", V(34, 2, math.sqrt(HIGH ^ 2 + long ^ 2) + 1), CFrame.new(0, HIGH / 2 + 31, mid) * A(slope, 0, 0), C.cream)
		for k = 0, 3 do
			light(parent, V(0, 16 + k * HIGH / 4, STAIR1 - (k + 0.5) * long / 4), 34, 0.9)
		end
		-- Every champion so far, oldest at the bottom: you climb through the seasons.
		for i, c in champions do
			local s, k = if i % 2 == 1 then -1 else 1, (i - 1) // 2
			local t = (k + 0.5) / 15
			arena.championBanner(parent, CFrame.new(s * 14.85, t * HIGH + 13, STAIR1 - t * long) * A(0, s * -math.pi / 2, 0), c, 0.42)
		end
	end

	-- ------------------------------------------------------------ the lobby
	function F.lobby(parent)
		local W, H, mid, long = 88, 46, (STAIR1 + LOBBY1) / 2, LOBBY1 - STAIR1
		part(parent, "LobbyFloor", V(W * 2, 2, long), V(0, -1, mid), C.tile, M.CeramicTiles)
		-- Big white tiles with black lines between them.
		for i = -10, 10 do
			deco(parent, "Grout", V(0.16, 0.03, long), V(i * 8, 0.01, mid), C.black)
		end
		for i = 1, 14 do
			deco(parent, "Grout", V(W * 2, 0.03, 0.16), V(0, 0.015, STAIR1 + i * 8), C.black)
		end
		part(parent, "LobbyCeiling", V(W * 2 + 4, 2, long), V(0, H + 1, mid - 1), C.cream)
		for _, s in { -1, 1 } do
			part(parent, "LobbyWall", V(2, H, long), V(s * (W + 1), H / 2, mid), C.cream, M.Plaster)
			deco(parent, "Skirting", V(0.5, 1.6, long), V(s * (W - 0.2), 0.8, mid), C.glassRed)
			part(parent, "LobbyWall", V(W - 16, H, 2), V(s * (16 + (W - 16) / 2), H / 2, STAIR1 - 1), C.cream, M.Plaster)
			-- Round columns.
			for _, z in { STAIR1 + 34, STAIR1 + 86 } do
				local p = part(parent, "Column", V(H, 5, 5), CFrame.new(s * 30, H / 2, z) * UP, C.cream)
				p.Shape = Enum.PartType.Cylinder
				disc(parent, "ColumnBase", 6.6, 2, CFrame.new(s * 30, 2, z), C.brass, M.Metal)
				disc(parent, "ColumnCap", 7.4, 1.2, CFrame.new(s * 30, H, z), C.brass, M.Metal, false)
				deco(parent, "Glow", V(0.4, 6.2, 6.2), CFrame.new(s * 30, H - 1.6, z) * UP, C.warm, M.Neon, "Cylinder")
			end
		end
		part(parent, "LobbyWall", V(34, H - 28, 2), V(0, 28 + (H - 28) / 2, STAIR1 - 1), C.cream, M.Plaster)
		-- The brick wall around the stairs.
		bricks(parent, CFrame.new(0, H / 2, STAIR1 + 0.6), 92, H, { 0, (28 - H) / 2, 31, 28 }, 6, 2)
		deco(parent, "PortalTrim", V(33, 1, 1.2), V(0, 28.4, STAIR1 + 1), C.brass, M.Metal)
		for _, s in { -1, 1 } do
			deco(parent, "PortalTrim", V(1, 28.9, 1.2), V(s * 16, 14.4, STAIR1 + 1), C.brass, M.Metal)
		end
		arena.nameplate(parent, "LobbySign", V(44, 6, 0.8), V(0, 36, STAIR1 + 1.6), "FLICKBALL LEAGUE", true)
		-- The last champions, framed, at each side of it.
		for i = 0, 1 do
			local c = champions[#champions - i]
			local s = if i == 0 then 1 else -1
			deco(parent, "Frame", V(26, 24.4, 0.6), V(s * 67, 22, STAIR1 + 0.5), C.woodDark, M.Wood)
			arena.championBanner(parent, CFrame.new(s * 67, 22, STAIR1 + 0.95), c, 1.6)
		end
		-- The league's ball, hanging in the middle of the room under a ring of light.
		local hung = CFrame.new(0, 31, mid + 8)
		deco(parent, "BallCable", V(0.2, H - 31, 0.2), hung * CFrame.new(0, (H - 31) / 2, 0), C.black)
		local big = deco(parent, "BigBall", V(13, 13, 13), hung, C.yellow, M.SmoothPlastic, "Ball")
		big.Reflectance = 0.05
		for k = 0, 23 do
			local a = hung * A(0, k * math.pi / 12, 0)
			glow(parent, V(3.1, 0.5, 0.5), a * CFrame.new(0, 9.5, 11.5))
			deco(parent, "BallBand", V(0.9, 0.5, 0.3), a * CFrame.new(0, 0, 6.5) , C.black)
		end
		light(parent, hung * CFrame.new(0, -9, 0), 50, 1)

		-- The gift shop: a red goal with a net.
		local shop = CFrame.new(-W + 0.4, 0, mid - 4) * A(0, math.pi / 2, 0)
		deco(parent, "ShopBack", V(34, 17, 0.3), shop * CFrame.new(0, 8.5, 0), rgb(40, 40, 44))
		for _, x in { -17, 17 } do
			disc(parent, "GoalPost", 1.6, 17.8, shop * CFrame.new(x, 17.8, 8), C.glassRed, M.SmoothPlastic)
		end
		deco(parent, "GoalBar", V(35.6, 1.6, 1.6), shop * CFrame.new(0, 17.8, 8), C.glassRed, M.SmoothPlastic, "Cylinder")
		for k = 0, 16 do
			deco(parent, "Net", V(0.12, 17, 0.12), shop * CFrame.new(-16 + k * 2, 8.5, 0.6), C.white)
			if k <= 8 then
				deco(parent, "Net", V(33, 0.12, 0.12), shop * CFrame.new(0, 0.6 + k * 2, 0.6), C.white)
			end
		end
		arena.shopSign(parent, shop * CFrame.new(0, 23, 1))
		-- The ticket desk across from it, curved, in brick and wood.
		local desk = CFrame.new(W - 20, 0, mid - 4) * A(0, -math.pi / 2, 0)
		for i = -4, 4 do
			local at = desk * CFrame.new(0, 0, -18) * A(0, i * 0.16, 0) * CFrame.new(0, 0, 18)
			part(parent, "DeskFront", V(3.05, 4, 1), at * CFrame.new(0, 2, 0), BRICKS[(i + 4) % 6 + 1], M.Concrete)
			part(parent, "DeskTop", V(3.5, 0.4, 3.4), at * CFrame.new(0, 4.2, -0.9), C.wood, M.Wood)
			glow(parent, V(3.1, 0.2, 0.2), at * CFrame.new(0, 3.8, 0.7))
		end
		deco(parent, "DeskWall", V(34, 20, 0.4), CFrame.new(W - 0.2, 14, mid - 4) * A(0, -math.pi / 2, 0), C.woodDark, M.Wood)
		arena.nameplate(parent, "DeskSign", V(28, 5, 0.6), CFrame.new(W - 0.8, 17, mid - 4) * A(0, -math.pi / 2, 0), "FBL DRAFT", false)
		for _, x in { -50, 50 } do
			for _, z in { STAIR1 + 30, STAIR1 + 90 } do
				light(parent, V(x * 1.2, 30, z), 50, 0.9)
			end
		end

		-- The glass front: red frames that rise from the doors in the middle out to the corners.
		local n, each = 15, W * 2 / 15 -- odd, so the middle is a door and not a post
		local function tall(x)
			return 20 + 20 * (math.abs(x) / W) ^ 1.5
		end
		for i = 0, n do
			local x = -W + i * each
			local h = tall(x)
			local p = part(parent, "Mullion", V(h, 1.3, 1.3), CFrame.new(x, h / 2, LOBBY1) * UP, C.glassRed)
			p.Shape = Enum.PartType.Cylinder
			if i < n then
				local x1 = x + each
				local h1 = tall(x1)
				local m, hm = x + each / 2, (h + h1) / 2
				local a = math.atan2(h1 - h, each)
				local door = i >= 6 and i <= 8
				deco(parent, "GlassHead", V(math.sqrt(each ^ 2 + (h1 - h) ^ 2) + 0.5, 1.3, 1.3), CFrame.new(m, hm, LOBBY1) * A(0, 0, a), C.glassRed, M.SmoothPlastic, "Cylinder")
				deco(parent, "GlassBar", V(each, 0.9, 0.9), V(m, 12, LOBBY1), C.glassRed, M.SmoothPlastic, "Cylinder")
				local low = if door then 12 else 0
				local g = part(parent, "GlassPane", V(each - 1, math.min(h, h1) - low - 0.4, 0.3), V(m, (math.min(h, h1) + low) / 2, LOBBY1), rgb(200, 214, 224), M.Glass)
				g.Transparency, g.CastShadow = 0.72, false
				-- The wall above the glass.
				part(parent, "FrontWall", V(each + 0.05, 62 - hm, 2), V(m, hm + (62 - hm) / 2 + 0.4, LOBBY1 - 0.2), C.cream, M.Plaster)
				if door then -- standing open
					local leaf = deco(parent, "Door", V(0.4, 11.4, each * 0.46), CFrame.new(if i % 2 == 1 then x + 0.9 else x1 - 0.9, 5.8, LOBBY1 - each * 0.25), rgb(200, 214, 224), M.Glass)
					leaf.Transparency = 0.6
					deco(parent, "DoorRail", V(0.6, 0.5, each * 0.46), CFrame.new(if i % 2 == 1 then x + 0.9 else x1 - 0.9, 5, LOBBY1 - each * 0.25), C.glassRed)
				end
			end
		end
	end

	-- ------------------------------------------------------------ outside
	function F.plaza(parent)
		local z0, z1 = LOBBY1, LOBBY1 + 110
		local mid = (z0 + z1) / 2
		part(parent, "Plaza", V(190, 2, 118), V(0, -1.02, mid + 3), C.creamDark, M.Concrete)
		deco(parent, "Carpet", V(24, 0.12, 74), V(0, 0.04, z0 + 37), C.red, M.Fabric)
		for _, s in { -1, 1 } do
			deco(parent, "CarpetEdge", V(0.5, 0.16, 74), V(s * 12.1, 0.05, z0 + 37), C.brass, M.Metal)
			part(parent, "Grass", V(90, 2, 112), V(s * 140, -0.6, mid), rgb(74, 108, 52), M.Grass)
			for k = 0, 2 do -- lamps along the carpet
				local at = CFrame.new(s * 20, 0, z0 + 16 + k * 24)
				disc(parent, "LampPost", 0.7, 12, at * CFrame.new(0, 12, 0), C.black, M.Metal)
				disc(parent, "LampBase", 2.2, 0.8, at * CFrame.new(0, 0.8, 0), C.black, M.Metal)
				deco(parent, "LampBall", V(2.8, 2.8, 2.8), at * CFrame.new(0, 13, 0), C.warm, M.Neon, "Ball")
				if k ~= 1 then
					light(parent, at * CFrame.new(0, 11, 0), 40, 1)
				end
			end
			for k = 0, 3 do
				local at = CFrame.new(s * (112 + k % 2 * 22), 0, z0 + 12 + k * 27)
				disc(parent, "Trunk", 2, 12, at * CFrame.new(0, 12, 0), C.woodDark, M.Wood)
				for j, b in { { 0, 16, 0, 13 }, { 4, 13, 2, 9 }, { -4, 14, -2, 9 } } do
					deco(parent, "Leaves", V(b[4], b[4], b[4]), at * CFrame.new(b[1], b[2], b[3]), if j == 1 then rgb(62, 98, 48) else rgb(74, 112, 56), M.Grass, "Ball")
				end
			end
			part(parent, "Hedge", V(3, 5, 112), V(s * 96.5, 2.5, mid), rgb(56, 88, 44), M.Grass)
			local stop = part(parent, "Edge", V(2, 60, 112), V(s * 97, 30, mid), C.black)
			stop.Transparency, stop.CanQuery = 1, false
			-- Brick ends to the front of the building.
			bricks(parent, CFrame.new(s * (88 + 11), 31, z0 + 1), 22, 62, nil, 6, 2)
			part(parent, "FrontEnd", V(22, 62, 2), V(s * 99, 31, z0 - 0.4), C.cream, M.Plaster)
			F.bigBall(parent, CFrame.new(s * 42, 0, z0 + 12), 9)
		end
		-- The league's name on a curved wall with water in front, across from the doors.
		for i = -5, 5 do
			local at = CFrame.new(0, 0, z1 - 46) * A(0, i * 0.11, 0) * CFrame.new(0, 0, 48)
			part(parent, "Monument", V(5.5, 10 - math.abs(i) * 0.5, 2), at * CFrame.new(0, (10 - math.abs(i) * 0.5) / 2, 0), C.cream, M.Plaster)
			deco(parent, "Pool", V(5, 0.5, 7), at * CFrame.new(0, 0.3, -5), rgb(120, 176, 200), M.Glass).Transparency = 0.2
			part(parent, "PoolEdge", V(4.8, 1, 0.8), at * CFrame.new(0, 0.5, -8.6), C.creamDark, M.Concrete)
		end
		arena.nameplate(parent, "MonumentSign", V(24, 5.2, 0.6), CFrame.new(0, 6, z1 + 0.4) * A(0, math.pi, 0), "FLICKBALL LEAGUE", false)
		local stop = part(parent, "Edge", V(190, 60, 2), V(0, 30, z1 + 1), C.black)
		stop.Transparency, stop.CanQuery = 1, false
		-- Hills around the back, as the old place had.
		for i, h in { { -104, 42, 60 }, { -62, 52, 74 }, { -8, 58, 84 }, { 50, 54, 78 }, { 100, 44, 64 }, { -150, -12, 70 }, { 150, -12, 70 } } do
			deco(parent, "Hill", V(h[3] * 1.5, h[3] * 1.5, h[3] * 1.5), V(h[1], -h[3] * 0.42, z1 + h[2]), if i % 2 == 0 then rgb(58, 88, 44) else rgb(68, 100, 50), M.Grass, "Ball")
		end
		deco(parent, "Parapet", V(200, 1.6, 3.4), V(0, 62.6, z0 - 0.2), C.brass, M.Metal)
		for i = -7, 7 do
			if math.abs(i) > 3 then
				glow(parent, V(0.4, 9, 0.3), V(i * 11.73, 51, z0 + 0.95))
			end
		end
		arena.nameplate(parent, "FrontSign", V(84, 10, 1), V(0, 50, z0 + 1.4), "FBL DRAFT HALL", true)
		light(parent, V(0, 40, z0 + 18), 50, 1.2)
		return V(0, 0, z0 + 62)
	end
	return F
end
