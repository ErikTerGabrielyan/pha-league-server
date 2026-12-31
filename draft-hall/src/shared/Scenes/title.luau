--!strict
-- The opening card, before anything starts.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Title card",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local w, h = ctx.w, ctx.h
		local s = ctx.screen
		Ui.fade(root, 0, 0, w, h, ctx.accent, C.bg, 90, 0.86, 1)
		local logo = Util.image(ctx.config.Event.Logo)
		local top = 20
		if logo ~= "" then
			Ui.image(root, w / 2 - 80, 14, 160, 160, logo)
			top = 168
		end
		local room = h - top - 150
		local size = math.min(room * 0.8, 260)
		Ui.text(root, { Text = string.upper(s.title), X = 60, Y = top, W = w - 120, Size = size, Align = "Center", Color = ctx.accent, Fit = true })
		Ui.text(root, { Text = string.upper(s.subtitle), X = 60, Y = top + size - 6, W = w - 120, Size = 60, Align = "Center", Weight = "medium", Fit = true })
		-- Everyone taking part.
		local n = #ctx.draft.order
		if n > 0 then
			local size2 = math.min(100, (w - 160) / n - 18)
			local step = size2 + math.min(60, (w - 160 - n * size2) / math.max(n, 1))
			local x = w / 2 - (n * step - (step - size2)) / 2
			for i, code in ctx.draft.order do
				Ui.crest(root, x + (i - 1) * step, h - size2 - 26, size2, ctx.rosters[code].team)
			end
		end
		return nil
	end,
}
