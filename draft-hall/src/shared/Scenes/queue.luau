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
		Ui.sideHeading(root, ctx.w, "COMING UP", ctx.accent)
		local y = 74
		for i = math.max(1, d.current), #d.slots do
			local s = d.slots[i]
			if not ctx.picked[i] and not s.skipped then
				if y + 68 > ctx.h then
					break
				end
				local team = ctx.rosters[s.team].team
				local live = i == d.current
				local row = Ui.box(root, 18, y, ctx.w - 36, 66, if live then ctx.accent else C.panel)
				local ink = if live then Util.ink(ctx.accent) else C.text
				Ui.plate(row, 0, 0, 72, 66, Util.block(team))
				Ui.text(row, { Text = tostring(s.overall), X = 4, Y = 0, W = 52, H = 66, Size = 42, Align = "Center", Fit = true, Color = Util.ink(Util.block(team)) })
				Ui.crest(row, 76, 10, 46, team)
				Ui.text(row, { Text = string.upper(team.Nick), X = 134, Y = 3, W = ctx.w - 36 - 144, Size = 38, Color = ink, Fit = true })
				Ui.text(row, { Text = if live and d.phase ~= "setup" then "ON THE CLOCK" else `ROUND {s.round}`, X = 134, Y = 37, W = 170, Size = 24, Color = if live then ink else C.muted, Weight = if live then "bold" else "medium" })
				y += 73
			end
		end
		if y == 74 then
			Ui.text(root, { Text = "THAT'S A WRAP", X = 18, Y = 90, W = ctx.w - 36, Size = 44, Color = C.muted, Fit = true })
		end
		return nil
	end,
}
