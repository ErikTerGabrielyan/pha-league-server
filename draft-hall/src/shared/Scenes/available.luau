--!strict
-- The best players still on the board.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Best available",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		Ui.heading(root, 40, 14, ctx.w - 80, "BEST AVAILABLE", `{#ctx.prospects} on the board`, ctx.accent)
		local rows = math.max(1, (ctx.h - 84) // 82)
		local cw = (ctx.w - 80 - 20) / 2
		for i, p in ctx.prospects do
			if i > rows * 2 then
				break
			end
			local x = 40 + ((i - 1) // rows) * (cw + 20)
			local y = 70 + ((i - 1) % rows) * 82
			local row = Ui.box(root, x, y, cw, 74, C.panel)
			local place = if i <= 3 then ctx.accent else C.light
			Ui.box(row, 0, 0, 62, 74, place)
			Ui.text(row, { Text = tostring(i), X = 6, Y = 0, W = 50, H = 74, Size = 48, Align = "Center", Color = Util.ink(place), Fit = true })
			Ui.head(row, 78, 7, 60, p.id)
			Ui.text(row, { Text = p.name, X = 150, Y = 2, W = 300, Size = 44, Fit = true })
			Ui.stars(row, 150, 42, 26, p.stars)
			local line = if p.rookie then "First FBL season" elseif p.keeper then `{Util.commas(p.sv)} saves` else `{Util.commas(p.pts)} points`
			Ui.text(row, { Text = line, X = cw - 230, Y = 4, W = 214, Size = 38, Align = "Right", Fit = true })
			local honors = {}
			if not p.rookie then
				table.insert(honors, `{p.seasons} season{if p.seasons == 1 then "" else "s"}`)
				if p.titles > 0 then
					table.insert(honors, `{p.titles} title{if p.titles == 1 then "" else "s"}`)
				end
				if p.awards > 0 then
					table.insert(honors, `{p.awards} award{if p.awards == 1 then "" else "s"}`)
				end
			end
			Ui.text(row, { Text = table.concat(honors, ", "), X = cw - 280, Y = 42, W = 264, Size = 26, Align = "Right", Color = C.muted, Weight = "medium", Fit = true })
		end
		return nil
	end,
}
