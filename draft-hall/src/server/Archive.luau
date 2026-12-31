--!strict
-- All-time stats, awards, titles and draft history for every FBL player, from the Data modules.
local HttpService = game:GetService("HttpService")
local Data = script.Parent.Data

local Archive = {}

local byId: { [string]: any } = {}
local byName: { [string]: any } = {}

for _, module in Data:GetChildren() do
	if string.match(module.Name, "^Players%d+$") then
		for _, p in HttpService:JSONDecode(require(module) :: any) do
			-- Season rows are stored as short lists to save space.
			for i, r in p.rows do
				p.rows[i] = { label = r[1], t = r[2], gp = r[3], pts = r[4], ast = r[5], tka = r[6], int = r[7], sv = r[8], ga = r[9] }
			end
			if p.id then
				byId[p.id] = p
			end
			byName[string.lower(p.name)] = p
			for _, old in p.aka or {} do
				byName[string.lower(old)] = byName[string.lower(old)] or p
			end
		end
	end
end

function Archive.rosters(): { [string]: { any } }
	return HttpService:JSONDecode(require(Data.Rosters) :: any)
end

function Archive.prospects(): { any }
	return HttpService:JSONDecode(require(Data.Prospects) :: any)
end

-- The ID always wins: names get reused by other accounts.
function Archive.find(id: string?, name: string?): any?
	if id and byId[id] then
		return byId[id]
	end
	local p = if name then byName[string.lower(name)] else nil
	if p and p.id and id and p.id ~= id then
		return nil
	end
	return p
end

-- The short version shown in lists.
function Archive.summary(id: string?, name: string?): any
	local p = Archive.find(id, name)
	if not p then
		return { rookie = true }
	end
	local c = p.career
	return {
		rookie = c.seasons == 0,
		seasons = c.seasons,
		pts = c.pts,
		ast = c.ast,
		tka = c.tka,
		int = c.int,
		sv = c.sv,
		plays = p.plays,
		keeper = c.sv > 0 and c.sv > c.pts,
		awards = #(p.awards or {}),
		titles = #(p.titles or {}),
	}
end

return Archive
