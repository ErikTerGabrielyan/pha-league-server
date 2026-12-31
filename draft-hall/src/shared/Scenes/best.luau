--!strict
-- Side screen: top of the board.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local C = Ui.color

return {
	Title = "Best available",
	For = "side",
	Build = function(root: Frame, ctx: any): any
		Ui.heading(root, 18, 14, ctx.w - 36, "BEST AVAILABLE", nil, ctx.accent)
		for i, p in ctx.prospects do
			local y = 74 + (i - 1) * 73
			if y + 66 > ctx.h then
				break
			end
			local row = Ui.box(root, 18, y, ctx.w - 36, 66, C.panel)
			Ui.head(row, 8, 8, 50, p.id)
			Ui.text(row, { Text = p.name, X = 70, Y = 3, W = ctx.w - 36 - 80, Size = 36, Fit = true })
			Ui.stars(row, 70, 37, 23, p.stars, ctx.accent)
		end
		return nil
	end,
}
