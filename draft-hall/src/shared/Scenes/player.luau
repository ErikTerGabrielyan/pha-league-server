--!strict
-- One player's card before they're drafted. Choose who on the panel's Players tab.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local PlayerCard = require(Shared.PlayerCard)

return {
	Title = "Player spotlight",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local p = ctx.screen.spotlight
		if not p then
			Ui.text(root, { Text = "CHOOSE A PLAYER", X = 0, Y = ctx.h / 2 - 70, W = ctx.w, Size = 140, Align = "Center" })
			return nil
		end
		local team = if p.team then ctx.rosters[p.team].team else nil
		local step = PlayerCard.build(root, ctx.w, ctx.h, p, team, if team then "PLAYER SPOTLIGHT" else "PROSPECT SPOTLIGHT", if team then string.upper(team.Name) else "AVAILABLE IN THIS DRAFT", ctx.accent)
		return function()
			step(1)
		end
	end,
}
