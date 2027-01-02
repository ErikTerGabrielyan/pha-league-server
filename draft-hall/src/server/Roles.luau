--!strict
-- The player list: everyone in the server is put on their FBL team, with what they are on it (owner, coach, player).
-- It follows the rosters, so a drafted player moves to their new team the moment their name is out. Every server does this
-- for the people in it, also the ones that only show the draft.
local Players = game:GetService("Players")
local TeamsService = game:GetService("Teams")

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Util = require(Shared:WaitForChild("Util"))
local Who = require(Shared:WaitForChild("Who"))

local Roles = {}

local POOL, CROWD = "Free agents", "Crowd"
local TITLES: { [string]: string } = { OWN = "Owner", HC = "Head coach", AHC = "Coach" }

-- The closest brick color no other team in the list has. Roblox mixes up two teams with the same one.
local function freeColor(color: Color3): BrickColor
	local used: { [string]: boolean } = {}
	for _, t in TeamsService:GetChildren() do
		if t:IsA("Team") then
			used[t.TeamColor.Name] = true
		end
	end
	local first = BrickColor.new(color)
	if not used[first.Name] then
		return first
	end
	local best, distance = first, math.huge
	for i = 0, 127 do
		local b = BrickColor.palette(i)
		local d = (b.Color.R - color.R) ^ 2 + (b.Color.G - color.G) ^ 2 + (b.Color.B - color.B) ^ 2
		if d < distance and not used[b.Name] then
			best, distance = b, d
		end
	end
	return best
end

local function group(key: string, name: string, color: Color3): Team
	for _, t in TeamsService:GetChildren() do
		if t:GetAttribute("Key") == key then
			local found = t :: Team
			if found.Name ~= name then
				found.Name = name
			end
			return found
		end
	end
	local made = Instance.new("Team")
	made.Name = name
	made.TeamColor = freeColor(color)
	made.AutoAssignable = false
	made:SetAttribute("Key", key)
	made.Parent = TeamsService
	return made
end

-- What someone is on their team. entry = { team, players }
function Roles.title(entry: any, userId: number): string
	if entry then
		local id = tostring(userId)
		if table.find(entry.team.Owners or {}, userId) then
			return "Owner"
		end
		for _, p in entry.players do
			if p.id == id then
				return TITLES[p.role] or (if p.drafted then `Pick {p.drafted}` else "Player")
			end
		end
	end
	return ""
end

-- rosters: team code -> { team, players }. isProspect: can this user ID still be drafted?
function Roles.update(rosters: { [string]: any }, isProspect: (string) -> boolean)
	local wanted: { [string]: boolean } = {}
	for _, player in Players:GetPlayers() do
		local code = Who.teamOf(rosters, player.UserId)
		local entry = if code then rosters[code] else nil
		local key, name, color, title = CROWD, CROWD, Color3.fromRGB(163, 162, 165), "Fan"
		if code and entry then
			key, name, color = code, entry.team.Name, Util.block(entry.team)
			title = Roles.title(entry, player.UserId)
		elseif isProspect(tostring(player.UserId)) then
			key, name, color, title = POOL, POOL, Color3.fromRGB(251, 227, 12), "Free agent"
		end
		wanted[key] = true
		local team = group(key, name, color)
		if player.Team ~= team then
			player.Neutral = false
			player.Team = team
		end
		local stats = player:FindFirstChild("leaderstats")
		if not stats then
			stats = Instance.new("Folder");
			(stats :: Folder).Name = "leaderstats";
			(stats :: Folder).Parent = player
		end
		local role = (stats :: Instance):FindFirstChild("Role") :: StringValue?
		if not role then
			role = Instance.new("StringValue");
			(role :: StringValue).Name = "Role";
			(role :: StringValue).Parent = stats
		end
		(role :: StringValue).Value = title
	end
	-- No empty teams in the list.
	for _, t in TeamsService:GetChildren() do
		local key = t:GetAttribute("Key")
		if key and not wanted[key] then
			t:Destroy()
		end
	end
end

return Roles
