--!strict
-- Who belongs to which team. Works from the same roster list on the server and on every client.
local Who = {}

-- True if this person makes the team's picks: its owner, or its coaches if Config allows them.
-- entry = { team, players }
function Who.runs(entry: any, userId: number, coachesCanPick: boolean): boolean
	if not entry then
		return false
	end
	if table.find(entry.team.Owners or {}, userId) then
		return true
	end
	local id = tostring(userId)
	for _, p in entry.players do
		if p.id == id then
			return p.role == "OWN" or (coachesCanPick and (p.role == "HC" or p.role == "AHC"))
		end
	end
	return false
end

-- The team this person runs, coaches or plays for.
function Who.teamOf(rosters: { [string]: any }, userId: number): string?
	local id = tostring(userId)
	for code, entry in rosters do
		for _, p in entry.players do
			if p.id == id then
				return code
			end
		end
	end
	for code, entry in rosters do
		if table.find(entry.team.Owners or {}, userId) then
			return code
		end
	end
	return nil
end

function Who.owner(entry: any): any?
	for _, p in entry.players do
		if p.role == "OWN" then
			return p
		end
	end
	-- An owner who isn't on the roster yet, as at the start of a season.
	local team = entry.team
	if team.LeagueOwner and team.OwnerName then
		return { id = tostring(team.LeagueOwner), name = team.OwnerName, role = "OWN" }
	end
	return nil
end

return Who
