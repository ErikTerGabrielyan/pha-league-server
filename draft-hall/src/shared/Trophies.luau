--!strict
-- The league's trophies. A player's page and the big screen show each award once: its trophy, how many, and which seasons.
-- Pictures are Roblox image IDs, pasted below. One that's still 0 shows the words without a picture.
local Ui = require(script.Parent.Ui)
local C = Ui.color

local Trophies = {}

export type Won = { award: string, short: string, n: number, seasons: { string }, note: string?, image: number }

-- Most important first: the big screen has room for three or four. { the award's name in the league's history, short name, image ID }
Trophies.List = {
	{ "Champion", "Champion", 0 },
	{ "Most Valuable Player", "MVP", 0 },
	{ "Finals MVP", "Finals MVP", 0 },
	{ "Hall of Fame", "Hall of Fame", 0 },
	{ "Owner of the Year", "Owner of the Year", 0 },
	{ "Offensive Player of the Year", "Offensive Player", 0 },
	{ "Defensive Player of the Year", "Defensive Player", 0 },
	{ "Goalkeeper of the Year", "Goalkeeper", 0 },
	{ "All-Star", "All-Star", 0 },
	{ "Rookie of the Year", "Rookie of the Year", 0 },
	{ "Mr. Do It All", "Mr. Do It All", 0 },
	{ "Most Improved Player", "Most Improved", 0 },
	{ "4th Man of the Year", "4th Man", 0 },
	{ "Calvitronic Award", "Calvitronic", 0 },
	{ "OddPegasus Award", "OddPegasus", 0 },
	{ "Goodest Official", "Goodest Official", 0 },
} :: { { any } }

-- What somebody has won, most important first. Seasons run from the oldest to the newest.
function Trophies.won(profile: any): { Won }
	local by: { [string]: any }, out: { any } = {}, {}
	-- The league server names each season it sends. Without that it's S and the number.
	local labels = {}
	for _, r in profile.rows or {} do
		if r.s then
			labels[r.s] = r.label
		end
	end
	local function entry(award: string): any
		if not by[award] then
			local w = { award = award, short = award, n = 0, years = {}, seasons = {}, place = #Trophies.List + 1, image = 0 }
			for i, t in Trophies.List do
				if t[1] == award then
					w.short, w.image, w.place = t[2], t[3], i
				end
			end
			by[award] = w
			table.insert(out, w)
		end
		return by[award]
	end
	local function add(award: string, s: number)
		local w = entry(award)
		w.n += 1
		table.insert(w.years, s)
	end
	for _, t in profile.titles or {} do
		add("Champion", t.s)
	end
	for _, s in profile.finalsMvp or {} do
		add("Finals MVP", s)
	end
	for _, a in profile.awards or {} do
		add(a.award, a.s)
	end
	for _, s in profile.allStars or {} do
		add("All-Star", s)
	end
	if (profile.allStar or 0) > 0 then
		entry("All-Star").n = profile.allStar -- the history that ships with the hall only has how many
	end
	if profile.hof then
		local w = entry("Hall of Fame")
		w.n, w.note = 1, if profile.hof == true then nil else `Class {profile.hof}`
	end
	for _, w in out do
		table.sort(w.years)
		for _, s in w.years do
			table.insert(w.seasons, labels[s] or `S{s}`)
		end
	end
	table.sort(out, function(a, b)
		return if a.place ~= b.place then a.place < b.place else a.award < b.award
	end)
	return out
end

-- One trophy with its name and seasons beside it, h tall.
function Trophies.tile(parent: Instance, x: number, y: number, w: number, h: number, won: Won)
	local left = 0
	if won.image ~= 0 then
		Ui.image(parent, x, y, h, h, `rbxassetid://{won.image}`).Name = "Trophy"
		left = h + 6
	end
	local when = won.note or table.concat(won.seasons, ", ")
	local big = math.floor(h * 0.48)
	local top = if when == "" then (h - big) / 2 else h * 0.06
	Ui.text(parent, { Text = if won.n > 1 then `{won.n}× {won.short}` else won.short, X = x + left, Y = y + top, W = w - left, Size = big, Fit = true })
	if when ~= "" then
		-- A long list of seasons would be too small to read, so it says how recent the last one is.
		local long = #won.seasons > 5
		Ui.text(parent, { Text = if long then `Last in {won.seasons[#won.seasons]}` else when, X = x + left, Y = y + h * 0.54, W = w - left, Size = math.floor(h * 0.38), Color = C.muted, Weight = "medium", Fit = true })
	end
end

return Trophies
