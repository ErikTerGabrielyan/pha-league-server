--!strict
-- The full-screen player card used by the pick reveal and the prospect spotlight: avatar, stars, all-time stats with
-- league ranks, honors and season history.
local Hero = require(script.Parent.Hero)
local Ui = require(script.Parent.Ui)
local Util = require(script.Parent.Util)
local C = Ui.color

local PlayerCard = {}

-- Trophies first, then awards by how many times they were won.
function PlayerCard.honors(profile: any): { string }
	local out = {}
	local function add(n: number, text: string)
		if n > 0 then
			table.insert(out, if n > 1 then `{n}× {text}` else text)
		end
	end
	if profile.hof then
		table.insert(out, "HALL OF FAME")
	end
	add(#(profile.titles or {}), "CHAMPION")
	local counts, names = {}, {}
	for _, a in profile.awards or {} do
		local name = string.upper(a.award)
		if not counts[name] then
			table.insert(names, name)
		end
		counts[name] = (counts[name] or 0) + 1
	end
	local first = "MOST VALUABLE PLAYER"
	table.sort(names, function(a, b)
		if (a == first) ~= (b == first) then
			return a == first
		end
		return if counts[a] ~= counts[b] then counts[a] > counts[b] else a < b
	end)
	if counts[first] then
		add(counts[first], first)
		table.remove(names, 1)
	end
	add(#(profile.finalsMvp or {}), "FINALS MVP")
	add(profile.allStar or 0, "ALL-STAR")
	for _, name in names do
		add(counts[name], name)
	end
	return out
end

function PlayerCard.isKeeper(career: any): boolean
	return (career.sv or 0) > (career.pts or 0)
end

-- { label, value, rank } for the four headline numbers. Goalkeepers lead with saves.
function PlayerCard.stats(profile: any): { any }
	local c, ranks = profile.career or {}, profile.ranks or {}
	local keys = if PlayerCard.isKeeper(c)
		then { { "sv", "SAVES" }, { "ast", "ASSISTS" }, { "int", "INTERCEPTIONS" }, { "pts", "POINTS" } }
		else { { "pts", "POINTS" }, { "ast", "ASSISTS" }, { "tka", "TAKEAWAYS" }, { "int", "INTERCEPTIONS" } }
	local out = {}
	for _, k in keys do
		table.insert(out, { label = k[2], value = c[k[1]] or 0, rank = ranks[k[1]] })
	end
	return out
end

-- Returns a function that keeps the card moving; call it every frame with how far the numbers have counted up, 0 to 1.
function PlayerCard.build(root: Frame, w: number, h: number, player: any, team: any?, kicker: string, line: string, accent: Color3): (number) -> ()
	local profile = player.profile or {}
	local career = profile.career or { seasons = 0 }
	local tint = if team then Util.block(team) else C.light

	-- Left: the player's real avatar in front of the team's color.
	Ui.box(root, 0, 0, 470, h, tint)
	if team then
		Ui.crest(root, 24, 24, 92, team, tint)
	end
	local picture = Ui.avatar(root, 235 - h * 0.49, h * 0.04, h * 0.98, player.id)
	local hero = Hero.over(picture, root, 0, h * 0.03, 470, h * 0.97, player.id, if team then team.Code else "")

	-- Right: who they are.
	local x, rw = 502, w - 502 - 34
	Ui.tag(root, x, 12, if #kicker > 24 then 500 else 330, 40, kicker, accent)
	Ui.text(root, { Text = line, X = x, Y = 54, W = rw, Size = 36, Fit = true })
	Ui.text(root, { Text = player.name, X = x, Y = 84, W = rw, Size = 132, Fit = true })
	Ui.stars(root, x, 212, 34, player.stars)
	local plays = Util.position({ position = player.position, plays = profile.plays })
	local seasons = career.seasons or 0
	local from = {}
	for i, code in profile.teams or {} do
		if i <= 6 then
			table.insert(from, code)
		end
	end
	Ui.text(root, {
		Text = if seasons == 0 then `{plays}, first FBL season` else `{plays}, {seasons} season{if seasons == 1 then "" else "s"} ({table.concat(from, ", ")})`,
		X = x + 270, Y = 212, W = rw - 270, Size = 34, Color = C.muted, Weight = "medium", Align = "Right", Fit = true,
	})

	-- All-time numbers.
	local tiles = PlayerCard.stats(profile)
	local gap, tw = 10, (rw - 30) / 4
	local numbers = {}
	for i, s in tiles do
		local t = Ui.box(root, x + (i - 1) * (tw + gap), 256, tw, 106, if i == 1 then accent else C.panel)
		local ink = if i == 1 then Util.ink(accent) else C.text
		Ui.box(t, 0, 0, tw, 4, C.text)
		local value = Ui.text(t, { Text = Util.commas(s.value), X = 14, Y = 6, W = tw - 28, Size = 68, Color = ink })
		Ui.text(t, { Text = s.label, X = 14, Y = 70, W = tw - 28, Size = 26, Color = if i == 1 then ink else C.muted })
		if s.rank and s.rank <= 100 then
			Ui.text(t, { Text = `#{s.rank} ever`, X = 14, Y = 12, W = tw - 28, Size = 24, Color = ink, Align = "Right" })
		end
		numbers[i] = { label = value, value = s.value }
	end

	-- Below: honors on the left, last seasons on the right.
	local y = 376
	local honors = PlayerCard.honors(profile)
	local half = (rw - 24) / 2
	local rowsFit = math.max(1, (h - y - 10) // 28)
	if #honors == 0 then
		Ui.text(root, { Text = if seasons == 0 then "New to the league" else "Still chasing a first award", X = x, Y = y, W = half, Size = 28, Color = C.muted, Weight = "medium", Fit = true })
	end
	for i, text in honors do
		if i > rowsFit then
			break
		end
		if i == rowsFit and #honors > rowsFit then
			text = `+{#honors - rowsFit + 1} MORE AWARDS`
		end
		Ui.box(root, x, y + (i - 1) * 28 + 9, 10, 10, if i == 1 then C.bad else C.muted)
		Ui.text(root, { Text = text, X = x + 20, Y = y + (i - 1) * 28, W = half - 20, Size = 28, Fit = true, Weight = if i == 1 then "bold" else "medium" })
	end
	local keeper = PlayerCard.isKeeper(career)
	local columns = if keeper then { "gp", "sv", "ga" } else { "gp", "pts", "ast", "tka", "int" }
	local hx, cw = x + half + 24, 56
	local rows = profile.rows or {}
	if #rows > 0 then
		for c, key in columns do
			Ui.text(root, { Text = string.upper(key), X = hx + 130 + (c - 1) * cw, Y = y - 2, W = cw, Size = 24, Color = C.muted, Align = "Right", Weight = "medium" })
		end
		for i, r in rows do
			if i > rowsFit - 1 then
				break
			end
			local ry = y + i * 27
			Ui.rule(root, hx, ry - 1, rw - half - 24, if i == 1 then C.text else nil)
			Ui.text(root, { Text = r.label, X = hx, Y = ry, W = 60, Size = 27, Color = C.muted, Weight = "medium" })
			Ui.text(root, { Text = r.t, X = hx + 62, Y = ry, W = 70, Size = 27 })
			for c, key in columns do
				Ui.text(root, { Text = Util.commas(r[key] or 0), X = hx + 130 + (c - 1) * cw, Y = ry, W = cw, Size = 27, Align = "Right", Weight = "medium" })
			end
		end
	end

	return function(progress: number)
		hero()
		for _, n in numbers do
			n.label.Text = Util.commas(n.value * progress)
		end
	end
end

return PlayerCard
