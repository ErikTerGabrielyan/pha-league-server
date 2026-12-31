--!strict
-- The opening card, before anything starts.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local C = Ui.color

return {
	Title = "Title card",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local w, h = ctx.w, ctx.h
		local s = ctx.screen
		Ui.turf(root, w, h, Color3.fromRGB(46, 128, 58), Color3.fromRGB(55, 141, 66), 0.35)
		local band = 122
		Ui.box(root, 0, h - band, w, band, C.black)
		Ui.box(root, 0, h - band, w, 8, ctx.accent)
		Ui.ball(root, w / 2 - 70, 12, 140)
		Ui.text(root, { Text = string.upper(s.title), X = 60, Y = 140, W = w - 120, Size = 170, Align = "Center", Fit = true })
		Ui.tag(root, w / 2 - 260, 306, 520, 58, string.upper(s.subtitle), ctx.accent)
		-- Everyone taking part.
		local n = #ctx.draft.order
		if n > 0 then
			local size2 = math.min(86, (w - 160) / n - 18)
			local step = size2 + math.min(60, (w - 160 - n * size2) / math.max(n, 1))
			local x = w / 2 - (n * step - (step - size2)) / 2
			for i, code in ctx.draft.order do
				Ui.crest(root, x + (i - 1) * step, h - (band - 8 + size2) / 2, size2, ctx.rosters[code].team)
			end
		end
		return nil
	end,
}
