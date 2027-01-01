-- The fine furniture: executive tables, leather chairs, the hosts' desk and the podium. Built from plain parts, so there
-- is nothing to upload and every piece can be recolored in Studio.
-- Each function takes a place in the hall; -Z is toward the stage and people sit on the +Z side.
local roblox = require("@lune/roblox")
local Instance, Vector3, CFrame, Color3, Enum = roblox.Instance, roblox.Vector3, roblox.CFrame, roblox.Color3, roblox.Enum
local V, M, rgb = Vector3.new, Enum.Material, Color3.fromRGB
local A = CFrame.Angles
local UP = A(0, 0, math.pi / 2) -- cylinders lie along X; this stands them up

local WALNUT, WALNUT_DARK = rgb(92, 56, 34), rgb(58, 35, 22)
local BRASS, CHROME = rgb(196, 156, 84), rgb(176, 182, 192)
local MARBLE, LEATHER, BLACK = rgb(24, 25, 29), rgb(38, 28, 24), rgb(14, 15, 18)

local GOLD, IVORY, LINEN = rgb(214, 172, 84), rgb(240, 234, 220), rgb(246, 243, 236)
local CANDLE, CRYSTAL = rgb(255, 214, 142), rgb(232, 240, 250)

local F = {}

return function(part, teamTrim, countSeat)
	-- Decoration never gets in anyone's way or costs physics.
	local function deco(parent, name, size, cf, color, material, shape)
		local p = part(parent, name, size, cf, color, material)
		p.CanCollide, p.CanTouch, p.CanQuery = false, false, false
		p.CastShadow = false
		if shape then
			p.Shape = Enum.PartType[shape]
		end
		return p
	end

	-- A slab with fully round ends, like a boardroom table. w is the whole length.
	local function capsule(parent, name, cf, w, d, h, color, material, solid)
		local body = part(parent, name, V(w - d, h, d), cf, color, material)
		body.CanCollide = solid == true
		for _, s in { -1, 1 } do
			-- A hair lower, so the round ends and the middle never flicker where they overlap.
			local e = part(parent, name .. "End", V(h, d, d), cf * CFrame.new(s * (w - d) / 2, -0.004, 0) * UP, color, material)
			e.Shape = Enum.PartType.Cylinder
			e.CanCollide = solid == true
			e.CastShadow = false
		end
		return body
	end

	local function microphone(parent, cf)
		deco(parent, "MicBase", V(0.1, 0.55, 0.55), cf * CFrame.new(0, 0.05, 0) * UP, BLACK, M.Metal, "Cylinder")
		deco(parent, "MicStem", V(0.9, 0.06, 0.06), cf * CFrame.new(0, 0.5, 0) * UP, CHROME, M.Metal, "Cylinder")
		local bend = cf * CFrame.new(0, 0.94, 0) * A(math.rad(55), 0, 0)
		deco(parent, "MicNeck", V(0.5, 0.06, 0.06), bend * CFrame.new(0, 0.22, 0) * UP, CHROME, M.Metal, "Cylinder")
		deco(parent, "MicHead", V(0.36, 0.17, 0.17), bend * CFrame.new(0, 0.6, 0) * UP, BLACK, M.Fabric, "Cylinder")
	end

	local function lamp(parent, slot, cf)
		deco(parent, "LampFoot", V(0.12, 0.8, 0.8), cf * CFrame.new(0, 0.06, 0) * UP, BRASS, M.Metal, "Cylinder")
		deco(parent, "LampStem", V(1.5, 0.12, 0.12), cf * CFrame.new(0, 0.85, 0) * UP, BRASS, M.Metal, "Cylinder")
		deco(parent, "LampArm", V(1.5, 0.14, 0.14), cf * CFrame.new(0, 1.6, 0), BRASS, M.Metal, "Cylinder")
		-- The shade is the team's color.
		local shade = teamTrim(parent, slot, V(1.3, 0.5, 0.5), cf * CFrame.new(0, 1.62, 0))
		shade.Shape = Enum.PartType.Cylinder
		shade.Transparency = 0.15
		local light = Instance.new("PointLight")
		light.Range, light.Brightness, light.Color = 9, 0.9, rgb(255, 226, 176)
		light.Parent = shade
	end

	-- The phone that takes the call.
	local function phone(parent, cf)
		deco(parent, "PhoneBody", V(0.95, 0.22, 0.8), cf * CFrame.new(0, 0.12, 0) * A(math.rad(8), 0, 0), BLACK, M.SmoothPlastic)
		deco(parent, "PhoneKeys", V(0.42, 0.03, 0.42), cf * CFrame.new(0.2, 0.25, 0.05) * A(math.rad(8), 0, 0), rgb(205, 208, 214), M.SmoothPlastic)
		for _, z in { -0.3, 0.3 } do
			deco(parent, "HandsetEnd", V(0.26, 0.16, 0.24), cf * CFrame.new(-0.28, 0.3, z), rgb(170, 20, 28), M.SmoothPlastic)
		end
		deco(parent, "Handset", V(0.2, 0.12, 0.8), cf * CFrame.new(-0.28, 0.4, 0), rgb(170, 20, 28), M.SmoothPlastic)
	end

	local function water(parent, cf)
		deco(parent, "Coaster", V(0.03, 0.42, 0.42), cf * CFrame.new(0, 0.02, 0) * UP, LEATHER, M.Leather, "Cylinder")
		local glass = deco(parent, "Glass", V(0.5, 0.28, 0.28), cf * CFrame.new(0, 0.28, 0) * UP, rgb(205, 226, 240), M.Glass, "Cylinder")
		glass.Transparency = 0.45
	end

	-- A high-backed leather chair on a five-star chrome base. y is the floor.
	function F.chair(parent, seatName, cf, color)
		color = color or LEATHER
		local s = part(parent, seatName, V(2.5, 0.5, 2.4), cf * CFrame.new(0, 1.85, 0), color, M.Leather, "Seat")
		countSeat()
		part(parent, "ChairPad", V(2.2, 0.16, 2.1), cf * CFrame.new(0, 2.14, -0.05), color, M.Leather).CanCollide = false
		local back = cf * CFrame.new(0, 2.1, 1.25) * A(math.rad(9), 0, 0)
		part(parent, "ChairBack", V(2.4, 3.1, 0.32), back * CFrame.new(0, 1.6, 0.05), color, M.Leather)
		-- Stitched rolls down the back, and a headrest.
		for k = 0, 3 do
			deco(parent, "ChairRoll", V(2.1, 0.62, 0.3), back * CFrame.new(0, 0.5 + k * 0.66, -0.14), color, M.Leather)
		end
		deco(parent, "Headrest", V(1.5, 0.7, 0.4), back * CFrame.new(0, 3.35, -0.05), color, M.Leather)
		for _, x in { -1, 1 } do
			deco(parent, "ArmPost", V(0.14, 0.95, 0.5), cf * CFrame.new(x * 1.32, 2.4, 0.25), CHROME, M.Metal)
			deco(parent, "Armrest", V(0.34, 0.16, 1.7), cf * CFrame.new(x * 1.32, 2.93, 0.1), color, M.Leather)
		end
		deco(parent, "ChairPost", V(1.35, 0.26, 0.26), cf * CFrame.new(0, 0.95, 0) * UP, CHROME, M.Metal, "Cylinder")
		for k = 0, 4 do
			local leg = cf * A(0, k * math.pi * 2 / 5, 0)
			deco(parent, "ChairLeg", V(0.2, 0.14, 1.25), leg * CFrame.new(0, 0.28, -0.62) * A(math.rad(-6), 0, 0), CHROME, M.Metal)
			deco(parent, "Caster", V(0.14, 0.24, 0.24), leg * CFrame.new(0, 0.12, -1.2), BLACK, M.SmoothPlastic, "Cylinder")
		end
		return s
	end

	-- The owner's table: a walnut boardroom table with round ends, a brass edge and a black marble inlay carrying the
	-- team's logo. cf is the middle of the table on the floor.
	function F.ownerTable(parent, slot, cf)
		local W, D, top = 19, 5.4, 3.1
		-- Two fluted pedestals on brass plinths.
		for _, s in { -1, 1 } do
			local at = cf * CFrame.new(s * 5.6, 0, 0)
			part(parent, "Plinth", V(3.6, 0.22, 3), at * CFrame.new(0, 0.11, 0), BRASS, M.Metal)
			part(parent, "Pedestal", V(3, 2.4, 2.4), at * CFrame.new(0, 1.42, 0), WALNUT_DARK, M.Wood)
			for k = -2, 2 do
				for _, z in { -1, 1 } do
					deco(parent, "Flute", V(2.1, 0.34, 0.34), at * CFrame.new(k * 0.6, 1.42, z * 1.2) * UP, WALNUT, M.Wood, "Cylinder")
				end
			end
			for _, y in { 0.32, 2.52 } do
				deco(parent, "PedestalBand", V(3.12, 0.12, 2.86), at * CFrame.new(0, y, 0), BRASS, M.Metal)
			end
		end
		-- The front, facing the stage: walnut with framed panels and light under the edge.
		local front = cf * CFrame.new(0, 1.5, -1.7)
		part(parent, "TableFront", V(14.6, 2.1, 0.3), front, WALNUT_DARK, M.Wood)
		for k = -1, 1 do
			local x = k * 4.75
			deco(parent, "PanelFrame", V(4.3, 1.62, 0.1), front * CFrame.new(x, 0, -0.17), BRASS, M.Metal)
			deco(parent, "Panel", V(4.12, 1.44, 0.12), front * CFrame.new(x, 0, -0.2), WALNUT, M.Wood)
		end
		teamTrim(parent, slot, V(14.4, 0.12, 0.12), cf * CFrame.new(0, 2.68, -1.95))
		-- The top, from the bottom up.
		capsule(parent, "Apron", cf * CFrame.new(0, 2.72, 0), W - 0.7, D - 0.7, 0.2, WALNUT_DARK, M.Wood)
		capsule(parent, "BrassEdge", cf * CFrame.new(0, 2.88, 0), W + 0.1, D + 0.1, 0.12, BRASS, M.Metal)
		capsule(parent, "Tabletop", cf * CFrame.new(0, top - 0.08, 0), W, D, 0.3, WALNUT, M.Wood, true).Reflectance = 0.05
		local y = top + 0.07
		capsule(parent, "InlayLine", cf * CFrame.new(0, y, 0), W - 2.1, D - 2.1, 0.03, BRASS, M.Metal)
		capsule(parent, "Inlay", cf * CFrame.new(0, y + 0.012, 0), W - 2.3, D - 2.3, 0.03, MARBLE, M.Marble).Reflectance = 0.08
		y += 0.03
		-- The logo lies flat in the marble, the right way up for whoever is sitting there.
		local logo = deco(parent, "TableLogo", V(2.5, 2.5, 0.03), cf * CFrame.new(0, y, -0.1) * A(-math.pi / 2, 0, 0), MARBLE, M.Marble)
		logo:SetAttribute("Slot", slot)

		-- The name plate along the front edge, on brass feet.
		local sign = part(parent, "Sign", V(6.4, 1.6, 0.16), cf * CFrame.new(0, y + 0.95, -2.15), rgb(6, 8, 12))
		sign.CanCollide = false
		sign:SetAttribute("Slot", slot)
		deco(parent, "SignFrame", V(6.6, 1.8, 0.12), cf * CFrame.new(0, y + 0.95, -2.15), BRASS, M.Metal)
		for _, x in { -2.4, 2.4 } do
			deco(parent, "SignFoot", V(0.5, 0.12, 0.6), cf * CFrame.new(x, y + 0.05, -2.15), BRASS, M.Metal)
		end

		-- A place for each of the three people at the table.
		for k = -1, 1 do
			local at = cf * CFrame.new(k * 5.6, y, 1.45)
			deco(parent, "Blotter", V(2.6, 0.04, 1.7), at * CFrame.new(0, 0.02, 0), LEATHER, M.Leather)
			if k ~= 0 then
				-- A tablet with the team's next pick.
				deco(parent, "TabletStand", V(0.8, 0.5, 0.1), at * CFrame.new(-0.3, 0.28, -0.85) * A(math.rad(20), 0, 0), CHROME, M.Metal)
				deco(parent, "TabletFrame", V(1.9, 1.3, 0.08), at * CFrame.new(-0.3, 0.7, -0.7) * A(math.rad(-20), 0, 0), BLACK, M.Metal)
				local tablet = deco(parent, "Tablet", V(1.78, 1.18, 0.1), at * CFrame.new(-0.3, 0.7, -0.69) * A(math.rad(-20), 0, 0), BLACK, M.SmoothPlastic)
				tablet:SetAttribute("Slot", slot)
			end
			deco(parent, "Notepad", V(0.95, 0.06, 1.25), at * CFrame.new(-0.5, 0.07, 0.1) * A(0, math.rad(4), 0), rgb(236, 232, 220), M.SmoothPlastic)
			deco(parent, "Pen", V(0.95, 0.07, 0.07), at * CFrame.new(0.4, 0.08, 0.15) * A(0, math.rad(70), 0), BRASS, M.Metal, "Cylinder")
			microphone(parent, at * CFrame.new(1.7, 0, -0.55))
			water(parent, at * CFrame.new(1.75, 0, 0.35))
		end
		phone(parent, cf * CFrame.new(-2.55, y, 0.35) * A(0, math.rad(12), 0))
		lamp(parent, slot, cf * CFrame.new(-8.1, y, -0.2) * A(0, math.rad(35), 0))
		lamp(parent, slot, cf * CFrame.new(8.1, y, -0.2) * A(0, math.rad(-35), 0))
	end

	-- ------------------------------------------------------------ the draft dinner
	local function round(parent, name, d, h, cf, color, material)
		return deco(parent, name, V(h, d, d), cf * UP, color, material, "Cylinder")
	end

	-- A gold banquet chair with ivory upholstery.
	local function diningChair(parent, slot, cf)
		local s = part(parent, "TeamSeat", V(2.3, 0.42, 2.2), cf * CFrame.new(0, 1.9, 0), IVORY, M.Fabric, "Seat")
		s.CastShadow = false
		countSeat()
		local back = cf * CFrame.new(0, 2, 1.12) * A(math.rad(7), 0, 0)
		deco(parent, "BackFrame", V(2.3, 3, 0.16), back * CFrame.new(0, 1.45, 0.1), GOLD, M.Metal)
		local pad = part(parent, "BackPad", V(2, 2.6, 0.3), back * CFrame.new(0, 1.5, 0.06), IVORY, M.Fabric)
		pad.CastShadow = false
		-- A sash in the team's color around the back.
		teamTrim(parent, slot, V(2.36, 0.42, 0.4), back * CFrame.new(0, 1.7, 0.08))
		for _, x in { -1, 1 } do
			for _, z in { -0.95, 1 } do
				deco(parent, "ChairLeg", V(0.17, 1.6, 0.17), cf * CFrame.new(x * 1.06, 0.8, z), GOLD, M.Metal)
			end
		end
	end

	-- A round dinner table. Everyone sits around the back of it, so nobody has their back to the stage.
	-- Seats are made from the middle out: the best ones fill first. Returns one function per seat.
	F.tableSeats = 7
	function F.dinnerTable(parent, slot, cf)
		local top = 3.1
		-- White linen to the floor, with a cloth in the team's color over it.
		local cloth = part(parent, "TableCloth", V(top - 0.1, 7, 7), cf * CFrame.new(0, (top - 0.1) / 2, 0) * UP, LINEN, M.Fabric)
		cloth.Shape = Enum.PartType.Cylinder
		cloth.CastShadow = false
		round(parent, "ClothHem", 7.16, 0.16, cf * CFrame.new(0, 0.1, 0), GOLD, M.Metal)
		local overlay = teamTrim(parent, slot, V(0.5, 7.14, 7.14), cf * CFrame.new(0, top - 0.24, 0) * UP)
		overlay.Shape = Enum.PartType.Cylinder
		overlay.Material = M.Fabric
		round(parent, "ClothEdge", 7.2, 0.07, cf * CFrame.new(0, top - 0.47, 0), GOLD, M.Metal)
		round(parent, "ClothTop", 6.5, 0.04, cf * CFrame.new(0, top + 0.02, 0), LINEN, M.Fabric)

		-- The centerpiece: white flowers in a gold bowl with three candles. Low, so it never hides the screen.
		local y = top + 0.04
		round(parent, "FlowerBowl", 1.3, 0.4, cf * CFrame.new(0, y + 0.2, 0), GOLD, M.Metal)
		for k = 0, 4 do
			local at = cf * A(0, k * math.pi * 2 / 5, 0) * CFrame.new(0, y + 0.52, 0.42)
			deco(parent, "Flower", V(0.62, 0.62, 0.62), at, if k % 2 == 0 then rgb(250, 248, 244) else rgb(244, 226, 214), M.SmoothPlastic, "Ball")
		end
		deco(parent, "Flower", V(0.8, 0.8, 0.8), cf * CFrame.new(0, y + 0.72, 0), rgb(250, 248, 244), M.SmoothPlastic, "Ball")
		for k = 0, 2 do
			local at = cf * A(0, k * math.pi * 2 / 3 + math.pi, 0) * CFrame.new(0, y, 1.25)
			round(parent, "Candle", 0.2, 1.1, at * CFrame.new(0, 0.55, 0), GOLD, M.Metal)
			deco(parent, "Flame", V(0.13, 0.24, 0.13), at * CFrame.new(0, 1.2, 0), CANDLE, M.Neon, "Ball")
		end

		local seats = {}
		for _, k in { 0, -1, 1, -2, 2, -3, 3 } do
			table.insert(seats, function()
				local way = cf * A(0, math.rad(k * 37), 0)
				diningChair(parent, slot, way * CFrame.new(0, 0, 5.1))
				-- Their place: a gold charger, a plate, a folded napkin in the team's color and a water goblet.
				local place = way * CFrame.new(0, y, 2.55)
				round(parent, "Charger", 1.3, 0.04, place * CFrame.new(0, 0.02, 0), GOLD, M.Metal)
				round(parent, "Plate", 1.06, 0.05, place * CFrame.new(0, 0.06, 0), rgb(252, 252, 250), M.SmoothPlastic)
				teamTrim(parent, slot, V(0.3, 0.1, 0.72), place * CFrame.new(0, 0.12, 0))
				local glass = round(parent, "Goblet", 0.26, 0.55, place * CFrame.new(0.82, 0.3, -0.5), rgb(216, 230, 240), M.SmoothPlastic)
				glass.Transparency = 0.45
			end)
		end
		return seats
	end

	-- A gold beam on two slim posts, with chandeliers under it. cf is the floor in the middle of it, and each number in
	-- the list is how far to the side a chandelier hangs. Nothing goes up to the roof, and it all stays below the big
	-- screen as seen from the rows behind.
	function F.chandelierBeam(parent, cf, wide, hang)
		local high = 11.5
		deco(parent, "LightBeam", V(wide, 0.3, 0.3), cf * CFrame.new(0, high, 0), GOLD, M.Metal)
		for _, e in { -1, 1 } do
			local at = cf * CFrame.new(e * wide / 2, 0, 0)
			part(parent, "LightPost", V(0.36, high, 0.36), at * CFrame.new(0, high / 2, 0), GOLD, M.Metal).CastShadow = false
			round(parent, "LightFoot", 1.3, 0.24, at * CFrame.new(0, 0.12, 0), GOLD, M.Metal)
			deco(parent, "LightFinial", V(0.7, 0.7, 0.7), at * CFrame.new(0, high + 0.3, 0), GOLD, M.Metal, "Ball")
			deco(parent, "LightBrace", V(0.2, 2.6, 0.2), at * CFrame.new(-e * 0.9, high - 0.95, 0) * A(0, 0, math.rad(-e * 45)), GOLD, M.Metal)
		end
		for _, x in hang do
			F.chandelier(parent, cf * CFrame.new(x, high - 1.9, 0), 1.9)
		end
	end

	-- A crystal chandelier on a short stem. cf is the middle of its arms.
	function F.chandelier(parent, cf, stem)
		round(parent, "ChandelierStem", 0.2, stem, cf * CFrame.new(0, stem / 2, 0), GOLD, M.Metal)
		round(parent, "ChandelierCrown", 1.5, 0.14, cf * CFrame.new(0, 1, 0), GOLD, M.Metal)
		deco(parent, "ChandelierHub", V(0.8, 0.8, 0.8), cf, GOLD, M.Metal, "Ball")
		for k = 0, 2 do
			deco(parent, "ChandelierArm", V(4.6, 0.16, 0.16), cf * A(0, k * math.pi / 3, 0), GOLD, M.Metal)
		end
		for k = 0, 5 do
			local way = cf * A(0, k * math.pi / 3, 0)
			local at = way * CFrame.new(2.3, 0, 0)
			round(parent, "ChandelierCandle", 0.26, 0.5, at * CFrame.new(0, 0.3, 0), IVORY, M.SmoothPlastic)
			deco(parent, "Flame", V(0.26, 0.48, 0.26), at * CFrame.new(0, 0.78, 0), CANDLE, M.Neon, "Ball")
			for _, d in { { at * CFrame.new(0, -0.4, 0), 0.62 }, { way * CFrame.new(0.68, 0.6, 0), 0.7 } } do
				local drop = deco(parent, "Crystal", V(0.2, d[2], 0.2), d[1] * A(0, math.pi / 4, 0), CRYSTAL, M.SmoothPlastic)
				drop.Transparency, drop.Reflectance = 0.25, 0.25
			end
		end
		local ball = deco(parent, "Crystal", V(0.7, 0.7, 0.7), cf * CFrame.new(0, -0.8, 0), CRYSTAL, M.SmoothPlastic, "Ball")
		ball.Transparency, ball.Reflectance = 0.2, 0.25
		local light = Instance.new("PointLight")
		light.Range, light.Brightness, light.Color = 16, 0.8, rgb(255, 220, 160)
		light.Parent = ball
	end

	-- The grand ones, high over the floor: three gold rings of candles with crystals hanging under them.
	function F.grandChandelier(parent, cf, roof)
		round(parent, "ChandelierStem", 0.7, roof - cf.Position.Y + 1, cf * CFrame.new(0, (roof - cf.Position.Y - 1) / 2, 0), GOLD, M.Metal)
		for tier, t in { { 11.5, 20 }, { 7.6, 14 }, { 3.8, 8 } } do
			local r, n = t[1], t[2]
			local at = cf * CFrame.new(0, (tier - 1) * 3.6, 0)
			for k = 0, n - 1 do
				local a = at * A(0, k * math.pi * 2 / n, 0) * CFrame.new(0, 0, r)
				deco(parent, "ChandelierRing", V(2 * r * math.tan(math.pi / n) + 0.12, 0.5, 0.4), a, GOLD, M.Metal)
				deco(parent, "Flame", V(0.5, 0.95, 0.5), a * CFrame.new(0, 0.95, 0), CANDLE, M.Neon, "Ball")
				local drop = deco(parent, "Crystal", V(0.42, 1.5, 0.42), a * CFrame.new(0, -1, 0) * A(0, math.pi / 4, 0), CRYSTAL, M.SmoothPlastic)
				drop.Transparency, drop.Reflectance = 0.25, 0.25
			end
			for k = 0, 3 do
				deco(parent, "ChandelierArm", V(r * 2, 0.2, 0.2), at * A(0, k * math.pi / 4, 0), GOLD, M.Metal)
			end
		end
		local ball = deco(parent, "Crystal", V(2, 2, 2), cf * CFrame.new(0, -0.9, 0), CRYSTAL, M.SmoothPlastic, "Ball")
		ball.Transparency, ball.Reflectance = 0.2, 0.25
		local light = Instance.new("PointLight")
		light.Range, light.Brightness, light.Color = 50, 1, rgb(255, 224, 170)
		light.Parent = ball
	end

	-- The hosts' desk on stage: a sweeping curve facing the hall (+Z), with seats behind it.
	function F.hostDesk(parent, cf, trim)
		local R, N, span = 17, 14, math.rad(74)
		local step = span / N
		for i = 1, N do
			local a = (i - 0.5) * step - span / 2
			-- Bulges toward the audience. Every other piece sits a hair lower so the joints don't flicker.
			local at = cf * CFrame.new(0, 0, -R) * A(0, a, 0) * CFrame.new(0, -0.006 * (i % 2), R)
			local w = 2 * R * math.tan(step / 2)
			part(parent, "HostFront", V(w + 0.12, 2.9, 0.5), at * CFrame.new(0, 1.45, 0), WALNUT_DARK, M.Wood)
			if i % 2 == 0 then
				deco(parent, "HostRib", V(0.16, 2.5, 0.16), at * CFrame.new(-w / 2, 1.5, 0.3), BRASS, M.Metal)
			end
			trim(parent, V(w + 0.05, 0.14, 0.14), at * CFrame.new(0, 2.72, 0.3))
			trim(parent, V(w + 0.05, 0.14, 0.14), at * CFrame.new(0, 0.2, 0.3))
			part(parent, "HostTop", V(w + 0.45, 0.3, 3.6), at * CFrame.new(0, 3.1, -0.9), WALNUT, M.Wood).Reflectance = 0.05
			deco(parent, "HostEdge", V(w + 0.5, 0.1, 3.72), at * CFrame.new(0, 2.92, -0.9), BRASS, M.Metal)
			deco(parent, "HostInlay", V(w + 0.3, 0.04, 2), at * CFrame.new(0, 3.26, -0.95), MARBLE, M.Marble)
		end
		for k = -1, 1 do
			local at = cf * CFrame.new(0, 0, -R) * A(0, k * math.rad(24), 0) * CFrame.new(0, 0, R - 1.2)
			microphone(parent, at * CFrame.new(0.8, 3.28, 0.2) * A(0, math.pi, 0))
			water(parent, at * CFrame.new(-1.1, 3.28, 0))
			deco(parent, "Notepad", V(1, 0.06, 1.3), at * CFrame.new(-0.1, 3.31, -0.5), rgb(236, 232, 220), M.SmoothPlastic)
			F.chair(parent, "HostSeat", at * CFrame.new(0, 0, -3.4) * A(0, math.pi, 0))
		end
	end

	-- The podium: a tapered walnut lectern with brass trim. Faces the hall (+Z).
	function F.podium(parent, cf, trim)
		part(parent, "PodiumBase", V(5.4, 0.3, 3.8), cf * CFrame.new(0, 0.15, 0), BRASS, M.Metal)
		-- Whoever speaks stands on this, so the hall sees more than the top of their head.
		part(parent, "PodiumRiser", V(5, 1.1, 3.4), cf * CFrame.new(0, 0.55, -3.62), WALNUT_DARK, M.Wood)
		part(parent, "PodiumStep", V(5, 0.3, 3.4), cf * CFrame.new(0, 0.42, 0), WALNUT_DARK, M.Wood)
		part(parent, "PodiumBody", V(3.6, 3.4, 2.2), cf * CFrame.new(0, 2.2, 0), WALNUT_DARK, M.Wood)
		for _, x in { -1, 1 } do
			-- Angled wings make the taper.
			local wing = part(parent, "PodiumWing", V(0.4, 3.5, 2.4), cf * CFrame.new(x * 2, 2.2, 0) * A(0, 0, math.rad(-7 * x)), WALNUT, M.Wood)
			wing.CanCollide = false
			trim(parent, V(0.1, 3.1, 0.1), cf * CFrame.new(x * 1.72, 2.2, 1.2) * A(0, 0, math.rad(-7 * x)))
		end
		deco(parent, "PodiumFrame", V(2.9, 2.6, 0.1), cf * CFrame.new(0, 2.3, 1.12), BRASS, M.Metal)
		deco(parent, "PodiumPanel", V(2.7, 2.4, 0.12), cf * CFrame.new(0, 2.3, 1.15), WALNUT, M.Wood)
		local seal = deco(parent, "LeagueSeal", V(2, 2, 0.1), cf * CFrame.new(0, 2.3, 1.2), BLACK, M.SmoothPlastic)
		seal:SetAttribute("Slot", 0) -- the league's own logo
		local top = cf * CFrame.new(0, 4.15, -0.1) * A(math.rad(-14), 0, 0)
		part(parent, "PodiumEdge", V(5.3, 0.14, 3.1), top * CFrame.new(0, -0.18, 0), BRASS, M.Metal)
		part(parent, "PodiumTop", V(5.2, 0.28, 3), top, WALNUT, M.Wood).Reflectance = 0.05
		for _, x in { -0.5, 0.5 } do
			microphone(parent, cf * CFrame.new(x, 4.5, 0.7) * A(0, math.pi, 0))
		end
	end
	-- The lottery: a big glass bowl on a walnut drum, and a platform behind it for whoever draws. Faces the hall (+Z).
	-- The balls are made on each player's screen by the Lottery module; it looks for the part called Bowl.
	function F.lotterySet(parent, cf, trim)
		local function disc(name, d, h, y, color, material)
			local p = part(parent, name, V(h, d, d), cf * CFrame.new(0, y, 0) * UP, color, material)
			p.Shape = Enum.PartType.Cylinder
			return p
		end
		disc("Foot", 6.2, 0.3, 0.15, BRASS, M.Metal)
		disc("Drum", 5.2, 1, 0.8, WALNUT_DARK, M.Wood)
		for k = 0, 23 do
			local a = cf * A(0, k * math.pi / 12, 0)
			deco(parent, "Flute", V(0.9, 0.36, 0.36), a * CFrame.new(0, 0.8, 2.6) * UP, WALNUT, M.Wood, "Cylinder")
			-- A ring can't be made in one part, so the rim is short straight pieces.
			deco(parent, "Rim", V(0.66, 0.16, 0.16), a * CFrame.new(0, 4.6, 2.4), BRASS, M.Metal)
		end
		disc("Collar", 5.5, 0.18, 1.36, BRASS, M.Metal)
		local light = disc("BowlFloor", 4.6, 0.06, 1.48, rgb(150, 116, 40), M.SmoothPlastic)
		local lamp = Instance.new("PointLight")
		lamp.Range, lamp.Brightness, lamp.Color = 16, 1.6, rgb(255, 236, 196)
		lamp.Parent = light
		-- Marks the middle of the glass, which is thin panes so the top is open.
		local bowl = disc("Bowl", 4.8, 3.16, 3.02, rgb(214, 232, 245), M.SmoothPlastic)
		bowl.Transparency, bowl.CastShadow = 1, false
		for k = 0, 23 do
			local pane = deco(parent, "Pane", V(0.618, 3.16, 0.05), cf * A(0, k * math.pi / 12, 0) * CFrame.new(0, 3.02, 2.37), rgb(214, 232, 245), M.SmoothPlastic) -- Glass panes cut the balls in two where they cross an edge
			pane.Transparency, pane.CastShadow = 0.88, false
		end
		local seal = deco(parent, "LeagueSeal", V(1.5, 1.5, 0.12), cf * CFrame.new(0, 0.8, 2.86), BLACK, M.SmoothPlastic)
		seal:SetAttribute("Slot", 0)

		-- The platform, with steps on both sides. Low enough that an arm over the rim gets down among the balls.
		local high = 1.7
		part(parent, "Stand", V(5.4, high, 3.2), cf * CFrame.new(0, high / 2, -4.2), WALNUT_DARK, M.Wood)
		deco(parent, "StandEdge", V(5.5, 0.12, 3.3), cf * CFrame.new(0, high - 0.1, -4.2), BRASS, M.Metal)
		deco(parent, "StandCarpet", V(5, 0.04, 2.8), cf * CFrame.new(0, high + 0.01, -4.2), rgb(120, 16, 26), M.Fabric)
		for _, s in { -1, 1 } do
			for k = 1, 2 do
				local h = high * (1 - k / 3)
				part(parent, "StandStep", V(1.1, h, 3.2), cf * CFrame.new(s * (2.7 + k * 1.1 - 0.55), h / 2, -4.2), WALNUT, M.Wood)
			end
		end
		trim(parent, V(5.4, 0.12, 0.12), cf * CFrame.new(0, 0.2, -2.56))
	end
	return F
end
