--!strict
-- Every pick of a round. Shown by itself when a round ends.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Round recap",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local d = ctx.draft
		-- The round of the latest pick.
		local latest: any = nil
		for _, p in d.picks do
			if not latest or p.overall > latest.overall then
				latest = p
			end
		end
		if not latest then
			Ui.text(root, { Text = "NO PICKS YET", X = 0, Y = ctx.h / 2 - 80, W = ctx.w, Size = 150, Align = "Center" })
			return nil
		end
		local picks = {}
		for _, p in d.picks do
			if p.round == latest.round then
				table.insert(picks, p)
			end
		end
		local of = 0
		for _, s in d.slots do
			if s.round == latest.round and not s.skipped then
				of += 1
			end
		end
		Ui.heading(root, 40, 14, ctx.w - 80, if #picks >= of then `ROUND {latest.round} IS COMPLETE` else `ROUND {latest.round} SO FAR`, `{#picks} of {of} picks`, ctx.accent)
		local cols = math.clamp(math.ceil(#picks / 2), 1, 6)
		if #picks <= 3 then
			cols = #picks
		end
		local rows = math.ceil(#picks / cols)
		local gap = 14
		local cw = math.min((ctx.w - 80 + gap) / cols - gap, 430)
		local ch = math.min((ctx.h - 90 + gap) / rows - gap, 220)
		local y0 = if rows == 1 then 74 + (ctx.h - 90 - ch) / 2 else 74
		for i, p in picks do
			if i > cols * rows then
				break
			end
			local team = ctx.rosters[p.team].team
			local color = Util.block(team)
			local ink = Util.ink(color)
			local card = Ui.box(root, 40 + ((i - 1) % cols) * (cw + gap), y0 + ((i - 1) // cols) * (ch + gap), cw, ch, C.panel)
			card.ClipsDescendants = true
			local top = math.floor(ch * 0.3)
			Ui.box(card, 0, 0, cw, top, color)
			Ui.text(card, { Text = tostring(p.overall), X = 14, Y = 0, W = 60, H = top, Size = top * 0.8, Color = ink, Fit = true })
			Ui.text(card, { Text = string.upper(team.Nick), X = 78, Y = 0, W = cw - 92, H = top, Size = top * 0.66, Align = "Right", Color = ink, Fit = true })
			local face = math.min(ch - top, cw * 0.38)
			Ui.head(card, 0, ch - face, face, p.id)
			local x = face + 14
			local y = top + (ch - top) * 0.08
			Ui.text(card, { Text = p.name, X = x, Y = y, W = cw - x - 10, H = (ch - top) * 0.44, Size = 52, Fit = true })
			Ui.text(card, { Text = if p.stars then `{Util.stars(p.stars)}★` else "Not rated", X = x, Y = y + (ch - top) * 0.44, W = cw - x - 10, H = (ch - top) * 0.4, Size = 36, Color = C.muted, Weight = "medium", Fit = true })
		end
		return nil
	end,
}
