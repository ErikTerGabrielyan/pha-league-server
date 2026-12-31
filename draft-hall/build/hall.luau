-- Builds the hall itself. The stage is at -Z and the seats look toward it. All sizes are in studs.
local roblox = require("@lune/roblox")
local Instance, Vector3, CFrame, Color3, Enum = roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum
local NumberSequence, NumberSequenceKeypoint, NumberRange, ColorSequence = roblox.NumberSequence, roblox.NumberSequenceKeypoint, roblox.NumberRange, roblox.ColorSequence
local Vector2 = roblox.Vector2

local M = Enum.Material
local rgb = Color3.fromRGB
local DARK, FLOOR, PANEL, SEAT, STEEL = rgb(30, 35, 46), rgb(44, 49, 62), rgb(48, 55, 72), rgb(58, 67, 90), rgb(84, 92, 108)
local YELLOW = rgb(251, 227, 12)
local X, Z0, Z1, TOP = 112, -100, 118, 84 -- half width, stage wall, far wall, ceiling

return function(tables: number, jerseySpots: number)
	local hall = Instance.new("Model")
	hall.Name = "DraftHall"
	local function folder(name)
		local f = Instance.new("Folder")
		f.Name = name
		f.Parent = hall
		return f
	end
	local room, stage, seats, lights = folder("Room"), folder("Stage"), folder("Seats"), folder("Lights")
	local tableFolder, jerseys, screens = folder("Tables"), folder("Jerseys"), folder("Screens")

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
	-- Glowing strips change color with the team on the clock.
	local function glow(parent, size, cf)
		local p = part(parent, "Glow", size, cf, YELLOW, M.Neon)
		p.CanCollide = false
		p.CastShadow = false
		p:AddTag("DraftGlow")
		return p
	end

	-- ------------------------------------------------------------ room
	local depth, midZ = Z1 - Z0, (Z0 + Z1) / 2
	part(room, "Floor", V(X * 2, 2, depth), V(0, -1, midZ), FLOOR, M.Slate)
	part(room, "Carpet", V(30, 0.2, 74), V(0, 0.05, -10), rgb(62, 70, 92), M.Fabric)
	part(room, "Ceiling", V(X * 2 + 4, 2, depth + 4), V(0, TOP + 1, midZ), rgb(10, 12, 16))
	part(room, "StageWall", V(X * 2 + 4, TOP, 2), V(0, TOP / 2, Z0 - 1), DARK)
	part(room, "FarWall", V(X * 2 + 4, TOP, 2), V(0, TOP / 2, Z1 + 1), DARK)
	for _, side in { -1, 1 } do
		part(room, "SideWall", V(2, TOP, depth), V(side * (X + 1), TOP / 2, midZ), DARK)
		for z = Z0 + 14, Z1 - 6, 22 do
			part(room, "Rib", V(2.5, TOP, 3), V(side * (X - 1.2), TOP / 2, z), PANEL)
			glow(room, V(0.4, TOP - 34, 0.6), V(side * (X - 2.7), 34 + (TOP - 34) / 2, z))
		end
		glow(room, V(0.4, 0.5, depth), V(side * (X - 0.4), 0.6, midZ))
	end

	-- ------------------------------------------------------------ stage
	part(stage, "Deck", V(176, 5, 46), V(0, 2.5, -77), rgb(16, 18, 24), M.SmoothPlastic)
	part(stage, "DeckTop", V(174, 0.3, 44), V(0, 5.1, -77), rgb(12, 13, 18), M.Glass).Reflectance = 0.08
	glow(stage, V(176, 0.6, 0.5), V(0, 4.6, -53.8))
	glow(stage, V(176, 0.3, 0.5), V(0, 0.8, -53.8))
	for _, side in { -1, 1 } do
		for i = 1, 5 do
			part(stage, "Step", V(16, i, 2.4), V(side * 62, i / 2, -54 + (6 - i) * 2.4 - 1.2), PANEL)
		end
	end
	-- Where the drafted player appears.
	local pad = part(stage, "AvatarPad", V(1, 14, 14), CFrame.new(0, 5.7, -64) * CFrame.Angles(0, 0, math.pi / 2), rgb(20, 23, 30), M.Metal)
	pad.Shape = Enum.PartType.Cylinder
	local ring = glow(stage, V(0.6, 15.4, 15.4), CFrame.new(0, 5.5, -64) * CFrame.Angles(0, 0, math.pi / 2))
	ring.Shape = Enum.PartType.Cylinder
	-- Podium.
	local pz = -60
	part(stage, "Podium", V(6, 4.4, 3), V(-34, 7.4, pz), DARK, M.Metal)
	part(stage, "PodiumTop", V(7, 0.4, 4), CFrame.new(-34, 9.8, pz) * CFrame.Angles(math.rad(-12), 0, 0), STEEL, M.Metal)
	glow(stage, V(5.2, 0.3, 0.2), V(-34, 8.8, pz + 1.55))
	part(stage, "Mic", V(0.2, 1.6, 0.2), CFrame.new(-34, 10.8, pz - 0.6) * CFrame.Angles(math.rad(20), 0, 0), rgb(10, 10, 12), M.Metal)
	-- A hosts' desk on the other side.
	part(stage, "HostDesk", V(18, 3, 4), V(38, 6.7, pz), DARK, M.Metal)
	part(stage, "HostDeskTop", V(19, 0.4, 5), V(38, 8.4, pz), STEEL, M.Metal)
	glow(stage, V(18, 0.3, 0.2), V(38, 7.6, pz + 2.1))
	for i = -1, 1 do
		local seat = part(stage, "HostSeat", V(2.6, 0.6, 2.6), CFrame.new(38 + i * 6, 7, pz - 4) * CFrame.Angles(0, math.pi, 0), SEAT, M.Fabric, "Seat")
		part(stage, "SeatBack", V(2.6, 3, 0.5), V(38 + i * 6, 8.6, pz - 5.4), SEAT, M.Fabric)
		part(stage, "SeatPost", V(0.6, 1.6, 0.6), V(38 + i * 6, 6, pz - 4), STEEL, M.Metal)
		seat.CanTouch = true
	end
	-- Smoke jets along the front edge.
	for i = -4, 4 do
		if i ~= 0 then
			local jet = part(stage, "Jet", V(1.6, 0.6, 1.6), V(i * 18, 5.5, -56.5), rgb(8, 8, 10), M.Metal)
			local e = Instance.new("ParticleEmitter")
			e.Name = "Jet"
			e.Enabled = false
			e.Rate = 0
			e.Texture = "rbxasset://textures/particles/smoke_main.dds"
			e.EmissionDirection = Enum.NormalId.Top
			e.Speed = NumberRange.new(34, 46)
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
		local p = part(screens, name, V(w, h, 1), cf, rgb(7, 9, 13), M.SmoothPlastic)
		p.CastShadow = false
		-- Frame just behind the panel's face.
		part(screens, name .. "Frame", V(w + 3, h + 3, 1.4), cf * CFrame.new(0, 0, -0.5), rgb(14, 16, 22), M.Metal)
		for _, s in { -1, 1 } do
			glow(screens, V(0.5, h + 3, 0.4), cf * CFrame.new(s * (w / 2 + 1.2), 0, 0.4))
			glow(screens, V(w + 3, 0.5, 0.4), cf * CFrame.new(0, s * (h / 2 + 1.2), 0.4))
		end
		local l = Instance.new("SurfaceLight")
		l.Face = Enum.NormalId.Back
		l.Range = 50
		l.Angle = 120
		l.Brightness = 0.8
		l.Color = YELLOW
		l:AddTag("DraftLight")
		l.Parent = p
		return p
	end
	screen("Main", 140, 60, CFrame.new(0, 47, -96))
	screen("Left", 35, 60, CFrame.new(-90.5, 47, -87.5) * CFrame.Angles(0, math.rad(24), 0))
	screen("Right", 35, 60, CFrame.new(90.5, 47, -87.5) * CFrame.Angles(0, math.rad(-24), 0))

	-- ------------------------------------------------------------ team tables
	for i = 1, tables do
		local row, col = (i - 1) // 6, (i - 1) % 6
		local x, z = (col - 2.5) * 25 + (if col >= 3 then 8 else -8), -34 + row * 22
		local t = Instance.new("Model")
		t.Name = `Table{i}`
		t.Parent = tableFolder
		part(t, "Top", V(17, 0.5, 5), V(x, 3, z), rgb(22, 25, 33), M.Metal)
		part(t, "Front", V(17, 2.6, 0.5), V(x, 1.4, z - 2.2), DARK, M.Metal)
		glow(t, V(17, 0.25, 0.2), V(x, 2.6, z - 2.5))
		-- The sign stands on the far edge, facing the seats.
		local sign = part(t, "Sign", V(10, 2.5, 0.3), V(x, 4.6, z - 1.9), rgb(6, 8, 12), M.SmoothPlastic)
		sign:SetAttribute("Slot", i)
		for s = -1, 1 do
			part(t, "Chair", V(2.6, 0.6, 2.6), CFrame.new(x + s * 5, 1.8, z + 4.4), SEAT, M.Fabric, "Seat")
			part(t, "ChairBack", V(2.6, 2.6, 0.5), V(x + s * 5, 3.3, z + 5.7), SEAT, M.Fabric)
			part(t, "ChairPost", V(0.6, 1.5, 0.6), V(x + s * 5, 0.75, z + 4.4), STEEL, M.Metal)
		end
	end

	-- ------------------------------------------------------------ audience
	local firstZ, rowDepth, rise = 36, 5.4, 2
	for r = 1, 13 do
		local z, y = firstZ + (r - 1) * rowDepth, r * rise
		part(seats, "Row", V(156, y, rowDepth), V(0, y / 2, z), rgb(38, 43, 56), M.Concrete)
		for _, s in { { -52, 40 }, { 0, 52 }, { 52, 40 } } do
			local n = s[2] // 4
			for k = 1, n do
				local x = s[1] + (k - (n + 1) / 2) * 4
				part(seats, "Seat", V(3, 0.5, 2.4), V(x, y + 1.3, z + 0.6), SEAT, M.Fabric, "Seat")
				part(seats, "SeatBack", V(3, 2.6, 0.5), V(x, y + 2.7, z + 2), SEAT, M.Fabric)
			end
			part(seats, "SeatRail", V(s[2] - 1, 1, 1), V(s[1], y + 0.5, z + 0.8), STEEL, M.Metal)
		end
		-- Half steps up the two aisles.
		for _, x in { -29, 29 } do
			part(seats, "AisleStep", V(5.4, 1, rowDepth / 2), V(x, y - rise + 0.5, z - rowDepth * 0.75), rgb(40, 45, 58), M.Concrete)
			glow(seats, V(5.4, 0.12, 0.2), V(x, y + 0.02, z - rowDepth / 2 + 0.2))
		end
	end

	-- ------------------------------------------------------------ jersey walls
	for i = 1, jerseySpots do
		local side = if i % 2 == 1 then -1 else 1
		local z = -36 + ((i - 1) // 2) * 22 - 0 -- between the wall ribs
		local cf = CFrame.new(side * (X - 6), 0, z + 5) * CFrame.Angles(0, if side == -1 then -math.pi / 2 else math.pi / 2, 0)
		local spot = part(jerseys, "JerseySpot", V(17, 2.4, 7), cf * CFrame.new(0, 1.2, 0), PANEL, M.Metal)
		spot:SetAttribute("Slot", i)
		glow(jerseys, V(17, 0.25, 0.2), cf * CFrame.new(0, 2.2, -3.6))
		part(jerseys, "Backdrop", V(17, 18, 0.6), cf * CFrame.new(0, 11.4, 4.2), rgb(26, 30, 40), M.SmoothPlastic)
		local sign = part(spot, "TeamSign", V(16.8, 3.5, 0.5), cf * CFrame.new(0, 17.4, 3), rgb(6, 8, 12), M.SmoothPlastic)
		sign:SetAttribute("Slot", i)
		local lamp = part(jerseys, "Lamp", V(12, 0.4, 0.8), cf * CFrame.new(0, 20.6, -1), STEEL, M.Metal)
		lamp.CanCollide = false
		local l = Instance.new("SpotLight")
		l.Face = Enum.NormalId.Bottom
		l.Range = 26
		l.Angle = 100
		l.Brightness = 2.2
		l.Color = rgb(255, 250, 240)
		l.Parent = lamp
	end

	-- ------------------------------------------------------------ rig and lights
	for _, z in { -44, 4, 54 } do
		part(lights, "Truss", V(200, 1.6, 1.6), V(0, 80, z), STEEL, M.DiamondPlate)
		for _, x in { -96, 96 } do
			part(lights, "TrussDrop", V(0.6, TOP - 80, 0.6), V(x, 80 + (TOP - 80) / 2, z), STEEL, M.Metal)
		end
		for i = -4, 4 do
			local x = i * 21
			-- Stage lights aim at the pad; the rest wash the floor.
			local target = if z == -44 then V(i * 9, 5, -66) else V(x * 0.8, 0, z - 16)
			local cf = CFrame.lookAt(V(x, 78, z), target)
			local can = part(lights, "Fixture", V(2, 2, 3), cf, rgb(12, 13, 17), M.Metal)
			can.CanCollide = false
			local spot = Instance.new("SpotLight")
			spot.Face = Enum.NormalId.Front
			spot.Range = 60
			spot.Angle = 58
			spot.Brightness = if z == -44 then 7 else 4
			spot.Color = rgb(255, 246, 214)
			spot.Shadows = z == -44 and i % 2 == 0
			spot:AddTag("DraftLight")
			-- Roblox lights reach 60 studs at most and the rig is higher than that, so the light itself comes from an
			-- invisible part further down the same line.
			local source = part(lights, "Source", V(1, 1, 1), CFrame.lookAt(target + (V(x, 78, z) - target).Unit * 46, target), rgb(255, 255, 255))
			source.Transparency = 1
			source.CanCollide, source.CanQuery, source.CanTouch, source.CastShadow = false, false, false, false
			spot.Parent = source
			if z == -44 then
				local a0, a1 = Instance.new("Attachment"), Instance.new("Attachment")
				a0.Position = V(0, 0, -1.6)
				a1.Position = V(0, 0, -62)
				a0.Parent, a1.Parent = can, can
				local beam = Instance.new("Beam")
				beam.Attachment0, beam.Attachment1 = a0, a1
				beam.Width0, beam.Width1 = 1.4, 13
				beam.FaceCamera = true
				beam.LightEmission = 1
				beam.LightInfluence = 0
				beam.Segments = 1
				beam.Color = ColorSequence.new(YELLOW)
				beam.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.86), NumberSequenceKeypoint.new(1, 1) })
				beam.Parent = can
			end
		end
	end
	for i, x in { -60, -36, -12, 12, 36, 60 } do
		for _, z in { -36, 6 } do
			local c = part(lights, "ConfettiCannon", V(3, 1, 3), V(x, 76, z), rgb(12, 13, 17), M.Metal)
			c.CanCollide = false
			local e = Instance.new("ParticleEmitter")
			e.Name = "Confetti"
			e.Enabled = false
			e.Rate = 0
			e.EmissionDirection = Enum.NormalId.Bottom
			e.Speed = NumberRange.new(8, 22)
			e.Acceleration = V(0, -9, 0)
			e.Drag = 1.2
			e.Lifetime = NumberRange.new(5, 8)
			e.SpreadAngle = Vector2.new(70, 70)
			e.Rotation = NumberRange.new(0, 360)
			e.RotSpeed = NumberRange.new(-220, 220)
			e.Size = NumberSequence.new(0.9)
			e.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0), NumberSequenceKeypoint.new(0.8, 0), NumberSequenceKeypoint.new(1, 1) })
			e.LightInfluence = 0
			e.LightEmission = 0.3
			e.Parent = c
		end
	end
	-- Soft fill so nobody is in the dark.
	for _, p in { V(-60, 40, 20), V(60, 40, 20), V(0, 44, 80), V(0, 40, -20) } do
		local bulb = part(lights, "Fill", V(1, 1, 1), p, rgb(255, 255, 255))
		bulb.Transparency = 1
		bulb.CanCollide = false
		bulb.CanQuery = false
		local l = Instance.new("PointLight")
		l.Range = 60
		l.Brightness = 1.2
		l.Color = rgb(196, 208, 255)
		l.Parent = bulb
	end

	-- Where players arrive: the cross aisle behind the tables, facing the stage.
	for _, x in { -14, 0, 14 } do
		local s = part(room, "Spawn", V(8, 0.3, 8), V(x, 0.15, 24), rgb(30, 34, 45), M.SmoothPlastic, "SpawnLocation")
		s.Neutral = true
		s.Duration = 0
	end
	return hall
end
