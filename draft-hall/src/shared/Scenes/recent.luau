--!strict
-- Side screen: the latest picks.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Latest picks",
	For = "side",
	Build = function(root: Frame, ctx: any): any
		Ui.sideHeading(root, ctx.w, "LATEST PICKS", ctx.accent)
		local picks = ctx.draft.picks
		if #picks == 0 then
			Ui.text(root, { Text = "The first pick is on its way.", X = 18, Y = 80, W = ctx.w - 36, Size = 32, Color = C.muted, Weight = "medium", Fit = true })
		end
		local y = 74
		for i = #picks, 1, -1 do
			if y + 76 > ctx.h then
				break
			end
			local p = picks[i]
			local team = ctx.rosters[p.team].team
			local row = Ui.box(root, 18, y, ctx.w - 36, 74, C.panel)
			Ui.head(row, 0, 0, 74, p.id, Util.block(team))
			Ui.text(row, { Text = p.name, X = 82, Y = 6, W = ctx.w - 36 - 92, Size = 38, Fit = true })
			Ui.text(row, { Text = `{string.lower(Util.ordinal(p.overall))}, {team.Name}`, X = 82, Y = 41, W = ctx.w - 36 - 92, Size = 28, Color = Util.deep(team), Weight = "medium", Fit = true })
			y += 81
		end
		return nil
	end,
}
