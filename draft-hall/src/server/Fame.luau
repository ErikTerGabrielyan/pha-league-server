--!strict
-- The Hall of Fame: everyone in Data/HallOfFame on a stand, as their own avatar in the jersey of the team they went in with,
-- holding the league's ball. The stands come with the building (parts called FameSpot and FamePlaque, by number).
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))
local Archive = require(script.Parent.Archive)
local Members = require(script.Parent.Data.HallOfFame)
local Stage = require(script.Parent.Stage)
local Stance = require(script.Parent.Stance)
local C = Ui.color

local Fame = {}

local SCALE = 1.7 -- larger than life
local BALL = 1.6 -- before scaling

local function comma(n: number): string
	local s = tostring(math.floor(n))
	while true do
		local out, k = string.gsub(s, "^(%d+)(%d%d%d)", "%1,%2")
		s = out
		if k == 0 then
			return s
		end
	end
end

-- Two short lines: what they won, and what they're known for.
function Fame.lines(p: any): (string, string)
	local won, did = {}, {}
	local titles, awards, mvps = #(p.titles or {}), #(p.awards or {}), 0
	for _, a in p.awards or {} do
		mvps += if a.award == "Most Valuable Player" then 1 else 0
	end
	if titles > 0 then
		table.insert(won, if titles > 1 then `{titles}× CHAMPION` else "CHAMPION")
	end
	if mvps > 0 then
		table.insert(won, if mvps > 1 then `{mvps}× MVP` else "MVP")
	end
	if awards > 0 then
		table.insert(won, if awards > 1 then `{awards} AWARDS` else "1 AWARD")
	end
	local c = p.career or {}
	local all = { { c.pts or 0, "points" }, { c.ast or 0, "assists" }, { c.int or 0, "interceptions" }, { c.sv or 0, "saves" } }
	table.sort(all, function(a: any, b: any)
		return a[1] > b[1]
	end)
	for i = 1, 2 do
		if all[i][1] :: number > 0 then
			table.insert(did, `{comma(all[i][1] :: number)} {all[i][2]}`)
		end
	end
	if (c.seasons or 0) > 0 then
		table.insert(did, `{c.seasons} season{if c.seasons == 1 then "" else "s"}`)
	end
	return table.concat(won, "   "), table.concat(did, "   ")
end

local function plaque(part: BasePart, member: any, team: any?)
	local old = part:FindFirstChild("Plaque")
	if old then
		old:Destroy()
	end
	local gui = Ui.new("SurfaceGui", {
		Name = "Plaque",
		Face = Enum.NormalId.Back,
		SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
		CanvasSize = Vector2.new(560, 208),
		LightInfluence = 0,
		MaxDistance = 90,
	})
	local won, did = Fame.lines(Archive.find(member.id, member.name) or {})
	local back = if team then Util.block(team) else C.accent
	Ui.box(gui, 0, 0, 560, 208, C.dark)
	Ui.box(gui, 0, 0, 560, 56, back)
	Ui.text(gui, { Text = `HALL OF FAME CLASS {member.class}`, X = 20, Y = 8, W = 330, Size = 40, Color = Util.ink(back), Fit = true })
	Ui.text(gui, { Text = if team then string.upper(team.Name) else "", X = 350, Y = 12, W = 190, H = 34, Size = 30, Align = "Right", Color = Util.ink(back), Fit = true })
	Ui.text(gui, { Text = member.name, X = 20, Y = 60, W = 520, Size = 66, Color = C.white, Fit = true })
	Ui.text(gui, { Text = won, X = 20, Y = 126, W = 520, Size = 38, Color = C.accent, Fit = true })
	Ui.text(gui, { Text = did, X = 20, Y = 166, W = 520, Size = 34, Color = C.quiet, Weight = "medium", Fit = true })
	gui.Parent = part
end

-- The league's ball at the end of their right arm, part of the statue from then on.
local function giveBall(model: Model)
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	local hand = (model:FindFirstChild("RightHand") or model:FindFirstChild("Right Arm")) :: BasePart?
	if not root or not hand then
		return
	end
	local ball = Instance.new("Part")
	ball.Name = "Ball"
	ball.Shape = Enum.PartType.Ball
	ball.Size = Vector3.new(BALL, BALL, BALL)
	ball.Color = Color3.fromRGB(251, 227, 12)
	ball.Material = Enum.Material.SmoothPlastic
	ball.CanCollide, ball.CanTouch, ball.CanQuery, ball.Massless = false, false, false, true
	local at = hand.CFrame * CFrame.new(0, -hand.Size.Y / 2, 0)
	ball.CFrame = CFrame.new(at.Position - at.UpVector * BALL * 0.36 + Vector3.yAxis * BALL * 0.16)
	local weld = Instance.new("Weld")
	weld.Name = "Pose"
	weld.Part0, weld.Part1 = root, ball
	weld.C0 = root.CFrame:ToObjectSpace(ball.CFrame)
	weld.Parent = ball
	ball.Parent = model
end

local function statue(spot: BasePart, member: any, team: any?, body: string): boolean
	-- A team with no jersey on file: their own clothes, like the statues in the first hall.
	local model = Stage.figure(member.id, if team and team.Home then team else nil, body, Stance.HOLD)
	if not model then
		return false
	end
	model.Name = "Statue"
	model:SetAttribute("UserId", member.id)
	giveBall(model)
	pcall(function()
		model:ScaleTo(SCALE)
	end)
	local humanoid = model:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.EvaluateStateMachine = false -- it never moves, so there's nothing to work out every frame
	end
	for _, d in model:GetDescendants() do
		if d:IsA("Camera") or d:IsA("Sound") or d:IsA("ParticleEmitter") then
			d:Destroy()
		end
	end
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	local feet: number = model:GetAttribute("Feet") or 3
	root.CFrame = spot.CFrame * CFrame.new(0, feet * SCALE, 0)
	model.Parent = spot.Parent
	return true
end

-- Yields until everyone is up. Roblox can refuse an avatar now and then, so the ones it did are tried again later.
function Fame.start(hall: Instance, teams: { [string]: any }, body: string)
	local spots, plaques = {}, {}
	for _, d in hall:GetDescendants() do
		local place = d:GetAttribute("Place")
		if place and d.Name == "FameSpot" then
			spots[place] = d
		elseif place and d.Name == "FamePlaque" then
			plaques[place] = d
		end
	end
	local left = {}
	for i, member in Members do
		if plaques[i] then
			plaque(plaques[i], member, teams[member.team])
		end
		if spots[i] then
			table.insert(left, i)
		end
	end
	for try = 1, 4 do
		local again = {}
		for _, i in left do
			local member = Members[i]
			if not statue(spots[i], member, teams[member.team], body) then
				table.insert(again, i)
			end
			task.wait(0.2)
		end
		left = again
		if #left == 0 then
			break
		end
		task.wait(20 * try)
	end
end

return Fame
