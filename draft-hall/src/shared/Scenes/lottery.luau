--!strict
-- The draft lottery: who is at the bowl, the order so far, and the chances of the teams still in it. The server only sends
-- a team once its paper unrolls on stage, and this waits until it's held up, so nobody can read ahead.
local Shared = script.Parent.Parent
local LotteryBanner = require(Shared.LotteryBanner)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Draft lottery",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local l = ctx.draft.lottery
		if not l then
			Ui.ball(root, ctx.w / 2 - 75, 40, 150)
			Ui.text(root, { Text = "DRAFT LOTTERY", X = 0, Y = 190, W = ctx.w, Size = 180, Align = "Center" })
			Ui.tag(root, ctx.w / 2 - 150, 382, 300, 64, "COMING UP", ctx.accent)
			return nil
		end
		-- A banner is up: the screen is theirs.
		if l.step == "show" and l.team then
			-- The banner from the stage, rolling out across the screen.
			local team = ctx.rosters[l.team].team
			local w = ctx.w - 80
			local h = w * LotteryBanner.H / LotteryBanner.W
			local y = math.max(84, (ctx.h - h + 84) / 2)
			Ui.text(root, { Text = if l.place == 1 then "THE FIRST PICK GOES TO" else `PICK {l.place} GOES TO`, X = 40, Y = y - 80, W = w, Size = 76, Align = "Center", Fit = true })
			local sheet = Ui.box(root, 40, y, w, h)
			sheet.ClipsDescendants = true
			LotteryBanner.draw(sheet, 0, 0, h, team, l.place)
			local roll = Ui.box(root, 40, y - 6, 34, h + 12, LotteryBanner.PAPER)
			roll.Name = "Roll"
			Ui.new("UIGradient", { Color = ColorSequence.new(Color3.new(1, 1, 1), Color3.fromRGB(150, 145, 132)) }, roll)
			local function draw()
				local k = math.clamp((workspace:GetServerTimeNow() - l.at - 0.25) / 1.1, 0, 1)
				k = 1 - (1 - k) ^ 3
				sheet.Size = UDim2.fromOffset(w * k, h)
				roll.Position = UDim2.fromOffset(40 + w * k - 17, y - 6)
				roll.Visible = k < 1
			end
			draw()
			return draw
		end
		local placed, latest = {}, nil
		for _, s in l.shown do
			placed[s.place] = s.team
			latest = s.place
		end
		local left = l.total - #l.shown
		Ui.heading(root, 40, 14, ctx.w - 80, "DRAFT LOTTERY", nil, ctx.accent)
		local news = if l.step == "done" then "THE ORDER IS SET"
			elseif l.step == "wait" then "WHO DRAWS NEXT?"
			elseif l.step == "unroll" then `PICK {l.place} GOES TO...`
			elseif l.step == "open" then "OPENING THE BALL"
			elseif l.step == "lift" then "THEY'VE GOT ONE"
			elseif l.picker then string.upper(`{l.picker.name} {if l.step == "reach" then "is reaching in" else "is at the bowl"}`)
			else `{left} STILL TO COME`
		Ui.text(root, { Text = news, X = ctx.w - 860, Y = 8, W = 820, Size = 46, H = 54, Align = "Right", Color = C.bad, Fit = true })

		-- The places. First pick is biggest once it's known.
		local cols = if l.total > 6 then math.ceil(l.total / 2) else l.total
		local rows = math.ceil(l.total / cols)
		local gap = 12
		local foot = if left > 0 then 96 else 14
		local cw = (ctx.w - 80 + gap) / cols - gap
		local ch = (ctx.h - 72 - foot + gap) / rows - gap
		for place = 1, l.total do
			local x = 40 + ((place - 1) % cols) * (cw + gap)
			local y = 72 + ((place - 1) // cols) * (ch + gap)
			local code = placed[place]
			local team = code and ctx.rosters[code].team
			local card = Ui.box(root, x, y, cw, ch, C.panel)
			card.ClipsDescendants = true
			if team then
				Ui.box(card, 0, 0, cw, ch * 0.69, Util.block(team))
				local size = math.min(cw * 0.6, ch * 0.42)
				Ui.crest(card, (cw - size) / 2, ch * 0.24, size, team, Util.block(team))
				Ui.text(card, { Text = string.upper(team.City), X = 8, Y = ch * 0.7, W = cw - 16, Size = math.min(30, ch * 0.08), Align = "Center", Weight = "medium", Fit = true })
				Ui.text(card, { Text = string.upper(team.Nick), X = 8, Y = ch * 0.77, W = cw - 16, Size = math.min(54, ch * 0.15), Align = "Center", Fit = true })
				if place == latest then -- the newest one
					Ui.box(card, 0, 0, cw, ch * 0.22, ctx.accent)
				end
			else
				Ui.text(card, { Text = "?", X = 0, Y = ch * 0.2, W = cw, H = ch * 0.6, Size = math.min(cw, ch) * 0.7, Align = "Center", Color = C.line })
			end
			Ui.text(card, { Text = tostring(place), X = 0, Y = ch * 0.04, W = cw, H = ch * 0.18, Size = ch * 0.18, Align = "Center", Color = if not team then C.text elseif place == latest then Util.ink(ctx.accent) else Util.ink(Util.block(team)) })
		end

		-- Who is still in it, and their chance of coming out next.
		if left > 0 then
			local y = ctx.h - 74
			Ui.box(root, 0, y - 8, ctx.w, 82, C.dark)
			Ui.box(root, 0, y - 8, 192, 82, ctx.accent)
			Ui.text(root, { Text = "NEXT BALL", X = 20, Y = y, W = 152, H = 64, Size = 36, Color = Util.ink(ctx.accent), Fit = true })
			local w = math.min(190, (ctx.w - 260) / math.max(#l.odds, 1))
			for i, o in l.odds do
				local x = 220 + (i - 1) * w
				Ui.crest(root, x, y + 6, 52, ctx.rosters[o.team].team, C.dark)
				Ui.text(root, { Text = `{o.percent}%`, X = x + 60, Y = y, W = w - 64, H = 64, Size = 40, Color = C.white, Fit = true })
			end
		end
		return nil
	end,
}
