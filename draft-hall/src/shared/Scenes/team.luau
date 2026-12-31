--!strict
-- One team: roster, star cap, picks and both jerseys. Choose which team on the panel.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Team",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local entry = ctx.rosters[ctx.screen.team or ""]
		if not entry then
			Ui.text(root, { Text = "CHOOSE A TEAM", X = 0, Y = ctx.h / 2 - 70, W = ctx.w, Size = 140, Align = "Center" })
			return nil
		end
		local team = entry.team
		local bright = Util.bright(team)
		local h = ctx.h
		local color = Util.block(team)
		Ui.plate(root, 0, 0, 660, h, color, "right", 4)
		Ui.crest(root, 40, 30, 120, team)
		Ui.text(root, { Text = string.upper(team.City), X = 182, Y = 26, W = 420, Size = 48, Color = Util.ink(color), Fit = true })
		Ui.text(root, { Text = string.upper(team.Nick), X = 182, Y = 64, W = 420, Size = 96, Color = Util.ink(color), Fit = true })
		local kh = h - 180 - 90
		Ui.kit(root, 40, 176, 270, kh, team, "Home")
		Ui.kit(root, 326, 176, 270, kh, team, "Away")
		Ui.box(root, 40, h - 74, 556, 58, C.black)
		Ui.cap(root, 54, h - 64, 528, entry.used, ctx.draft.cap, bright)

		Ui.heading(root, 672, 18, ctx.w - 700, "ROSTER", `{#entry.players} PLAYERS`, bright)
		local cw = (ctx.w - 700 - 12) / 2
		local rows = math.max(1, (h - 84) // 66)
		for i, p in entry.players do
			if i > rows * 2 then
				break
			end
			local x = 672 + ((i - 1) // rows) * (cw + 12)
			local y = 74 + ((i - 1) % rows) * 66
			local row = Ui.box(root, x, y, cw, 58, C.panel)
			Ui.head(row, 6, 6, 46, p.id or "", Util.block(team))
			Ui.text(row, { Text = p.name, X = 64, Y = 0, W = cw - 146, H = if p.drafted or (p.role and p.role ~= "P") then 38 else 58, Size = 36, Fit = true })
			local role = ({ OWN = "OWNER", HC = "HEAD COACH", AHC = "ASSISTANT COACH" })[p.role or "P"]
			local note = if p.drafted then `DRAFTED {Util.ordinal(p.drafted)} OVERALL` else role
			if note then
				Ui.text(row, { Text = note, X = 64, Y = 32, W = cw - 146, Size = 23, Color = if p.drafted then bright else C.muted, Weight = "medium" })
			end
			Ui.text(row, { Text = if p.stars then `{Util.stars(p.stars)}★` else "NR", X = cw - 86, Y = 0, W = 74, H = 58, Size = 36, Align = "Right", Color = if p.stars then bright else C.muted })
		end
		return nil
	end,
}
