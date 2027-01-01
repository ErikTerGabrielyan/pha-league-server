--!strict
-- What every team came away with. Shown by itself when the draft ends.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Draft recap",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local d = ctx.draft
		if #d.picks == 0 then
			Ui.text(root, { Text = "NO PICKS YET", X = 0, Y = ctx.h / 2 - 80, W = ctx.w, Size = 150, Align = "Center" })
			return nil
		end
		-- The two picks worth talking about: the highest rated player, and the one who lasted longest past where their
		-- rating would have put them.
		local rated = {}
		local byTeam: { [string]: { any } } = {}
		for _, p in d.picks do
			byTeam[p.team] = byTeam[p.team] or {}
			table.insert(byTeam[p.team], p)
			if p.stars then
				table.insert(rated, p)
			end
		end
		table.sort(rated, function(a, b)
			return if a.stars ~= b.stars then a.stars > b.stars else a.overall < b.overall
		end)
		local steal, gain = nil, 1
		for rank, p in rated do
			if rank > 1 and p.overall - rank > gain then -- the highest rated already has a callout
				steal, gain = p, p.overall - rank
			end
		end

		local head = 80
		local function callout(x: number, w: number, label: string, p: any)
			local team = ctx.rosters[p.team].team
			local box = Ui.box(root, x, 14, w, head - 18, C.panel)
			Ui.box(box, 0, 0, 70, head - 18, Util.block(team))
			Ui.head(box, 10, 6, 50, p.id, C.panel)
			Ui.tag(box, w - 246, 14, 232, 34, label, ctx.accent)
			Ui.text(box, { Text = `{p.name}, {team.Code}, {string.lower(Util.ordinal(p.overall))}`, X = 92, Y = 0, W = w - 350, H = head - 18, Size = 40, Fit = true })
		end
		local top = 0
		if rated[1] then
			local w = (ctx.w - 92) / 2
			callout(40, if steal then w else ctx.w - 80, "HIGHEST RATED", rated[1])
			if steal then
				callout(52 + w, w, "STEAL OF THE DRAFT", steal)
			end
			top = head
		end

		-- One card per team, in draft order. Teams that joined by trade come after.
		local codes = {}
		for _, code in d.order do
			table.insert(codes, code)
		end
		for code in byTeam do
			if not table.find(codes, code) then
				table.insert(codes, code)
			end
		end
		local cols = math.clamp(math.ceil(#codes / 2), 1, 6)
		local rows = math.ceil(#codes / cols)
		local gap = 12
		local cw = (ctx.w - 80 + gap) / cols - gap
		local ch = (ctx.h - top - 24 + gap) / rows - gap
		for i, code in codes do
			local team = ctx.rosters[code].team
			local deep = Util.deep(team)
			local x = 40 + ((i - 1) % cols) * (cw + gap)
			local y = top + 10 + ((i - 1) // cols) * (ch + gap)
			local card = Ui.box(root, x, y, cw, ch, C.panel)
			card.ClipsDescendants = true
			local color = Util.block(team)
			Ui.box(card, 0, 0, cw, 48, color)
			Ui.crest(card, 6, 6, 36, team, color)
			Ui.text(card, { Text = string.upper(team.Nick), X = 54, Y = 3, W = cw - 64, H = 42, Size = 38, Color = Util.ink(color), Fit = true })
			local mine = byTeam[code] or {}
			local rowH = 27
			local fit = math.max(1, (ch - 54) // rowH)
			for n, p in mine do
				local ry = 52 + (n - 1) * rowH
				if n == fit and #mine > fit then
					Ui.text(card, { Text = `+{#mine - fit + 1} more`, X = 14, Y = ry, W = cw - 28, Size = 24, Color = C.muted, Weight = "medium" })
					break
				end
				if n % 2 == 0 then
					Ui.box(card, 0, ry, cw, rowH, C.bg)
				end
				Ui.text(card, { Text = tostring(p.overall), X = 10, Y = ry, W = 34, Size = 24, H = 26, Color = deep, Align = "Center" })
				Ui.text(card, { Text = p.name, X = 50, Y = ry, W = cw - 118, H = 26, Size = 26, Weight = "medium", Fit = true })
				Ui.text(card, { Text = if p.stars then `{Util.stars(p.stars)}★` else "NR", X = cw - 66, Y = ry, W = 56, H = 26, Size = 24, Align = "Right", Color = if p.stars then C.text else C.muted })
			end
			if #mine == 0 then
				Ui.text(card, { Text = "No picks", X = 14, Y = 54, W = cw - 28, Size = 28, Color = C.muted, Weight = "medium" })
			end
		end
		return nil
	end,
}
