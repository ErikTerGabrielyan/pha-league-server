--!strict
-- Side screen: the next picks.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Coming up",
	For = "side",
	Build = function(root: Frame, ctx: any): any
		local d = ctx.draft
		Ui.heading(root, 18, 14, ctx.w - 36, "COMING UP", nil, ctx.accent)
		local y = 74
		for i = math.max(1, d.current), #d.slots do
			local s = d.slots[i]
			if not ctx.picked[i] and not s.skipped then
				if y + 68 > ctx.h then
					break
				end
				local team = ctx.rosters[s.team].team
				local live = i == d.current
				local row = Ui.box(root, 18, y, ctx.w - 36, 66, if live then C.light else C.panel)
				Ui.box(row, 0, 0, 5, 66, Util.bright(team))
				Ui.text(row, { Text = tostring(s.overall), X = 12, Y = 0, W = 50, H = 66, Size = 40, Align = "Center", Fit = true, Color = if live then ctx.accent else C.muted })
				Ui.crest(row, 68, 10, 46, team)
				Ui.text(row, { Text = string.upper(team.Nick), X = 126, Y = 4, W = ctx.w - 36 - 136, Size = 36, Fit = true })
				Ui.text(row, { Text = if live and d.phase ~= "setup" then "ON THE CLOCK" else `ROUND {s.round}`, X = 126, Y = 36, W = 180, Size = 24, Color = if live then ctx.accent else C.muted, Weight = "medium" })
				y += 73
			end
		end
		if y == 74 then
			Ui.text(root, { Text = "THAT'S A WRAP", X = 18, Y = 90, W = ctx.w - 36, Size = 44, Color = C.muted, Fit = true })
		end
		return nil
	end,
}
