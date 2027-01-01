--!strict
-- The full first-round order, with every team's record of picks.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Draft order",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local d = ctx.draft
		Ui.heading(root, 40, 14, ctx.w - 80, "DRAFT ORDER", `{d.rounds} rounds, {if d.snake then "snake order" else "same order every round"}`, ctx.accent)
		local n = #d.order
		local cols = if n > 12 then 3 else 2
		local rows = math.max(1, math.ceil(n / cols))
		local gap = 10
		local cw = (ctx.w - 80 + gap) / cols - gap
		local ch = math.min(100, (ctx.h - 84 + gap) / rows - gap)
		for i, code in d.order do
			local team = ctx.rosters[code].team
			local x = 40 + ((i - 1) // rows) * (cw + gap)
			local y = 70 + ((i - 1) % rows) * (ch + gap)
			local row = Ui.box(root, x, y, cw, ch, C.panel)
			Ui.box(row, 0, 0, 84, ch, C.dark)
			Ui.box(row, 84, 0, ch, ch, Util.block(team))
			Ui.text(row, { Text = tostring(i), X = 6, Y = 0, W = 72, H = ch, Size = ch * 0.8, Fit = true, Align = "Center", Color = C.white })
			Ui.crest(row, 84, 0, ch, team)
			Ui.text(row, { Text = string.upper(team.Name), X = 104 + ch, Y = 0, W = cw - ch - 120, H = ch, Size = math.min(54, ch * 0.7), Fit = true })
		end
		return nil
	end,
}
