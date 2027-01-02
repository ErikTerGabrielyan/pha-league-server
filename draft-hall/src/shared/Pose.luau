--!strict
-- Posing a character's body by hand, on top of its own animations. Call from PreSimulation, on every client.
local Pose = {}

type Joint = { joint: any, from: BasePart, c0: CFrame, c1: CFrame }

-- Works for R6 and R15, and for both kinds of joint Roblox characters can have.
function Pose.joint(character: Model, partName: string, jointName: string): Joint?
	local limb = character:FindFirstChild(partName)
	local j: any = limb and limb:FindFirstChild(jointName)
	if not j then
		return nil
	end
	if j:IsA("Motor6D") then
		return if j.Part0 then { joint = j, from = j.Part0, c0 = j.C0, c1 = j.C1 } else nil
	elseif j:IsA("AnimationConstraint") and j.Attachment0 and j.Attachment1 then
		return { joint = j, from = j.Attachment0.Parent, c0 = j.Attachment0.CFrame, c1 = j.Attachment1.CFrame }
	end
	return nil
end

-- Turns a limb to face a way in the world, by weight: 0 leaves the animation alone.
function Pose.turn(j: Joint?, want: CFrame, weight: number)
	if j then
		local goal = (j.from.CFrame * j.c0).Rotation:Inverse() * want * j.c1.Rotation
		j.joint.Transform = j.joint.Transform:Lerp(goal, weight)
	end
end

local function pointing(way: Vector3, right: Vector3): CFrame
	local down = way.Unit
	return CFrame.fromMatrix(Vector3.zero, (right - down * right:Dot(down)).Unit, -down)
end

local JOINTS = {
	{ "Torso", "Right Shoulder" }, { "Torso", "Left Shoulder" }, { "HumanoidRootPart", "RootJoint" }, { "UpperTorso", "Waist" },
	{ "RightUpperArm", "RightShoulder" }, { "RightLowerArm", "RightElbow" }, { "RightHand", "RightWrist" },
	{ "LeftUpperArm", "LeftShoulder" }, { "LeftLowerArm", "LeftElbow" }, { "LeftHand", "LeftWrist" },
}

-- Points the arms (either can be nil) along directions in the world. right = the character's right.
function Pose.arms(model: Model, right: Vector3, rightWay: Vector3?, leftWay: Vector3?, weight: number)
	for _, side in { { rightWay, "Right" }, { leftWay, "Left" } } do
		local way, name = side[1] :: any, side[2] :: string
		if way then
			local aim = pointing(way, right)
			Pose.turn(Pose.joint(model, "Torso", name .. " Shoulder") or Pose.joint(model, name .. "UpperArm", name .. "Shoulder"), aim, weight)
			Pose.turn(Pose.joint(model, name .. "LowerArm", name .. "Elbow"), aim, weight)
			Pose.turn(Pose.joint(model, name .. "Hand", name .. "Wrist"), aim, weight)
		end
	end
end

-- A chain of joints from the root part, at rest: where the last part is, from the root.
local function rest(model: Model, chain: { { string } }): CFrame?
	local at = CFrame.identity
	for _, x in chain do
		local j = Pose.joint(model, x[1], x[2])
		if not j then
			return nil
		end
		at = at * j.c0 * j.c1:Inverse()
	end
	return at
end

-- How big somebody is standing still, in studs from the middle of their root part. Roblox avatars come in very different
-- sizes, and this doesn't move with their animations.
-- head: the top of it. deep: from the middle of the head to the face. shoulder: how high, and wide: how far out. arm: how long.
-- thick: from the middle of the hand to its front. off: how far the middle of the arm is from the shoulder joint, sideways.
function Pose.build(model: Model): { head: number, deep: number, shoulder: number, wide: number, arm: number, off: number, thick: number }
	local b = { head = 2.1, deep = 0.6, shoulder = 0.5, wide = 1, arm = 1.5, off = 0.5, thick = 0.5 } -- an R6 body
	local head = model:FindFirstChild("Head") :: BasePart?
	local r15 = model:FindFirstChild("UpperTorso") ~= nil
	local torso = if r15 then { { "LowerTorso", "Root" }, { "UpperTorso", "Waist" } } else { { "HumanoidRootPart", "RootJoint" } }
	local neck = table.clone(torso)
	table.insert(neck, if r15 then { "Head", "Neck" } else { "Torso", "Neck" })
	local at = rest(model, neck)
	if head and at then
		b.head, b.deep = at.Y + head.Size.Y / 2, head.Size.Z / 2
	end
	local trunk = rest(model, torso)
	local s = Pose.joint(model, "RightUpperArm", "RightShoulder") or Pose.joint(model, "Torso", "Right Shoulder")
	if trunk and s then
		local from = (trunk * s.c0).Position
		b.shoulder, b.wide, b.off = from.Y, math.abs(from.X), math.abs(s.c1.X)
		local elbow, wrist = Pose.joint(model, "RightLowerArm", "RightElbow"), Pose.joint(model, "RightHand", "RightWrist")
		local hand, arm = model:FindFirstChild("RightHand") :: BasePart?, model:FindFirstChild("Right Arm") :: BasePart?
		if elbow and wrist and hand then
			b.arm = math.abs(s.c1.Y - elbow.c0.Y) + math.abs(elbow.c1.Y - wrist.c0.Y) + math.abs(wrist.c1.Y) + hand.Size.Y / 2
			b.thick = hand.Size.Z / 2
		elseif arm then
			b.arm = s.c1.Y + arm.Size.Y / 2
			b.thick = arm.Size.Z / 2
		end
	end
	return b
end

-- Hands the body back to the character's own animations.
function Pose.relax(model: Model?)
	if model and model.Parent then
		for _, x in JOINTS do
			local j = Pose.joint(model, x[1], x[2])
			if j then
				j.joint.Transform = CFrame.identity
			end
		end
	end
end

return Pose
