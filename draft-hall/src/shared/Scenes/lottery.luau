--!strict
-- The draft lottery: who is at the bowl, the order so far, and the chances of the teams still in it. The server only sends
-- a team once its banner is up, so nobody can read ahead.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Draft lottery",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local l = ctx.draft.lottery
		if not l then
			Ui.text(root, { Text = "DRAFT LOTTERY", X = 0, Y = ctx.h / 2 - 110, W = ctx.w, Size = 170, Align = "Center" })
			Ui.text(root, { Text = "COMING UP", X = 0, Y = ctx.h / 2 + 50, W = ctx.w, Size = 54, Align = "Center", Color = ctx.accent, Weight = "medium" })
			return nil
		end
		-- A banner is up: the whole screen is theirs.
		if l.step == "show" and l.team then
			local team = ctx.rosters[l.team].team
			local on = Util.onTeam(team)
			local color = Util.block(team)
			local ink = Util.ink(color)
			Ui.turf(root, ctx.w, ctx.h, color, color:Lerp(ink, 0.06), 0.8)
			Ui.crest(root, 90, ctx.h / 2 - 150, 300, team)
			Ui.text(root, { Text = if l.place == 1 then "THE FIRST PICK GOES TO" else `PICK {l.place} GOES TO`, X = 450, Y = ctx.h / 2 - 150, W = 880, Size = 60, Color = ink, Fit = true })
			Ui.text(root, { Text = string.upper(team.City), X = 450, Y = ctx.h / 2 - 82, W = 880, Size = 76, Color = ink, Fit = true })
			Ui.text(root, { Text = string.upper(team.Nick), X = 450, Y = ctx.h / 2 - 20, W = 880, Size = 200, Color = on, Fit = true })
			return nil
		end
		local placed, latest = {}, nil
		for _, s in l.shown do
			placed[s.place] = s.team
			latest = s.place
		end
		local left = l.total - #l.shown
		Ui.heading(root, 40, 14, ctx.w - 80, "DRAFT LOTTERY", "", ctx.accent)
		local news = if l.step == "done" then "THE ORDER IS SET"
			elseif l.step == "wait" then "WHO DRAWS NEXT?"
			elseif l.step == "open" then "OPENING THE BALL"
			elseif l.step == "lift" then "THEY'VE GOT ONE"
			elseif l.picker then string.upper(`{l.picker.name} {if l.step == "reach" then "is reaching in" else "is at the bowl"}`)
			else `{left} STILL TO COME`
		Ui.text(root, { Text = news, X = ctx.w - 860, Y = 8, W = 820, Size = 54, Align = "Right", Color = ctx.accent, Fit = true })

		-- The places. First pick is biggest once it's known.
		local cols = if l.total > 6 then math.ceil(l.total / 2) else l.total
		local rows = math.ceil(l.total / cols)
		local gap = 12
		local foot = if left > 0 then 96 else 14
		local cw = (ctx.w - 80 + gap) / cols - gap
		local ch = (ctx.h - 72 - foot + gap) / rows - gap
		for place = 1, l.total do
			local x = 40 + ((place - 1) % cols) * (cw + gap)
			local y = 72 + ((place - 1) // cols) * (ch + gap)
			local code = placed[place]
			local team = code and ctx.rosters[code].team
			local card = Ui.box(root, x, y, cw, ch, C.panel)
			card.ClipsDescendants = true
			if team then
				Ui.box(card, 0, 0, cw, ch * 0.69, Util.block(team))
				local size = math.min(cw * 0.6, ch * 0.42)
				Ui.crest(card, (cw - size) / 2, ch * 0.24, size, team)
				Ui.text(card, { Text = string.upper(team.City), X = 8, Y = ch * 0.7, W = cw - 16, Size = math.min(30, ch * 0.08), Align = "Center", Weight = "medium", Fit = true })
				Ui.text(card, { Text = string.upper(team.Nick), X = 8, Y = ch * 0.77, W = cw - 16, Size = math.min(54, ch * 0.15), Align = "Center", Fit = true })
				if place == latest then -- the newest one
					Ui.box(card, 0, 0, cw, ch * 0.22, ctx.accent)
				end
			else
				Ui.text(card, { Text = "?", X = 0, Y = ch * 0.2, W = cw, H = ch * 0.6, Size = math.min(cw, ch) * 0.7, Align = "Center", Color = C.light })
			end
			Ui.text(card, { Text = tostring(place), X = 0, Y = ch * 0.04, W = cw, H = ch * 0.18, Size = ch * 0.18, Align = "Center", Color = if not team then ctx.accent elseif place == latest then Util.ink(ctx.accent) else Util.ink(Util.block(team)) })
		end

		-- Who is still in it, and their chance of coming out next.
		if left > 0 then
			local y = ctx.h - 74
			Ui.box(root, 0, y - 8, ctx.w, 82, C.black)
			Ui.plate(root, 0, y - 8, 206, 82, ctx.accent)
			Ui.text(root, { Text = "NEXT BALL", X = 20, Y = y, W = 152, H = 64, Size = 36, Color = Util.ink(ctx.accent), Fit = true })
			local w = math.min(190, (ctx.w - 260) / math.max(#l.odds, 1))
			for i, o in l.odds do
				local x = 220 + (i - 1) * w
				Ui.crest(root, x, y + 6, 52, ctx.rosters[o.team].team)
				Ui.text(root, { Text = `{o.percent}%`, X = x + 60, Y = y, W = w - 64, H = 64, Size = 40, Fit = true })
			end
		end
		return nil
	end,
}
