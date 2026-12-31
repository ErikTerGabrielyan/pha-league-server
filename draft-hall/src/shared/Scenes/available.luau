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
		Ui.heading(root, 40, 14, ctx.w - 80, "BEST AVAILABLE", `{#ctx.prospects} ON THE BOARD`, ctx.accent)
		local rows = math.max(1, (ctx.h - 84) // 82)
		local cw = (ctx.w - 80 - 20) / 2
		for i, p in ctx.prospects do
			if i > rows * 2 then
				break
			end
			local x = 40 + ((i - 1) // rows) * (cw + 20)
			local y = 70 + ((i - 1) % rows) * 82
			local row = Ui.box(root, x, y, cw, 74, C.panel)
			local place = if i <= 3 then ctx.accent else C.black
			Ui.plate(row, 0, 0, 72, 74, place)
			Ui.text(row, { Text = tostring(i), X = 4, Y = 0, W = 50, H = 74, Size = 48, Align = "Center", Color = Util.ink(place), Fit = true })
			Ui.head(row, 78, 7, 60, p.id)
			Ui.text(row, { Text = p.name, X = 150, Y = 2, W = 300, Size = 44, Fit = true })
			Ui.stars(row, 150, 42, 26, p.stars, ctx.accent)
			local line = if p.rookie then "FIRST FBL SEASON" elseif p.keeper then `{Util.commas(p.sv)} SAVES` else `{Util.commas(p.pts)} POINTS`
			Ui.text(row, { Text = line, X = cw - 230, Y = 4, W = 214, Size = 38, Align = "Right", Fit = true })
			local honors = {}
			if not p.rookie then
				table.insert(honors, `{p.seasons} SEASON{if p.seasons == 1 then "" else "S"}`)
				if p.titles > 0 then
					table.insert(honors, `{p.titles} TITLE{if p.titles == 1 then "" else "S"}`)
				end
				if p.awards > 0 then
					table.insert(honors, `{p.awards} AWARD{if p.awards == 1 then "" else "S"}`)
				end
			end
			Ui.text(row, { Text = table.concat(honors, "  ·  "), X = cw - 280, Y = 42, W = 264, Size = 26, Align = "Right", Color = C.muted, Weight = "medium", Fit = true })
		end
		return nil
	end,
}
