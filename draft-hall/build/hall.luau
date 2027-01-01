-- Builds the hall itself. The stage is at -Z and the seats look toward it. All sizes are in studs.
local roblox = require("@lune/roblox")
local Instance, Vector3, CFrame, Color3, Enum = roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum
local NumberSequence, NumberSequenceKeypoint, NumberRange, ColorSequence = roblox.NumberSequence, roblox.NumberSequenceKeypoint, roblox.NumberRange, roblox.ColorSequence
local Vector2 = roblox.Vector2
local buildFurniture = require("./furniture")
local buildArena = require("./arena")

local M = Enum.Material
local rgb = Color3.fromRGB
-- Neutral arena colors: the field, the seats and the teams bring the color.
-- Kept light: most of the hall is only reached by the ambient light, and dark paint turns black there.
local DARK, PANEL, STEEL = rgb(76, 76, 78), rgb(92, 92, 94), rgb(156, 157, 160)
local WALL = rgb(172, 170, 164)
local CONCRETE, CONCRETE_DARK, STEP = rgb(134, 132, 128), rgb(112, 110, 107), rgb(160, 158, 153)
local SEAT, SEAT_DARK = rgb(236, 205, 20), rgb(52, 52, 55)
local YELLOW = rgb(251, 227, 12)
local X, Z0, Z1, TOP = 172, -110, 226, 120 -- half width, stage wall, far wall, ceiling

