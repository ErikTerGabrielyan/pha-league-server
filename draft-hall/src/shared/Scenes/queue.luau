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
		local l = d.lottery
		if l and l.step ~= "done" then
			-- The order is being drawn, so the one from before would be wrong: show the places as they come out.
			Ui.sideHeading(root, ctx.w, "DRAFT ORDER", ctx.accent)
			local placed = {}
			for _, s in l.shown do
				placed[s.place] = s.team
			end
			local step = math.min(73, (ctx.h - 74) / l.total)
			local size = step - 7
			for place = 1, l.total do
				local code = placed[place]
				local row = Ui.box(root, 18, 74 + (place - 1) * step, ctx.w - 36, size, C.panel)
				Ui.text(row, { Text = tostring(place), X = 4, Y = 0, W = 50, H = size, Size = math.min(42, size), Align = "Center", Fit = true })
				if code then
					local team = ctx.rosters[code].team
					Ui.crest(row, 58, 0, size, team)
					Ui.text(row, { Text = string.upper(team.Nick), X = 68 + size, Y = 0, W = ctx.w - 36 - 78 - size, H = size, Size = math.min(44, size), Fit = true })
				else
					Ui.text(row, { Text = "Still to come", X = 68, Y = 0, W = ctx.w - 36 - 78, H = size, Size = math.min(34, size), Color = C.muted, Weight = "medium", Fit = true })
				end
			end
			return nil
		end
		Ui.sideHeading(root, ctx.w, "COMING UP", ctx.accent)
		local y = 72
		local round = 0
		for i = math.max(1, d.current), #d.slots do
			local s = d.slots[i]
			if not ctx.picked[i] and not s.skipped then
				local new = s.round ~= round
				if y + (if new then 44 else 0) + 68 > ctx.h then -- never a round's name with nothing under it
					break
				end
				if new then
					round = s.round
					Ui.roundBar(root, 18, y, ctx.w - 36, 37, round, ctx.accent)
					y += 44
				end
				local team = ctx.rosters[s.team].team
				local live = i == d.current
				local row = Ui.box(root, 18, y, ctx.w - 36, 66, if live then ctx.accent else C.panel)
				local ink = if live then Util.ink(ctx.accent) else C.text
				Ui.text(row, { Text = tostring(s.overall), X = 4, Y = 0, W = 50, H = 66, Size = 42, Align = "Center", Fit = true, Color = ink })
				Ui.crest(row, 58, 0, 66, team)
				Ui.text(row, { Text = string.upper(team.Nick), X = 134, Y = 0, W = ctx.w - 36 - 144, Size = 36, Color = ink, Fit = true })
				Ui.text(row, { Text = if live and d.phase ~= "setup" then "ON THE CLOCK" elseif s.from and ctx.rosters[s.from] then `from {ctx.rosters[s.from].team.Nick}` else team.City, X = 134, Y = 32, W = 176, Size = if live then 28 else 34, Color = if live then ink else C.muted, Weight = if live then "bold" else "medium", Fit = true })
				y += 72
			end
		end
		if y == 72 then
			Ui.text(root, { Text = "THAT'S A WRAP", X = 18, Y = 90, W = ctx.w - 36, Size = 44, Color = C.muted, Fit = true })
		end
		return nil
	end,
}
