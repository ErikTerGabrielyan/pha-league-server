--!strict
-- A dark screen.
return {
	Title = "Off",
	For = "both",
	Bare = true, -- no bars either
	Build = function(_root: Frame, _ctx: any): any
		return nil
	end,
}
