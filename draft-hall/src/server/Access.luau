--!strict
-- Works out who may use which controls, from Config.Access. Checked on the server for every action.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Util = require(ReplicatedStorage:WaitForChild("DraftHall"):WaitForChild("Util"))

local Access = {}

export type Role = "admin" | "host" | "viewer"

local roles: { [Player]: Role } = {}

function Access.role(player: Player, config: any): Role
	local cached = roles[player]
	if cached then
		return cached
	end
	local rules = config.Access
	local role: Role = "viewer"
	local settled = true
	if
		table.find(rules.Admins, player.UserId)
		or (rules.StudioIsAdmin and RunService:IsStudio())
		or (rules.PlaceOwnerIsAdmin and game.CreatorType == Enum.CreatorType.User and game.CreatorId == player.UserId)
	then
		role = "admin"
	else
		if table.find(rules.Hosts, player.UserId) then
			role = "host"
		end
		if rules.GroupId and (rules.AdminRank or rules.HostRank) then
			local ok, rank = Util.load(player, "GetRankInGroup", rules.GroupId)
			settled = ok -- if Roblox didn't answer, ask again next time
			if ok and rules.AdminRank and rank >= rules.AdminRank then
				role = "admin"
			elseif ok and rules.HostRank and rank >= rules.HostRank then
				role = "host"
			end
		end
	end
	if settled then
		roles[player] = role
	end
	return role
end

function Access.forget(player: Player)
	roles[player] = nil
end

return Access
