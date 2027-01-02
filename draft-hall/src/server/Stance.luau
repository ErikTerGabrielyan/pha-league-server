--!strict
-- Stands a freshly built avatar in a confident pose, like a photo: hands on hips, arms crossed, a fist in the air.
-- Works for R6 and R15 bodies of any shape, because it only turns the limbs around their own joints. The avatar becomes
-- one solid piece afterwards, so it can be moved by its root, or copied for the big screen.
local Stance = {}

type Side = { upper: Vector3, lower: Vector3, whole: Vector3, tuck: number? }
type Pose = { name: string, right: Side, left: Side, body: number, head: number, tilt: number }

local V = Vector3.new

-- Directions as seen by the avatar: X is out from the body on that arm's side, Y is up, Z is behind.
-- tuck pulls the shoulder in, in arm widths. upper and lower are for arms with elbows; whole is for R6, whose arms are one piece.
local HIP: Side = { upper = V(0.66, -0.7, 0.25), lower = V(-0.6, -0.76, -0.24), whole = V(0.42, -0.9, 0.12) }
local RAISED: Side = { upper = V(0.5, 0.84, -0.2), lower = V(-0.1, 0.98, -0.16), whole = V(0.3, 0.95, -0.1) }
local FLEX: Side = { upper = V(0.97, 0.14, -0.12), lower = V(-0.16, 0.97, -0.16), whole = V(0.72, 0.69, -0.1) }
local OPEN: Side = { upper = V(0.6, -0.78, -0.16), lower = V(0.62, 0.3, -0.72), whole = V(0.66, -0.55, -0.5) }
local COLLAR: Side = { upper = V(0.3, -0.88, -0.36), lower = V(-0.62, 0.66, -0.42), whole = V(-0.5, -0.1, -0.86) }
local UNDER: Side = { upper = V(-0.16, -0.93, -0.34), lower = V(-0.96, -0.04, -0.28), whole = V(-0.62, -0.5, -0.6), tuck = 0.35 }
local OVER: Side = { upper = V(-0.18, -0.76, -0.62), lower = V(-0.97, 0.06, -0.22), whole = V(-0.62, -0.36, -0.7), tuck = 0.5 }

-- body and head are how far they turn, tilt is how far the head leans, in degrees.
local POSES: { Pose } = {
	{ name = "crossed", right = UNDER, left = OVER, body = 14, head = -12, tilt = 3 },
	{ name = "hips", right = HIP, left = HIP, body = -12, head = 10, tilt = 0 },
	{ name = "fist", right = RAISED, left = HIP, body = 10, head = -6, tilt = -4 },
	{ name = "flex", right = FLEX, left = FLEX, body = -8, head = 14, tilt = 0 },
	{ name = "collar", right = COLLAR, left = COLLAR, body = 12, head = -8, tilt = 4 },
	{ name = "open", right = OPEN, left = OPEN, body = -8, head = 6, tilt = -3 },
}

-- For the statues upstairs: one arm out with the league's ball on the hand, like the ones in the first hall.
local BALL: Side = { upper = V(0.78, 0.1, -0.62), lower = V(0.5, 0.62, -0.6), whole = V(0.62, 0.3, -0.72) }
local HOLD: Pose = { name = "ball", right = BALL, left = HIP, body = -6, head = 4, tilt = 2 }
Stance.HOLD = 0

-- The same player always gets the same pose, in every server.
function Stance.of(id: string): number
	local n = 7
	for i = 1, #id do
		n = (n * 31 + string.byte(id, i)) % 1000003
	end
	return n % #POSES + 1
end

Stance.count = #POSES

-- A limb hanging along `way`, whose elbow or knee bends around `hinge`.
local function along(way: Vector3, hinge: Vector3): CFrame
	local down = way.Unit
	local x = (hinge - down * hinge:Dot(down)).Unit
	return CFrame.fromMatrix(Vector3.zero, x, -down)
end

-- Which way each body part should face, next to the root.
local function facing(pose: Pose): { [string]: CFrame }
	local out: { [string]: CFrame } = {}
	local body = CFrame.Angles(0, math.rad(pose.body), 0)
	out.LowerTorso, out.UpperTorso, out.Torso = CFrame.Angles(0, math.rad(pose.body * 0.6), 0), body, body
	out.Head = CFrame.Angles(0, math.rad(pose.body + pose.head), 0) * CFrame.Angles(math.rad(3), 0, math.rad(pose.tilt))
	for side, arm in { Right = pose.right, Left = pose.left } do
		local out1 = if side == "Right" then V(1, 1, 1) else V(-1, 1, 1)
		local upper, lower, whole = arm.upper * out1, arm.lower * out1, arm.whole * out1
		local hinge = upper:Cross(lower)
		out[side .. "UpperArm"] = body * along(upper, hinge)
		out[side .. "LowerArm"] = body * along(lower, hinge)
		out[side .. "Hand"] = out[side .. "LowerArm"]
		out[side .. " Arm"] = body * along(whole, Vector3.xAxis)
	end
	-- Feet apart, weight on both, toes slightly out.
	for side, s in { Right = 1, Left = -1 } do
		local leg = CFrame.Angles(0, math.rad(pose.body * 0.4 - s * 8), math.rad(s * 7))
		out[side .. "UpperLeg"], out[side .. "LowerLeg"], out[side .. " Leg"] = leg, leg, leg
		out[side .. "Foot"] = CFrame.Angles(0, math.rad(pose.body * 0.4 - s * 14), 0)
	end
	return out
