--!strict
-- Side screen: the roster of the team on the clock.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Roster on the clock",
	For = "side",
	Build = function(root: Frame, ctx: any): any
		local slot = ctx.draft.slots[ctx.draft.current]
		local entry = ctx.rosters[if slot then slot.team else ctx.screen.team or ""]
		if not entry then
			return nil
		end
		local team = entry.team
		local bright = Util.bright(team)
		Ui.fade(root, 0, 0, ctx.w, 150, Util.color(team.Primary), C.bg, 90, 0, 1)
		Ui.crest(root, 18, 16, 60, team)
		Ui.text(root, { Text = string.upper(team.Nick), X = 90, Y = 16, W = ctx.w - 108, H = 60, Size = 56, Fit = true })
		Ui.cap(root, 18, 86, ctx.w - 36, entry.used, ctx.draft.cap, bright)
		for i, p in entry.players do
			local y = 138 + (i - 1) * 46
			if y + 42 > ctx.h then
				break
			end
			Ui.head(root, 18, y, 38, p.id or "", Util.color(team.Primary))
			Ui.text(root, { Text = p.name, X = 66, Y = y, W = ctx.w - 150, H = 38, Size = 34, Fit = true, Color = if p.drafted then bright else C.text })
			Ui.text(root, { Text = if p.stars then `{Util.stars(p.stars)}★` else "NR", X = ctx.w - 90, Y = y, W = 72, H = 38, Size = 30, Align = "Right", Color = C.muted, Weight = "medium" })
		end
		return nil
	end,
}
