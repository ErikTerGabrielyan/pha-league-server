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
