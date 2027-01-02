--!strict
-- Every pick in the draft, round by round.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Draft board",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local d = ctx.draft
		local cols = math.max(1, #d.order)
		-- Up to six rounds fit; longer drafts follow the round being picked.
		local perPage = 6
		local now = if d.slots[d.current] then d.slots[d.current].round else d.rounds
		local first = math.clamp(now - perPage + 2, 1, math.max(1, d.rounds - perPage + 1))
		local rows = math.min(perPage, d.rounds)
		local x0, y0 = 104, 12
		local gap = 6
		local between = 18 -- room for the line between two rounds
		local cw = (ctx.w - x0 - 20 + gap) / cols - gap
		local ch = (ctx.h - y0 - 12 + between) / rows - between
		for r = 0, rows - 1 do
			local y = y0 + r * (ch + between)
			local on = first + r == now
			if r > 0 then
				Ui.box(root, 14, y - between / 2 - 2, ctx.w - 34, 4, C.dark).Name = "RoundLine"
			end
			local label = Ui.box(root, 14, y, 80, ch, if on then ctx.accent else C.dark)
			local ink = if on then Util.ink(ctx.accent) else C.white
			local small = math.min(24, ch * 0.34)
			Ui.text(label, { Text = "ROUND", X = 6, Y = ch * 0.06, W = 68, H = small, Size = small, Align = "Center", Color = ink, Fit = true })
			Ui.text(label, { Text = tostring(first + r), X = 6, Y = ch * 0.06 + small, W = 68, H = ch * 0.9 - small, Size = math.min(72, ch * 0.9 - small), Align = "Center", Color = ink, Fit = true })
		end
		for _, s in d.slots do
			local r = s.round - first
			if r >= 0 and r < rows then
				local x, y = x0 + (s.index - 1) * (cw + gap), y0 + r * (ch + between)
				local team = ctx.rosters[s.team].team
				local deep = Util.deep(team)
				local pick = ctx.picked[s.overall]
				local live = s.overall == d.current and d.phase ~= "setup"
				local cell = Ui.box(root, x, y, cw, ch, if pick then Util.block(team) elseif live then ctx.accent else C.panel)
				local solid = pick ~= nil or live
				if not solid then
					Ui.box(cell, 0, 0, 8, ch, Util.block(team))
				end
				local ink = if solid then Util.ink(cell.BackgroundColor3) else C.text
				local small = math.min(30, ch * 0.36)
				Ui.text(cell, { Text = `{s.overall}`, X = 14, Y = 4, W = 60, Size = small, Color = if solid then ink else C.muted })
				Ui.text(cell, { Text = if s.from and cw >= 150 then `{team.Code} via {s.from}` else team.Code, X = 10, Y = 4, W = cw - 20, Size = small, Align = "Right", Color = if solid then ink else deep })
				if pick then
					local face = math.min(ch - small - 14, 46)
					local wide = cw >= 150 and face >= 26
					if wide then
						Ui.head(cell, 14, ch - face - 8, face, pick.id, C.panel)
					end
					local nx = if wide then 22 + face else 14
					-- With room for it: their name, their career, and who picked them.
					local lines = ch - small - 14
					if lines >= 64 then
						local top = ch - lines - 6
						local nameH = lines - 44
						Ui.text(cell, { Text = pick.name, X = nx, Y = top, W = cw - nx - 8, H = nameH, Size = math.min(36, nameH), Color = ink, Fit = true })
						Ui.text(cell, { Text = pick.stat or "", X = nx, Y = top + nameH, W = cw - nx - 8, Size = 22, Color = ink, Weight = "medium", Fit = true })
						Ui.text(cell, { Text = if pick.byName then `by {pick.byName}` else "", X = nx, Y = top + nameH + 21, W = cw - nx - 8, Size = 21, Color = ink, Clear = 0.25, Weight = "regular", Fit = true })
					else
						Ui.text(cell, { Text = pick.name, X = nx, Y = ch - face - 8, W = cw - nx - 8, H = face, Size = 38, Color = ink, Fit = true })
					end
				elseif live then
					Ui.text(cell, { Text = if d.pickIn then "PICK IS IN" else "ON THE CLOCK", X = 14, Y = ch - 46, W = cw - 24, H = 38, Size = 34, Color = ink, Fit = true })
				elseif s.skipped then
					Ui.text(cell, { Text = "SKIPPED", X = 14, Y = ch - 46, W = cw - 24, H = 38, Size = 30, Color = C.muted, Fit = true, Weight = "medium" })
				end
			end
		end
		return nil
	end,
}
