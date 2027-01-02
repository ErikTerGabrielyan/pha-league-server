--!strict
-- Side screen: who in the crowd has called the most picks.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local C = Ui.color

return {
	Title = "Top callers",
	For = "side",
	Calls = true, -- drawn again when the crowd's calls change
	Build = function(root: Frame, ctx: any): any
		Ui.sideHeading(root, ctx.w, "TOP CALLERS", ctx.accent)
		local best = ctx.calls().best
		if #best == 0 then
			Ui.text(root, { Text = "Nobody has called a pick yet.", X = 18, Y = 84, W = ctx.w - 36, Size = 34, Weight = "medium", Fit = true })
			Ui.text(root, { Text = "Open Scouting, choose a player and press Call this pick before the team picks.", X = 18, Y = 130, W = ctx.w - 36, H = 160, Size = 32, Color = C.muted, Weight = "medium", Wrap = true })
			return nil
		end
		for i, s in best do
			local y = 74 + (i - 1) * 73
			if y + 66 > ctx.h then
				break
			end
			local row = Ui.box(root, 18, y, ctx.w - 36, 66, C.panel)
			Ui.text(row, { Text = tostring(i), X = 4, Y = 0, W = 40, H = 66, Size = 40, Align = "Center", Fit = true })
			Ui.head(row, 48, 8, 50, s.id)
			Ui.text(row, { Text = s.name, X = 108, Y = 0, W = ctx.w - 36 - 176, H = 66, Size = 34, Fit = true })
			Ui.text(row, { Text = `{s.right}/{s.total}`, X = ctx.w - 36 - 74, Y = 0, W = 64, H = 66, Size = 36, Align = "Right", Color = C.muted, Fit = true })
		end
		return nil
	end,
}
