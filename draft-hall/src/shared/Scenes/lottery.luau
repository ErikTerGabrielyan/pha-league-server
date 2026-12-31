--!strict
-- The draft lottery: every place in the order is turned over from last to first. The server only sends a place once
-- it's been turned over, so nobody can read ahead.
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
		local placed, latest = {}, nil
		for _, s in l.shown do
			placed[s.place] = s.team
			if not latest or s.place < latest then
				latest = s.place
			end
		end
		local left = l.total - #l.shown
		Ui.heading(root, 40, 14, ctx.w - 80, "DRAFT LOTTERY", if left == 0 then "THE ORDER IS SET" elseif left == l.total then "HERE WE GO" else `{left} STILL TO COME`, ctx.accent)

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
				local bright = Util.bright(team)
				Ui.fade(card, 0, 0, cw, ch, Util.color(team.Primary), C.panel, 90)
				Ui.box(card, 0, 0, cw, 8, bright)
				local size = math.min(cw * 0.6, ch * 0.42)
				Ui.crest(card, (cw - size) / 2, ch * 0.24, size, team)
				Ui.text(card, { Text = string.upper(team.City), X = 8, Y = ch * 0.7, W = cw - 16, Size = math.min(30, ch * 0.08), Align = "Center", Weight = "medium", Fit = true })
				Ui.text(card, { Text = string.upper(team.Nick), X = 8, Y = ch * 0.77, W = cw - 16, Size = math.min(54, ch * 0.15), Align = "Center", Fit = true })
				if place == latest then
					Ui.new("UIStroke", { Color = ctx.accent, Thickness = 4 }, card)
				end
			else
				Ui.text(card, { Text = "?", X = 0, Y = ch * 0.2, W = cw, H = ch * 0.6, Size = math.min(cw, ch) * 0.7, Align = "Center", Color = C.light })
			end
			Ui.text(card, { Text = tostring(place), X = 0, Y = ch * 0.04, W = cw, H = ch * 0.18, Size = ch * 0.18, Align = "Center", Color = if team then C.text else ctx.accent })
		end

		-- Who is still in it, and their chance at the first pick when the lottery started.
		if left > 0 then
			local out = {}
			for _, code in placed do
				out[code] = true
			end
			local y = ctx.h - 78
			Ui.text(root, { Text = "STILL IN IT", X = 40, Y = y, W = 170, H = 64, Size = 36, Color = ctx.accent, Fit = true })
			local w = (ctx.w - 260) / #l.odds
			for i, o in l.odds do
				local gone = out[o.team]
				local team = ctx.rosters[o.team].team
				local x = 220 + (i - 1) * w
				if not gone then
					Ui.crest(root, x, y + 6, 52, team)
					Ui.text(root, { Text = `{o.percent}%`, X = x + 62, Y = y, W = w - 66, H = 64, Size = 40, Weight = "medium", Fit = true })
				end
			end
		end
		return nil
	end,
}
