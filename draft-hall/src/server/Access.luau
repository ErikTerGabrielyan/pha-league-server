--!strict
-- Works out who may use which controls, from Config.Access. Checked on the server for every action.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local ServerScriptService = game:GetService("ServerScriptService")

local Util = require(ReplicatedStorage:WaitForChild("DraftHall"):WaitForChild("Util"))

local Access = {}

export type Role = "admin" | "host" | "viewer"

local roles: { [Player]: Role } = {}
local ranks: { [Player]: number } = {}
local levels: { [Player]: { level: number, at: number } } = {}

-- Their rank in the league's Roblox group. nil if Roblox didn't answer.
function Access.rank(player: Player, config: any): number?
	if not ranks[player] and config.Access.GroupId then
		local ok, rank = Util.load(player, "GetRankInGroup", config.Access.GroupId)
		if ok and player.Parent then
			ranks[player] = rank
		end
		return if ok then rank else nil
	end
	return ranks[player]
end

-- Their level in the admin commands, from the plugin inside Adonis. 0 while it's loading, or if it isn't there.
local function commandLevel(player: Player): number
	local kept = levels[player]
	if kept and os.clock() - kept.at < 5 then
		return kept.level
	end
	local ask = ServerScriptService:FindFirstChild("DraftHallCommands")
	if not ask then
		return 0
	end
	local ok, level = pcall(function()
		return (ask :: BindableFunction):Invoke(player)
	end)
	level = if ok and type(level) == "number" then level else 0
	if player.Parent then
		levels[player] = { level = level, at = os.clock() }
	end
	return level
end

local function ownRole(player: Player, config: any): Role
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
			local rank = Access.rank(player, config)
			settled = rank ~= nil -- if Roblox didn't answer, ask again next time
			if rank and rules.AdminRank and rank >= rules.AdminRank then
				role = "admin"
			elseif rank and rules.HostRank and rank >= rules.HostRank then
				role = "host"
			end
		end
	end
	if settled then
		roles[player] = role
	end
	return role
end

function Access.role(player: Player, config: any): Role
	local role = ownRole(player, config)
	local needed = config.Access.CommandLevel
	if role ~= "admin" and needed and commandLevel(player) >= needed then
		return "admin"
	end
	return role
end

-- League staff, for the door.
function Access.staff(player: Player, config: any): boolean
	local needed = config.Doors.StaffRank
	return needed ~= nil and (Access.rank(player, config) or 0) >= needed
end

function Access.forget(player: Player)
	roles[player], ranks[player], levels[player] = nil, nil, nil
end

return Access
