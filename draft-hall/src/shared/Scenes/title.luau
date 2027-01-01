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
		local band = 132
		Ui.box(root, 0, h - band, w, band, C.dark)
		Ui.ball(root, 70, 54, 250)
		Ui.text(root, { Text = string.upper(s.title), X = 370, Y = 44, W = w - 440, Size = 200, Fit = true })
		Ui.box(root, 370, 250, w - 440, 8, ctx.accent)
		Ui.text(root, { Text = string.upper(s.subtitle), X = 370, Y = 268, W = w - 440, Size = 64, Color = C.muted, Weight = "medium", Fit = true })
		-- Everyone taking part.
		local n = #ctx.draft.order
		if n > 0 then
			local size2 = math.min(86, (w - 160) / n - 18)
			local step = size2 + math.min(60, (w - 160 - n * size2) / math.max(n, 1))
			local x = w / 2 - (n * step - (step - size2)) / 2
			for i, code in ctx.draft.order do
				Ui.crest(root, x + (i - 1) * step, h - (band + size2) / 2, size2, ctx.rosters[code].team, C.dark)
			end
		end
		return nil
	end,
}
