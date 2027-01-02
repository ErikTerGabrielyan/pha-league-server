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
			Ui.ball(root, (ctx.w - 200) / 2, 170, 200)
			Ui.text(root, { Text = "THE FIRST PICK", X = 18, Y = 400, W = ctx.w - 36, Size = 50, Align = "Center", Fit = true })
			Ui.text(root, { Text = "IS ON ITS WAY", X = 18, Y = 448, W = ctx.w - 36, Size = 50, Align = "Center", Fit = true })
		end
		local y = 72
		local round = 0
		for i = #picks, 1, -1 do
			local p = picks[i]
			local new = p.round ~= round
			if y + (if new then 44 else 0) + 76 > ctx.h then
				break
			end
			if new then
				round = p.round
				Ui.roundBar(root, 18, y, ctx.w - 36, 37, round, ctx.accent)
				y += 44
			end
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
