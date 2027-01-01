--!strict
-- The reveal: the drafted player's card in their new team's colors.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local PlayerCard = require(Shared.PlayerCard)

return {
	Title = "Latest pick",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local pick = ctx.draft.lastPick
		if not pick then
			Ui.text(root, { Text = "NO PICKS YET", X = 0, Y = ctx.h / 2 - 70, W = ctx.w, Size = 140, Align = "Center" })
			return nil
		end
		local team = ctx.rosters[pick.team].team
		local count = PlayerCard.build(root, ctx.w, ctx.h, pick, team, `ROUND {pick.round}, {Util.ordinal(pick.overall)} OVERALL{if pick.best then ", TOP RATED LEFT" else ""}`, `{string.upper(team.Name)} SELECT{if pick.auto then " (AUTO PICK)" elseif pick.byName then ` (PICKED BY {string.upper(pick.byName)})` else ""}`, ctx.accent)
		-- Count the stats up the first time this pick is shown.
		return function(_: number, age: number)
			count(1 - (1 - math.clamp((age - 0.6) / 1.6, 0, 1)) ^ 3)
		end
	end,
}
