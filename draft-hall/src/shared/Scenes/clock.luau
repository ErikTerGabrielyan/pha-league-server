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
		local bright = Util.bright(team)
		local foot = 92
		local top = h - foot

		-- The team.
		local color = Util.block(team)
		local ink = Util.ink(color)
		Ui.plate(root, 0, 0, 680, top, color)
		Ui.crest(root, 44, 36, 130, team)
		Ui.text(root, { Text = `ROUND {slot.round}  ·  PICK {slot.index}`, X = 198, Y = 42, W = 400, Size = 40, Color = ink, Fit = true })
		Ui.text(root, { Text = `{Util.ordinal(slot.overall)} OVERALL`, X = 198, Y = 82, W = 400, Size = 78, Color = Util.onTeam(team), Fit = true })
		Ui.text(root, { Text = string.upper(team.City), X = 44, Y = 190, W = 520, Size = 54, Color = ink, Fit = true })
		Ui.text(root, { Text = string.upper(team.Nick), X = 44, Y = 232, W = 520, Size = 150, H = 150, Color = ink, Fit = true })

		-- The clock.
		Ui.box(root, 672, 74, 322, 236, C.black)
		Ui.box(root, 672, 74, 322, 8, ctx.accent)
		local label = Ui.text(root, { Text = "", X = 672, Y = 24, W = 322, Size = 42, Align = "Center" })
		local clock = Ui.text(root, { Text = "", X = 676, Y = 84, W = 314, H = 220, Size = 210, Align = "Center" })
		local bar = Ui.box(root, 672, 310, 322, 16, C.light)
		local fill = Ui.box(bar, 0, 0, 322, 16, ctx.accent)

		-- Their roster so far.
		local x, rw = 1040, 326
		Ui.text(root, { Text = "ROSTER", X = x, Y = 26, W = 200, Size = 38 })
		Ui.text(root, { Text = `{#entry.players} PLAYERS`, X = x, Y = 26, W = rw, Size = 28, H = 38, Align = "Right", Color = C.muted, Weight = "medium" })
		local rows = math.max(1, (top - 76 - 60) // 32)
		for i, p in entry.players do
			if i > rows then
				break
			end
			local y = 70 + (i - 1) * 32
			if i == rows and #entry.players > rows then
				Ui.text(root, { Text = `+{#entry.players - rows + 1} more`, X = x + 36, Y = y, W = 200, Size = 28, Color = C.muted, Weight = "medium" })
				break
			end
			Ui.head(root, x, y + 2, 28, p.id or "")
			Ui.text(root, { Text = p.name, X = x + 38, Y = y, W = 216, Size = 30, Weight = "medium", Color = if p.drafted then bright else C.text })
			Ui.text(root, { Text = if p.stars then `{Util.stars(p.stars)}★` else "–", X = x + 250, Y = y, W = rw - 250, Size = 28, H = 30, Align = "Right", Color = C.muted, Weight = "medium" })
		end
		Ui.cap(root, x, top - 46, rw, entry.used, d.cap, bright)

		-- Who's next.
		Ui.box(root, 0, top, w, foot, C.black)
		Ui.plate(root, 0, top, 190, foot, ctx.accent)
		Ui.text(root, { Text = "UP NEXT", X = 20, Y = top, W = 136, H = foot, Size = 40, Color = Util.ink(ctx.accent), Fit = true })
		local shown = 0
		for i = d.current + 1, #d.slots do
			local s = d.slots[i]
			if not ctx.picked[i] and not s.skipped then
				local t = ctx.rosters[s.team].team
				local cx = 212 + shown * 196
				Ui.crest(root, cx, top + 18, 56, t)
				Ui.text(root, { Text = string.upper(t.Nick), X = cx + 66, Y = top + 14, W = 122, Size = 32, Fit = true })
				Ui.text(root, { Text = `PICK {s.overall}`, X = cx + 66, Y = top + 46, W = 122, Size = 26, Color = C.muted, Weight = "medium" })
				shown += 1
				if shown == 6 then
					break
				end
			end
		end

		return function(left: number)
			local running = d.phase == "live"
			clock.Text = Util.clock(left)
			local urgent = running and left <= 10
			clock.TextColor3 = if urgent and left % 1 > 0.5 then C.bad else C.text
			label.Text = if d.phase == "paused" then "PAUSED" elseif d.phase == "setup" then "STARTING SOON" elseif left <= 0 then "TIME IS UP" else "ON THE CLOCK"
			label.TextColor3 = if left <= 0 and running then C.bad else C.text
			fill.Size = UDim2.fromOffset(322 * math.clamp(left / math.max(d.secondsPerPick, 1), 0, 1), 16)
			fill.BackgroundColor3 = if urgent then C.bad else ctx.accent
		end
	end,
}
