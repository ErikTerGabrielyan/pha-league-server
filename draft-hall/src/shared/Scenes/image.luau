--!strict
-- Any Roblox image, full screen: sponsors, posters, a team photo. Paste its ID on the panel.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

return {
	Title = "Image",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local image = Util.image(ctx.screen.image)
		if image == "" then
			Ui.text(root, { Text = "PASTE AN IMAGE ID ON THE PANEL", X = 40, Y = ctx.h / 2 - 50, W = ctx.w - 80, Size = 90, Align = "Center", Color = C.muted, Fit = true })
		else
			Ui.image(root, 0, 0, ctx.w, ctx.h, image, "Fit")
		end
		return nil
	end,
}
