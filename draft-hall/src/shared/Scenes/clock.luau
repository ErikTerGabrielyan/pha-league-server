--!strict
-- The countdown while a team decides: who's picking, the clock, their roster and who's next.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "On the clock",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local w, h = ctx.w, ctx.h
		local d = ctx.draft
		local slot = d.slots[d.current]
		if not slot then
			Ui.text(root, { Text = if d.phase == "done" then "THE DRAFT IS COMPLETE" else "NO TEAMS IN THE ORDER YET", X = 60, Y = h / 2 - 80, W = w - 120, Size = 150, Align = "Center", Fit = true })
			return nil
		end
		local entry = ctx.rosters[slot.team]
		local team = entry.team
		local deep = Util.deep(team)
		local foot = 92
		local top = h - foot

		-- The team.
		local color = Util.block(team)
		local ink = Util.ink(color)
		Ui.box(root, 0, 0, 620, top, color)
		Ui.crest(root, 44, 36, 130, team, color)
		Ui.text(root, { Text = `ROUND {slot.round}, PICK {slot.index}`, X = 198, Y = 42, W = 400, Size = 40, Color = ink, Fit = true })
		Ui.text(root, { Text = `{Util.ordinal(slot.overall)} OVERALL`, X = 198, Y = 82, W = 400, Size = 78, Color = ink, Fit = true })
		Ui.text(root, { Text = string.upper(team.City), X = 44, Y = 190, W = 520, Size = 54, Color = ink, Fit = true })
		Ui.text(root, { Text = string.upper(team.Nick), X = 44, Y = 232, W = 520, Size = 150, H = 150, Color = ink, Fit = true })

		-- The clock.
		local face = Ui.box(root, 660, 74, 334, 236, C.dark)
		local label = Ui.text(root, { Text = "", X = 660, Y = 24, W = 334, Size = 42, Align = "Center" })
		local clock = Ui.text(root, { Text = "", X = 666, Y = 80, W = 322, H = 224, Size = 210, Align = "Center", Color = C.white })
		local bar = Ui.box(root, 660, 310, 334, 14, C.line)
		local fill = Ui.box(bar, 0, 0, 334, 14, ctx.accent)

		-- What the crowd thinks. Filled in below, every frame, as calls come in.
		local fansAt = 338
		Ui.rule(root, 660, fansAt - 6, 334, C.text)
		Ui.text(root, { Text = "THE CROWD SAYS", X = 660, Y = fansAt, W = 200, Size = 26, Color = C.muted })
		local fansCount = Ui.text(root, { Text = "", X = 660, Y = fansAt, W = 334, Size = 28, Align = "Right", Color = C.muted, Weight = "medium" })
		local fansPick = Ui.text(root, { Text = "", X = 660, Y = fansAt + 25, W = 260, H = 32, Size = 33, Fit = true })
		local fansShare = Ui.text(root, { Text = "", X = 924, Y = fansAt + 25, W = 70, H = 32, Size = 33, Align = "Right", Fit = true })

		-- Their roster so far.
		local x, rw = 1040, 326
		Ui.box(root, x - 20, 0, w - x + 20, top, C.panel)
		Ui.text(root, { Text = "ROSTER", X = x, Y = 20, W = 200, Size = 42 })
		Ui.rule(root, x, 64, rw, C.text)
		Ui.text(root, { Text = `{#entry.players} players`, X = x, Y = 22, W = rw, Size = 30, H = 38, Align = "Right", Color = C.muted, Weight = "medium" })
		local rows = math.max(1, (top - 70 - 52) // 46)
		for i, p in entry.players do
			if i > rows then
				break
			end
			local y = 70 + (i - 1) * 46
			if i == rows and #entry.players > rows then
				Ui.text(root, { Text = `+{#entry.players - rows + 1} more`, X = x + 50, Y = y, W = 200, Size = 38, Color = C.muted, Weight = "medium" })
				break
			end
			if i > 1 then
				Ui.rule(root, x, y - 1, rw)
			end
			Ui.head(root, x, y + 3, 38, p.id or "")
			Ui.text(root, { Text = p.name, X = x + 50, Y = y, W = 200, H = 44, Size = 40, Fit = true, Weight = "medium", Color = if p.drafted then deep else C.text })
			Ui.text(root, { Text = if p.stars then `{Util.stars(p.stars)}★` else "–", X = x + 250, Y = y, W = rw - 250, Size = 38, H = 44, Align = "Right", Color = C.muted, Weight = "medium" })
		end
		Ui.cap(root, x, top - 46, rw, entry.used, d.cap, color)

		-- Who's next.
		Ui.box(root, 0, top, w, foot, C.dark)
		Ui.box(root, 0, top, 168, foot, ctx.accent)
		Ui.text(root, { Text = "UP NEXT", X = 20, Y = top, W = 128, H = foot, Size = 40, Color = Util.ink(ctx.accent), Fit = true })
		local shown, cx, round = 0, 212, slot.round
		for i = d.current + 1, #d.slots do
			local s = d.slots[i]
			if not ctx.picked[i] and not s.skipped then
				local t = ctx.rosters[s.team].team
				if s.round ~= round then -- a marker where the next round starts
					round = s.round
					if cx + 84 + 188 > w then
						break
					end
					local mark = Ui.box(root, cx - 8, top + 14, 72, foot - 28, ctx.accent)
					mark.Name = "RoundBar"
					Ui.text(mark, { Text = "ROUND", X = 4, Y = 2, W = 64, H = 24, Size = 24, Align = "Center", Color = Util.ink(ctx.accent), Fit = true })
					Ui.text(mark, { Text = tostring(round), X = 4, Y = 24, W = 64, H = foot - 54, Size = 42, Align = "Center", Color = Util.ink(ctx.accent), Fit = true })
					cx += 84
				end
				Ui.crest(root, cx, top + 18, 56, t, C.dark)
				Ui.text(root, { Text = string.upper(t.Nick), X = cx + 66, Y = top + 14, W = 122, Size = 34, Color = C.white, Fit = true })
				Ui.text(root, { Text = `Pick {s.overall}`, X = cx + 66, Y = top + 46, W = 122, Size = 28, Color = C.quiet, Weight = "medium" })
				shown += 1
				cx += 196
				if shown == 6 or cx + 188 > w then
					break
				end
			end
		end

		return function(left: number)
			local calls = ctx.calls()
			local top = calls.overall == slot.overall and calls.top[1]
			fansPick.Text = if top then top.name else "Call the pick in Scouting"
			fansShare.Text = if top then `{math.round(top.n / calls.total * 100)}%` else ""
			fansCount.Text = if top then `{calls.total} call{if calls.total == 1 then "" else "s"}` else ""
			local running = d.phase == "live"
			clock.Text = Util.clock(left)
			local urgent = running and left <= 10
			face.BackgroundColor3 = if urgent then C.bad else C.dark
			label.Text = if d.phase == "paused" then "PAUSED" elseif d.phase == "setup" then "STARTING SOON" elseif left <= 0 then "TIME IS UP" else "ON THE CLOCK"
			label.TextColor3 = if left <= 0 and running then C.bad else C.text
			fill.Size = UDim2.fromOffset(334 * math.clamp(left / math.max(d.secondsPerPick, 1), 0, 1), 14)
			fill.BackgroundColor3 = if urgent then C.bad else ctx.accent
		end
	end,
}
