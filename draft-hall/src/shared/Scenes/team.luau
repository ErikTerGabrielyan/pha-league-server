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
		Ui.fade(root, 0, 0, 760, h, Util.color(team.Primary), C.bg, 0, 0, 1)
		Ui.box(root, 0, 0, 10, h, bright)
		Ui.crest(root, 40, 30, 120, team)
		Ui.text(root, { Text = string.upper(team.City), X = 182, Y = 26, W = 420, Size = 48, Weight = "medium", Fit = true })
		Ui.text(root, { Text = string.upper(team.Nick), X = 182, Y = 64, W = 420, Size = 96, Fit = true })
		local kh = h - 180 - 90
		Ui.kit(root, 40, 176, 270, kh, team, "Home")
		Ui.kit(root, 326, 176, 270, kh, team, "Away")
		Ui.cap(root, 40, h - 62, 556, entry.used, ctx.draft.cap, bright)

		Ui.heading(root, 640, 18, ctx.w - 680, "ROSTER", `{#entry.players} PLAYERS`, bright)
		local cw = (ctx.w - 680 - 12) / 2
		local rows = math.max(1, (h - 84) // 66)
		for i, p in entry.players do
			if i > rows * 2 then
				break
			end
			local x = 640 + ((i - 1) // rows) * (cw + 12)
			local y = 74 + ((i - 1) % rows) * 66
			local row = Ui.box(root, x, y, cw, 58, C.panel)
			Ui.head(row, 6, 6, 46, p.id or "", Util.color(team.Primary))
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
