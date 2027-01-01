-- LiveCoverageCamera: tells the server which way this player's camera points, so goal replays can show it.
-- Put it in StarterPlayer > StarterPlayerScripts as a LocalScript named "LiveCoverageCamera". It goes with LiveCoverage.
-- It only reads the camera. It sends nothing unless a league game is being covered and this player is on a team.
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local RATE = 15 -- times a second

local me = Players.LocalPlayer
local look = RS:WaitForChild("LiveCoverageLook")
while true do
	task.wait(1 / RATE)
	local cam = workspace.CurrentCamera
	local root = me.Character and me.Character:FindFirstChild("HumanoidRootPart")
	local team = me.Team and me.Team.Name
	if cam and root and (team == "Home" or team == "Away") and look:GetAttribute("On") then
		look:FireServer(cam.CFrame.LookVector, cam.CFrame.Position - root.Position, cam.FieldOfView)
	end
end
