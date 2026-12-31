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
		Ui.heading(root, 18, 14, ctx.w - 36, "LATEST PICKS", nil, ctx.accent)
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
			Ui.box(row, 0, 0, 5, 74, Util.bright(team))
			Ui.head(row, 14, 9, 56, p.id, Util.color(team.Primary))
			Ui.text(row, { Text = p.name, X = 82, Y = 6, W = ctx.w - 36 - 92, Size = 38, Fit = true })
			Ui.text(row, { Text = `{Util.ordinal(p.overall)}  ·  {string.upper(team.Nick)}{if p.byName then `  ·  {p.byName}` else ""}`, X = 82, Y = 41, W = ctx.w - 36 - 92, Size = 25, Color = Util.bright(team), Weight = "medium", Fit = true })
			y += 81
		end
		return nil
	end,
}
