--!strict
-- A dark screen.
return {
	Title = "Off",
	For = "both",
	Bare = true, -- no bars either
	Build = function(root: Frame, _ctx: any): any
		root.BackgroundTransparency = 0
		root.BackgroundColor3 = Color3.fromRGB(12, 12, 12)
		return nil
	end,
}