-- sections: how many team sections (two rows). Returns the hall and how many seats it has.
return function(sections: number)
	local hall = Instance.new("Model")
	hall.Name = "DraftHall"
	local function folder(name)
		local f = Instance.new("Folder")
		f.Name = name
		f.Parent = hall
		return f
	end
	local room, stage, seats, lights = folder("Room"), folder("Stage"), folder("Seats"), folder("Lights")
	local sectionFolder, banners, screens = folder("Sections"), folder("Banners"), folder("Screens")

	local function part(parent, name, size, cf, color, material, class)
		local p = Instance.new(class or "Part")
		p.Name = name
		p.Anchored = true
		p.Size = size
		p.CFrame = if typeof(cf) == "Vector3" then CFrame.new(cf) else cf
		p.Color = color
		p.Material = material or M.SmoothPlastic
		p.TopSurface = Enum.SurfaceType.Smooth
		p.BottomSurface = Enum.SurfaceType.Smooth
		p.Parent = parent
		return p
	end
	local V = Vector3.new
	-- Painted trim that changes color with the team on the clock.
	local function trim(parent, size, cf)
		local p = part(parent, "Trim", size, cf, YELLOW, M.SmoothPlastic)
		p.CanCollide = false
		p.CastShadow = false
		p:AddTag("DraftGlow")
		return p
	end

	local seatCount = 0
	local function seat(parent, name, cf, color)
		seatCount += 1
		return part(parent, name, V(3, 0.5, 2.4), cf, color or SEAT_DARK, M.SmoothPlastic, "Seat")
	end
	-- Trim that always wears the colors of the section's own team.
	local function teamTrim(parent, slot, size, cf)
		local p = part(parent, "TeamTrim", size, cf, STEEL, M.SmoothPlastic)
		p.CanCollide = false
		p.CastShadow = false
		p:SetAttribute("Slot", slot)
		return p
	end
	local furniture = buildFurniture(part, teamTrim, function()
		seatCount += 1
	end)
	local arena = buildArena(part)

	-- ------------------------------------------------------------ room
	local depth, midZ = Z1 - Z0, (Z0 + Z1) / 2
	part(room, "Floor", V(X * 2, 2, depth), V(0, -1, midZ), rgb(92, 92, 95), M.Fabric)
	arena.floor(room, X, -40, 52.2)
	part(room, "Ceiling", V(X * 2 + 4, 2, depth + 4), V(0, TOP + 1, midZ), rgb(66, 66, 68))
	part(room, "StageWall", V(X * 2 + 4, TOP, 2), V(0, TOP / 2, Z0 - 1), DARK)
	part(room, "FarWall", V(X * 2 + 4, TOP, 2), V(0, TOP / 2, Z1 + 1), WALL)
	for _, side in { -1, 1 } do
		part(room, "SideWall", V(2, TOP, depth), V(side * (X + 1), TOP / 2, midZ), WALL, M.Concrete)
		local way = CFrame.Angles(0, side * math.pi / 2, 0) -- facing in
		arena.boards(room, CFrame.new(side * (X - 3.1), 0, 5) * way, 112, { "FLICKBALL LEAGUE", "FBL DRAFT" })
		part(room, "WallBand", V(0.6, 5, depth), V(side * (X - 0.2), 45, midZ), arena.colors.black)
		part(room, "WallBand", V(0.7, 1, depth), V(side * (X - 0.2), 48, midZ), arena.colors.yellow)
		for z = -37, Z1 - 6, 34 do
			part(room, "Rib", V(2.5, TOP, 3), V(side * (X - 1.2), TOP / 2, z), STEEL, M.Metal)
		end
	end

	-- ------------------------------------------------------------ stage
	part(stage, "Deck", V(250, 5, 58), V(0, 2.5, -81), rgb(22, 22, 23), M.SmoothPlastic)
	part(stage, "DeckTop", V(248, 0.3, 56), V(0, 5.1, -81), rgb(150, 108, 66), M.WoodPlanks) -- matte: a shiny deck mirrors every stage light at once
	trim(stage, V(250, 0.7, 0.5), V(0, 4.75, -51.8))
	for _, side in { -1, 1 } do
		arena.nameplate(stage, "StageSign", V(80, 3.6, 0.3), V(side * 52, 2.2, -51.9), "FLICKBALL LEAGUE DRAFT")
	end
	for _, x in { -104, 0, 104 } do
		for i = 1, 5 do
			part(stage, "Step", V(18, i, 2.4), V(x, i / 2, -52 + (6 - i) * 2.4 - 1.2), PANEL)
		end
	end
	-- Where the drafted player appears: raised at the back, so they stand clear of the podium.
	local PAD = CFrame.new(0, 2, -92)
	for i, d in { 21, 18.5 } do
		local tier = part(stage, "PadRiser", V(1, d, d), PAD * CFrame.new(0, 2.75 + i, 0) * CFrame.Angles(0, 0, math.pi / 2), rgb(44, 44, 46))
		tier.Shape = Enum.PartType.Cylinder
	end
	local pad = part(stage, "AvatarPad", V(1, 14, 14), PAD * CFrame.new(0, 5.7, 0) * CFrame.Angles(0, 0, math.pi / 2), arena.colors.yellow, M.SmoothPlastic)
	pad.Shape = Enum.PartType.Cylinder
	local ring = trim(stage, V(0.6, 16, 16), PAD * CFrame.new(0, 5.5, 0) * CFrame.Angles(0, 0, math.pi / 2))
	ring.Shape = Enum.PartType.Cylinder
	local print = part(stage, "PadPrint", V(14, 0.05, 14), PAD * CFrame.new(0, 6.24, 0) * CFrame.Angles(0, math.pi / 2, 0), arena.colors.yellow)
	print.Transparency, print.CanCollide, print.CanQuery = 1, false, false
	arena.printBall(print)
	-- Front and center. Its own model, because it makes way for the lottery bowl.
	local podium = Instance.new("Model")
	podium.Name = "Podium"
	podium.Parent = stage
	furniture.podium(podium, CFrame.new(0, 5.25, -68), trim)
	furniture.hostDesk(stage, CFrame.new(50, 5.25, -58), trim)
	-- Smoke jets along the front edge.
	for i = -4, 4 do
		if i ~= 0 then
			local jet = part(stage, "Jet", V(1.6, 0.6, 1.6), V(i * 28, 5.5, -54), rgb(8, 8, 10), M.Metal)
			local e = Instance.new("ParticleEmitter")
			e.Name = "Jet"
			e.Enabled = false
			e.Rate = 0
			e.Texture = "rbxasset://textures/particles/smoke_main.dds"
			e.EmissionDirection = Enum.NormalId.Top
			e.Speed = NumberRange.new(48, 64)
			e.Lifetime = NumberRange.new(0.5, 0.9)
			e.SpreadAngle = Vector2.new(5, 5)
			e.Drag = 3
			e.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1), NumberSequenceKeypoint.new(1, 6) })
			e.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.35), NumberSequenceKeypoint.new(1, 1) })
			e.Color = ColorSequence.new(rgb(255, 255, 255))
			e.LightInfluence = 0.4
			e.Parent = jet
		end
	end

	-- ------------------------------------------------------------ screens
	local function screen(name, w, h, cf)
		local p = part(screens, name, V(w, h, 1), cf, rgb(12, 12, 12), M.SmoothPlastic)
		p.CastShadow = false
		-- Frame just behind the panel's face.
		-- Like the casing of a scoreboard: thick and black, with a painted band along the bottom.
		part(screens, name .. "Frame", V(w + 5, h + 5, 1.6), cf * CFrame.new(0, 0, -0.5), arena.colors.black, M.Metal)
		trim(screens, V(w + 5, 1, 0.5), cf * CFrame.new(0, -(h / 2 + 2), 0.4))
		-- The glow comes off the lower part and points down at the stage. Straight ahead, it lit up the ceiling too.
		local glow = part(screens, name .. "Glow", V(w - 4, h * 0.4, 0.2), cf * CFrame.new(0, -h * 0.28, 0.2) * CFrame.Angles(math.rad(35), 0, 0), arena.colors.black)
		glow.Transparency, glow.CanCollide, glow.CanQuery, glow.CanTouch, glow.CastShadow = 1, false, false, false, false
		local l = Instance.new("SurfaceLight")
		l.Face = Enum.NormalId.Back
		l.Range = 50
		l.Angle = 90
		l.Brightness = 0.6
		l.Color = rgb(255, 246, 224)
		l:AddTag("DraftLight")
		l.Parent = glow
		return p
	end
	screen("Main", 182, 78, CFrame.new(0, 66, -106))
	arena.nameplate(screens, "ScoreboardSign", V(96, 8.4, 2), V(0, 111.8, -106), "FLICKBALL LEAGUE", true)
	for _, x in { -70, 70 } do
		part(screens, "Hanger", V(1.2, 13, 1.2), V(x, 114, -106.5), STEEL, M.Metal)
	end
	screen("Left", 45.5, 78, CFrame.new(-116, 66, -95.5) * CFrame.Angles(0, math.rad(24), 0))
	screen("Right", 45.5, 78, CFrame.new(116, 66, -95.5) * CFrame.Angles(0, math.rad(-24), 0))

	-- ------------------------------------------------------------ team sections
	for i = 1, sections do
		local row, col = (i - 1) // 6, (i - 1) % 6
		local x, z = (col - 2.5) * 49 + (if col >= 3 then 9 else -9), -18 + row * 48
		local h = if row == 0 then 1 else 3.5
		local s = Instance.new("Model")
		s.Name = `Section{i}`
		s:SetAttribute("Slot", i)
		s.Parent = sectionFolder
		part(s, "Platform", V(46, h, 40), V(x, h / 2, z), rgb(60, 60, 62), M.SmoothPlastic)
		part(s, "SectionCarpet", V(44, 0.1, 38), V(x, h + 0.05, z), PANEL, M.Fabric):SetAttribute("Slot", i) -- in the team's color
		for _, e in { -1, 1 } do
			teamTrim(s, i, V(46, 0.4, 0.3), V(x, h - 0.3, z + e * 20.1))
			teamTrim(s, i, V(0.3, 0.4, 40), V(x + e * 23.1, h - 0.3, z))
		end
		if h > 1.5 then
			for k = 1, 2 do
				for _, e in { -1, 1 } do
					part(s, "Step", V(14, h * k / 3, 1.6), V(x, h * k / 6, z + e * (20 + (3 - k) * 1.6 - 0.8)), PANEL)
				end
			end
		end
		-- The owner's table, and leather chairs for the owner and two others.
		local desk = CFrame.new(x - 11, h + 0.1, z - 13.6)
		furniture.ownerTable(s, i, desk)
		for k = -1, 1 do
			furniture.chair(s, "TeamSeat", desk * CFrame.new(k * 5.6, 0, 4.3)):SetAttribute("Desk", true)
		end
		-- The team's sign, with a jersey hanging on a rail at each side of it. Players walk into a jersey to put it on.
		local cx, cz = x + 11.8, z - 17.4
		local card = part(s, "Card", V(10.5, 6, 0.4), V(cx, h + 7.4, cz), rgb(12, 12, 12))
		card:SetAttribute("Slot", i)
		part(s, "CardFrame", V(11.1, 6.6, 0.3), V(cx, h + 7.4, cz), STEEL, M.Metal)
		for _, e in { -1, 1 } do
			part(s, "CardPost", V(0.4, 4.2, 0.4), V(cx + e * 5, h + 2.1, cz), STEEL, M.Metal)
			part(s, "RailPost", V(0.3, 8.4, 0.3), V(cx + e * 11.3, h + 4.2, cz), STEEL, M.Metal)
			part(s, "JerseyRail", V(5.9, 0.25, 0.25), V(cx + e * 8.5, h + 8.3, cz), STEEL, M.Metal)
			part(s, "RailFoot", V(0.9, 0.3, 2.4), V(cx + e * 11.3, h + 0.15, cz), STEEL, M.Metal)
			local bar = part(s, "Hanger", V(2.6, 0.12, 0.12), V(cx + e * 8.5, h + 7.5, cz), rgb(150, 110, 70), M.Wood)
			bar.CanCollide = false
			part(s, "HangerHook", V(0.1, 0.8, 0.1), V(cx + e * 8.5, h + 7.9, cz), STEEL, M.Metal).CanCollide = false
			local zone = part(s, if e == -1 then "JerseyHome" else "JerseyAway", V(5, 7.4, 1.6), CFrame.new(cx + e * 8.5, h + 3.8, cz) * CFrame.Angles(0, math.pi, 0), DARK)
			zone.Transparency, zone.CanCollide, zone.CanQuery, zone.CanTouch, zone.CastShadow = 1, false, false, true, false
			zone:SetAttribute("Top", 3.65) -- where the collar hangs, above the middle of the zone
		end
		local spot = part(s, "JerseySpot", V(1, 1, 1), V(cx, h + 3, cz), DARK)
		spot.Transparency, spot.CanCollide, spot.CastShadow = 1, false, false
		-- One big table for the players they draft, behind the owner's table.
		furniture.playersTable(s, i, CFrame.new(x, h + 0.1, z + 4.5))
	end

	-- ------------------------------------------------------------ audience
	-- A terrace looks out over the sections; the lower bowl climbs behind it, with a balcony above.
	part(seats, "Terrace", V(X * 2, 8, 18), V(0, 4, 71), CONCRETE, M.Concrete)
	for _, side in { -1, 1 } do
		arena.boards(seats, CFrame.new(side * 75, 0.4, 61.6), 118, { "FBL DRAFT", "FLICKBALL LEAGUE" }) -- seen from the stage
	end
	for _, x in { -150, 0, 150 } do
		for k = 1, 7 do
			part(seats, "Step", V(20, k, 1.4), V(x, k / 2, 62 - (8 - k) * 1.4 + 0.7), STEP, M.Concrete)
		end
	end
	for _, s in { { -76, 124 }, { 76, 124 } } do
		part(seats, "Rail", V(s[2], 0.3, 0.3), V(s[1], 11, 62.6), STEEL, M.Metal)
		part(seats, "RailGlass", V(s[2], 2.6, 0.2), V(s[1], 9.5, 62.6), rgb(170, 190, 220), M.Glass).Transparency = 0.7
	end
	local BLOCKS = { { 0, 100 }, { -82, 48 }, { 82, 48 }, { -138, 48 }, { 138, 48 } } -- center, width
	local AISLES = { -110, -54, 54, 110 }
	-- Yellow seats with black ones at the ends of the hall: the colors of the FBL ball.
	local function bowl(rows, z0, y0, rise, solid)
		for r = 1, rows do
			local z, y = z0 + (r - 0.5) * 5, y0 + r * rise
			local tall = if solid then y else rise + 1.5
			part(seats, "Row", V(X * 2, tall, 5), V(0, y - tall / 2, z), CONCRETE, M.Concrete)
			for _, b in BLOCKS do
				local n = b[2] // 4
				local color = if math.abs(b[1]) > 100 then SEAT_DARK else SEAT
				for k = 1, n do
					seat(seats, "Seat", V(b[1] + (k - (n + 1) / 2) * 4, y + 1.4, z + 0.4), color)
				end
				-- One long back per block keeps the part count down.
				part(seats, "SeatBack", V(b[2] - 1, 2.6, 0.5), V(b[1], y + 2.8, z + 1.8), color, M.SmoothPlastic)
				part(seats, "SeatRail", V(b[2] - 1, 1.1, 1), V(b[1], y + 0.55, z + 0.6), STEEL, M.Metal)
			end
			for _, x in AISLES do
				part(seats, "AisleStep", V(5.4, rise / 2, 2.5), V(x, y - rise * 0.75, z - 3.75), STEP, M.Concrete)
				part(seats, "Nosing", V(5.4, 0.12, 0.3), V(x, y + 0.02, z - 2.3), arena.colors.white).CanCollide = false
			end
		end
	end
	bowl(16, 80, 8, 2, true) -- up to y 40 at z 160
	part(seats, "Concourse", V(X * 2, 40, 4), V(0, 20, 162), CONCRETE, M.Concrete)
	for _, x in AISLES do
		for k = 1, 12 do
			part(seats, "Stair", V(5.4, 1, 1), V(x, 40 + k - 0.5, 164 + k - 0.5), STEP, M.Concrete)
		end
	end
	part(seats, "ConcourseFloor", V(X * 2, 1, 62), V(0, 39.5, 195), CONCRETE_DARK, M.Concrete)
	bowl(9, 176, 50, 2.4, false)
	for _, s in { { 0, 102 }, { -82, 50 }, { 82, 50 }, { -141.5, 57 }, { 141.5, 57 } } do
		part(seats, "BalconyFront", V(s[2], 5, 1), V(s[1], 52, 175.5), arena.colors.black, M.SmoothPlastic)
		trim(seats, V(s[2], 0.8, 0.3), V(s[1], 54.2, 174.9))
	end

	arena.nameplate(banners, "FarSign", V(150, 14, 1), CFrame.new(0, 94, Z1 - 0.6) * CFrame.Angles(0, math.pi, 0), "FLICKBALL LEAGUE", true)

	-- ------------------------------------------------------------ team banners along the side walls
	for i = 1, sections do
		local side = if i % 2 == 1 then -1 else 1
		local z = -20 + ((i - 1) // 2) * 34
		local b = part(banners, "Banner", V(24, 40, 0.5), CFrame.new(side * (X - 1.6), 72, z) * CFrame.Angles(0, if side == -1 then -math.pi / 2 else math.pi / 2, 0), rgb(20, 20, 20), M.Fabric)
		b.CanCollide = false
		b:SetAttribute("Slot", i)
	end

	-- Past champions, hanging from the roof where they clear the view of the screen. The front row leaves room for the sign above it.
	arena.champions(banners, { { z = -36, y = 106, gap = 40 }, { z = 72, y = 106 } }, TOP)

	-- ------------------------------------------------------------ rig and lights
	for _, z in { -40, 40, 130 } do
		part(lights, "Truss", V(330, 1.6, 1.6), V(0, 115, z), STEEL, M.DiamondPlate)
		for _, x in { -150, 150 } do
			part(lights, "TrussDrop", V(0.6, TOP - 115, 0.6), V(x, 115 + (TOP - 115) / 2, z), STEEL, M.Metal)
		end
		for i = -4, 4 do
			local x = i * 34
			-- Stage lights aim along the front, with two on the drafted player; the rest wash the floor.
			local target = if z == -40 then (if math.abs(i) == 1 then V(i * 5, 10, -90) else V(i * 22, 5, -70)) elseif z == 40 then V(x, 3, 6) else V(x, 20, 110)
			local cf = CFrame.lookAt(V(x, 113, z), target)
			local can = part(lights, "Fixture", V(2, 2, 3), cf, rgb(12, 13, 17), M.Metal)
			can.CanCollide = false
			-- A bank of arena floodlights.
			local bank = part(lights, "Floodlight", V(6, 3.4, 0.6), cf * CFrame.new(0, 0, -1.4), rgb(40, 40, 41), M.Metal)
			bank.CanCollide = false
			for _, lx in { -2, 0, 2 } do
				for _, ly in { -0.8, 0.8 } do
					local lens = part(lights, "Lens", V(1.5, 1.2, 0.2), cf * CFrame.new(lx, ly, -1.75), rgb(255, 250, 236), M.Neon)
					lens.CanCollide, lens.CastShadow = false, false
				end
			end
			local spot = Instance.new("SpotLight")
			spot.Face = Enum.NormalId.Front
			spot.Range = 60
			spot.Angle = 70
			spot.Brightness = if z == -40 then 2.6 else 3
			spot.Color = rgb(255, 246, 228)
			spot.Shadows = z == -40 and i % 2 == 0
			spot:AddTag("DraftLight")
			if z == -40 then
				spot:AddTag("StageLight") -- stays nearly white, so faces, banners and wood keep their own colors
			end
			-- Roblox lights reach 60 studs at most and the rig is higher than that, so the light itself comes from an
			-- invisible part further down the same line.
			local source = part(lights, "Source", V(1, 1, 1), CFrame.lookAt(target + (V(x, 113, z) - target).Unit * 46, target), rgb(255, 255, 255))
			source.Transparency = 1
			source.CanCollide, source.CanQuery, source.CanTouch, source.CastShadow = false, false, false, false
			spot.Parent = source
			if z == -40 then
				local a0, a1 = Instance.new("Attachment"), Instance.new("Attachment")
				a0.Position = V(0, 0, -1.6)
				a1.Position = V(0, 0, -90)
				a0.Parent, a1.Parent = can, can
				local beam = Instance.new("Beam")
				beam.Attachment0, beam.Attachment1 = a0, a1
				beam.Width0, beam.Width1 = 1.4, 18
				beam.FaceCamera = true
				beam.LightEmission = 1
				beam.LightInfluence = 0
				beam.Segments = 1
				beam.Color = ColorSequence.new(rgb(255, 246, 228))
				beam.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.93), NumberSequenceKeypoint.new(1, 1) })
				beam.Parent = can
			end
		end
	end
	-- High enough to clear the view of the banners and the sign over the screen from the last row.
	for _, x in { -88, 0, 88 } do
		furniture.grandChandelier(lights, CFrame.new(x, 107, 8), TOP)
	end
	for _, x in { -110, -66, -22, 22, 66, 110 } do
		for _, z in { -30, 30, 110 } do
			local c = part(lights, "ConfettiCannon", V(3, 1, 3), V(x, 110, z), rgb(12, 13, 17), M.Metal)
			c.CanCollide = false
			local e = Instance.new("ParticleEmitter")
			e.Name = "Confetti"
			e.Enabled = false
			e.Rate = 0
			e.EmissionDirection = Enum.NormalId.Bottom
			e.Speed = NumberRange.new(8, 22)
			e.Acceleration = V(0, -20, 0)
			e.Drag = 1.2
			e.Lifetime = NumberRange.new(6, 9)
			e.SpreadAngle = Vector2.new(70, 70)
			e.Rotation = NumberRange.new(0, 360)
			e.RotSpeed = NumberRange.new(-220, 220)
			e.Size = NumberSequence.new(1.2)
			e.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0), NumberSequenceKeypoint.new(0.8, 0), NumberSequenceKeypoint.new(1, 1) })
			e.LightInfluence = 0
			e.LightEmission = 0.3
			e.Parent = c
		end
	end
	-- Soft fill so nobody is in the dark.
	for _, p in {
		V(-115, 32, -10), V(-40, 32, -10), V(40, 32, -10), V(115, 32, -10), V(-115, 34, 36), V(-40, 34, 36), V(40, 34, 36), V(115, 34, 36),
		V(-115, 44, 100), V(0, 44, 100), V(115, 44, 100), V(-115, 62, 145), V(0, 62, 145), V(115, 62, 145),
	} do
		local bulb = part(lights, "Fill", V(1, 1, 1), p, rgb(255, 255, 255))
		bulb.Transparency = 1
		bulb.CanCollide = false
		bulb.CanQuery = false
		local l = Instance.new("PointLight")
		l.Range = 60
		l.Brightness = 1.3
		l.Color = rgb(255, 244, 226)
		l.Parent = bulb
	end

	-- The ends of the stage and the balcony are close to a wall or the roof, where a bare bulb leaves a bright circle.
	-- These only shine down.
	for _, p in { V(-88, 50, -78), V(88, 50, -78), V(-128, 90, 192), V(-64, 90, 192), V(0, 90, 192), V(64, 90, 192), V(128, 90, 192) } do
		local lamp = part(lights, "Fill", V(1, 1, 1), p, rgb(255, 255, 255))
		lamp.Transparency, lamp.CanCollide, lamp.CanQuery, lamp.CastShadow = 1, false, false, false
		local l = Instance.new("SpotLight")
		l.Face = Enum.NormalId.Bottom
		l.Range = 60
		l.Angle = if p.Z < 0 then 80 else 105
		l.Brightness = 1.5
		l.Color = rgb(255, 244, 226)
		l.Parent = lamp
	end

	-- Where players arrive: the terrace, looking over the team sections to the stage.
	for _, x in { -24, 0, 24 } do
		local s = part(room, "Spawn", V(8, 0.3, 8), V(x, 8.15, 72), CONCRETE_DARK, M.SmoothPlastic, "SpawnLocation")
		s.Neutral = true
		s.Duration = 0
	end
	-- Comes out when an admin starts the lottery. Kept in ReplicatedStorage, so it can be changed in Studio like the rest.
	local lotterySet = Instance.new("Model")
	lotterySet.Name = "LotterySet"
	furniture.lotterySet(lotterySet, CFrame.new(0, 5.25, -57.5), trim)
	return hall, seatCount, lotterySet
end
