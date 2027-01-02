-- Builds the hall: the stage, the screens, the team sections and the lights. The stage is at -Z and the seats look toward
-- it. The building around them is in building.luau. All sizes are in studs.
local roblox = require("@lune/roblox")
local Instance, Vector3, CFrame, Color3, Enum = roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum
local NumberSequence, NumberSequenceKeypoint, NumberRange, ColorSequence = roblox.NumberSequence, roblox.NumberSequenceKeypoint, roblox.NumberRange, roblox.ColorSequence
local Vector2 = roblox.Vector2
local buildFurniture = require("./furniture")
local buildArena = require("./arena")
local buildBuilding = require("./building")

local M = Enum.Material
local rgb = Color3.fromRGB
local PANEL, STEEL = rgb(92, 92, 94), rgb(156, 157, 160)
local DARK = rgb(40, 40, 42)
local YELLOW = rgb(251, 227, 12)
local TOP = 126 -- the theater's ceiling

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
	local sectionFolder, screens = folder("Sections"), folder("Screens")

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
	local function seat(parent, name, cf, size, color)
		seatCount += 1
		local s = part(parent, name, size, cf, color, M.Fabric, "Seat")
		s.CastShadow = false
		return s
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

	local building = buildBuilding(part, arena, seat)
	local B = building.colors

	building.theater(room, seats)
	building.fame(folder("HallOfFame"))
	building.stairs(folder("Stairs"))
	building.lobby(folder("Lobby"))
	local arrive = building.plaza(folder("Plaza"))

	-- ------------------------------------------------------------ stage
	building.proscenium(stage)
	-- A gray stage with a black and red front, rounded at the corners.
	part(stage, "Deck", V(208, 5, 58), V(0, 2.5, -83), B.black)
	part(stage, "DeckTop", V(206, 0.3, 57), V(0, 5.1, -83), rgb(132, 130, 128), M.WoodPlanks)
	part(stage, "Deck", V(232, 5, 46), V(0, 2.5, -89), B.black)
	part(stage, "DeckTop", V(231, 0.3, 46), V(0, 5.095, -89), rgb(132, 130, 128), M.WoodPlanks)
	trim(stage, V(208, 0.7, 0.5), V(0, 4.75, -53.8))
	for _, side in { -1, 1 } do
		local corner = CFrame.new(side * 104, 0, -66)
		building.disc(stage, "Deck", 24, 5, corner * CFrame.new(0, 5, 0), B.black)
		building.disc(stage, "DeckTop", 23.6, 0.3, corner * CFrame.new(0, 5.245, 0), rgb(132, 130, 128), M.WoodPlanks)
		building.disc(stage, "DeckEdge", 24.6, 0.7, corner * CFrame.new(0, 5.05, 0), B.yellow, M.SmoothPlastic)
		arena.nameplate(stage, "StageSign", V(60, 3.2, 0.3), V(side * 56, 2.3, -53.9), "FLICKBALL LEAGUE DRAFT")
		building.deco(stage, "StageCarpet", V(82, 0.1, 5), V(side * 60, 0.06, -51), B.red, M.Fabric)
		building.bigBall(stage, corner * CFrame.new(side * 3, 5.1, 3), 8)
		building.bigBall(stage, CFrame.new(side * 24, 0, -48.5), 5)
	end
	-- Round steps, the red carpet running up them.
	for i = 1, 5 do
		local at = CFrame.new(0, i, -54)
		building.disc(stage, "Step", (8 + (5 - i) * 2.2) * 2, i, at, if i % 2 == 0 then B.redDark else B.red, M.Fabric)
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
	screen("Main", 210, 90, CFrame.new(0, 71, -106))
	arena.nameplate(screens, "ScoreboardSign", V(96, 7, 2), V(0, 121.6, -106), "FLICKBALL LEAGUE", true)
	-- Four more, each with its own view: two beside the big one and two further round, all in brick.
	for _, s in { { "Left", -147, -84, 28 }, { "Right", 147, -84, -28 }, { "FarLeft", -207, -24, 62 }, { "FarRight", 207, -24, -62 } } do
		local cf = CFrame.new(s[2], 62, s[3]) * CFrame.Angles(0, math.rad(s[4]), 0)
		building.brickFrame(screens, cf, 52.5, 90)
		screen(s[1], 52.5, 90, cf * CFrame.new(0, 0, 0.6))
	end
	for _, side in { -1, 1 } do
		building.lattice(screens, CFrame.new(side * 183.5, 62, -61) * CFrame.Angles(0, math.rad(-side * 45), 0), 11, 112)
		building.lattice(screens, CFrame.new(side * 226, 62, 14) * CFrame.Angles(0, math.rad(-side * 75), 0), 12, 112)
	end

	-- ------------------------------------------------------------ team sections
	for i = 1, sections do
		local row, col = (i - 1) // 6, (i - 1) % 6
		-- Built facing the stage, then turned into its place on a curve around it.
		local x, z = 0, 0
		local place = building.around((col - 2.5) * 7.4 + (if col >= 3 then 1.2 else -1.2), 386 + row * 48, 0)
		local h = if row == 0 then 1 else 3.5
		local s = Instance.new("Model")
		s.Name = `Section{i}`
		s:SetAttribute("Slot", i)
		s.Parent = sectionFolder
		-- A platform with round corners, its carpet in the team's color.
		for k, size in { { 46, 32 }, { 38, 40 } } do
			part(s, "Platform", V(size[1], h, size[2]), V(x, h / 2 - k * 0.004, z), rgb(60, 60, 62))
			part(s, "SectionCarpet", V(size[1] - 1.6, 0.1, size[2] - 1.6), V(x, h + 0.05 - k * 0.004, z), PANEL, M.Fabric):SetAttribute("Slot", i)
		end
		for _, ex in { -1, 1 } do
			for _, ez in { -1, 1 } do
				local corner = CFrame.new(x + ex * 19, h, z + ez * 16)
				building.disc(s, "Platform", 8, h, corner * CFrame.new(0, -0.006, 0), rgb(60, 60, 62))
				building.disc(s, "SectionCarpet", 6.4, 0.1, corner * CFrame.new(0, 0.085, 0), PANEL, M.Fabric, false):SetAttribute("Slot", i)
			end
			teamTrim(s, i, V(38, 0.4, 0.3), V(x, h - 0.3, z + ex * 20.1))
			teamTrim(s, i, V(0.3, 0.4, 32), V(x + ex * 23.1, h - 0.3, z))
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
		for _, p in s:GetDescendants() do
			if p:IsA("BasePart") then
				p.CFrame = place * p.CFrame
			end
		end
	end

	-- ------------------------------------------------------------ rig and lights
	for _, z in { -40, 40, 130 } do
		part(lights, "Truss", V(330, 1.6, 1.6), V(0, 115, z), B.white, M.Metal)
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
	-- Soft fill so nobody is in the dark. These only shine down, so they leave no bright circles on the walls.
	for _, x in { -130, -44, 44, 130 } do
		for _, z in { -12, 40 } do
			building.light(lights, V(x, 50, z), 60, 1.2, 110)
		end
	end
	for _, x in { -120, -40, 40, 120 } do
		building.light(lights, V(x, 66, 105 - math.abs(x) / 8), 60, 0.9, 110)
		building.light(lights, V(x, 92, 165 - math.abs(x) / 5), 60, 0.9, 110)
	end
	for _, x in { -92, 92 } do
		building.light(lights, V(x, 50, -78), 60, 1.4, 80)
	end

	-- Where players arrive: outside, on the red carpet, facing the doors.
	for _, x in { -8, 0, 8 } do
		local s = part(room, "Spawn", V(7, 0.3, 7), arrive + V(x, 0.1, 0), B.red, M.Fabric, "SpawnLocation")
		s.Neutral = true
		s.Duration = 0
		s.Transparency = 1
		s.CanCollide = false
	end
	-- Comes out when an admin starts the lottery. Kept in ReplicatedStorage, so it can be changed in Studio like the rest.
	local lotterySet = Instance.new("Model")
	lotterySet.Name = "LotterySet"
	furniture.lotterySet(lotterySet, CFrame.new(0, 5.25, -57.5), trim)
	return hall, seatCount, lotterySet
end