end

type Link = { a: BasePart, b: BasePart, ca: CFrame, cb: CFrame, joint: Instance, body: boolean }

-- Everything that holds two parts together, for both kinds of joint Roblox avatars can have.
local function links(model: Model): { Link }
	local list: { Link } = {}
	for _, d: any in model:GetDescendants() do
		if d:IsA("JointInstance") then
			if d.Part0 and d.Part1 then
				table.insert(list, { a = d.Part0, b = d.Part1, ca = d.C0, cb = d.C1, joint = d, body = d:IsA("Motor6D") })
			end
		elseif d:IsA("AnimationConstraint") or d:IsA("RigidConstraint") then
			local x, y = d.Attachment0, d.Attachment1
			if x and y and x.Parent and y.Parent then
				table.insert(list, { a = x.Parent, b = y.Parent, ca = x.CFrame, cb = y.CFrame, joint = d, body = d:IsA("AnimationConstraint") })
			end
		end
	end
	return list
end

-- Poses the avatar and makes it solid. Returns how far its feet are below its root. number is 1 to Stance.count, or Stance.HOLD.
function Stance.strike(model: Model, number: number): number
	local root = model:FindFirstChild("HumanoidRootPart") :: BasePart
	local humanoid = model:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.RequiresNeck = false -- the neck becomes solid too, and that would count as losing it
		humanoid.BreakJointsOnDeath = false
	end
	local pose = if number == Stance.HOLD then HOLD else POSES[(number - 1) % #POSES + 1]
	local face = facing(pose)
	local all = links(model)
	local placed: { [BasePart]: CFrame } = { [root] = root.CFrame }
	local order = { root }
	local i = 1
	while order[i] do -- outward from the root, joint by joint
		local from = order[i]
		i += 1
		for _, l in all do
			local to, near, far = l.b, l.ca, l.cb
			if l.b == from then
				to, near, far = l.a, l.cb, l.ca
			elseif l.a ~= from then
				continue
			end
			if placed[to] then
				continue
			end
			local at = placed[from] * near
			local want = l.body and face[to.Name]
			if want then
				local pivot, hold = at.Position, far.Position
				if string.find(to.Name, "Arm$") and not string.find(to.Name, "Lower") then
					-- Shoulders turn around the middle of the arm. The joint itself is on its inner edge, so a rolled arm would sink into the chest.
					pivot += placed[from].Rotation * Vector3.new(-hold.X, 0, -hold.Z)
					hold = Vector3.new(0, hold.Y, 0)
					local right = string.find(to.Name, "^Right") ~= nil
					local tuck = (if right then pose.right.tuck else pose.left.tuck) or 0
					pivot += placed[from].RightVector * (if right then -1 else 1) * tuck * to.Size.X
				end
				placed[to] = CFrame.new(pivot) * root.CFrame.Rotation * want * CFrame.new(-hold)
			else
				placed[to] = at * far:Inverse()
			end
			table.insert(order, to)
		end
	end
	for _, d in model:GetDescendants() do
		if d:IsA("Motor6D") or d:IsA("AnimationConstraint") or d:IsA("BallSocketConstraint") then
			d:Destroy()
		end
	end
	local lowest = 0
	for part, cf in placed do
		part.CFrame = cf
		if part ~= root and part.Parent == model then -- hats and hair stay on their own welds
			part.Anchored = false
			local weld = Instance.new("Weld")
			weld.Name = "Pose"
			weld.Part0, weld.Part1 = root, part
			weld.C0 = root.CFrame:ToObjectSpace(cf)
			weld.Parent = part
			if part.Transparency < 1 then
				local rel, half = weld.C0, part.Size / 2
				local reach = math.abs(rel.RightVector.Y) * half.X + math.abs(rel.UpVector.Y) * half.Y + math.abs(rel.LookVector.Y) * half.Z
				lowest = math.min(lowest, rel.Position.Y - reach)
			end
		end
	end
	return -lowest
end

return Stance
