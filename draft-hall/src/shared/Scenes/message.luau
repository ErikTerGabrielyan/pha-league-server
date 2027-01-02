--!strict
-- Any message, typed on the panel.
local Shared = script.Parent.Parent
local Ui = require(Shared.Ui)
local C = Ui.color

return {
	Title = "Message",
	For = "main",
	Build = function(root: Frame, ctx: any): any
		local s, w, h = ctx.screen, ctx.w, ctx.h
		local both = s.body ~= ""
		Ui.fade(root, 0, 0, w, h, ctx.accent, C.bg, 90, 0.9, 1)
		local head = if s.headline ~= "" then s.headline else s.title
		Ui.text(root, { Text = string.upper(head), X = 70, Y = if both then h * 0.12 else h * 0.28, W = w - 140, Size = 200, Align = "Center", Color = ctx.accent, Fit = true })
		if both then
			Ui.text(root, { Text = s.body, X = 160, Y = h * 0.12 + 210, W = w - 320, H = h - (h * 0.12 + 230), Size = 58, Align = "Center", Weight = "medium", Wrap = true })
		end
		return nil
	end,
}
