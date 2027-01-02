--!nolint UnknownGlobal
-- Adonis plugin for the draft hall: tells the hall's own scripts what level someone has in the admin commands, so the
-- league's admins get the draft controls too. It only answers; it never changes anyone's level.
return function()
	local Admin = server.Admin
	local ask = Instance.new("BindableFunction")
	ask.Name = "DraftHallCommands"
	ask.OnInvoke = function(player)
		return Admin.GetLevel(player)
	end
	ask.Parent = game:GetService("ServerScriptService")
end
