--!nolint UnknownGlobal
-- Adonis plugin for team facilities: lets the Facility script give a team's players their commands while they're on the
-- roster. Temporary only, so nothing is saved, and nobody's own rank is ever lowered.
return function()
	local Admin = server.Admin
	local run = Instance.new("BindableFunction")
	run.Name = "FacilityAdonis"
	local given = {}
	run.OnInvoke = function(p, rank, level)
		if given[p] then
			given[p] = nil
			Admin.RemoveAdmin(p, true)
			Admin.SetLevel(p, "Reset") -- back to whatever rank they have of their own
		end
		if rank and Admin.GetLevel(p) < level then
			Admin.AddAdmin(p, rank, true)
			given[p] = true
		end
		return true
	end
	game:GetService("Players").PlayerRemoving:Connect(function(p)
		if not given[p] then return end
		given[p] = nil
		pcall(Admin.RemoveAdmin, p, true)
		Admin.SpecialLevels[tostring(p.UserId)] = nil
	end)
	run.Parent = game:GetService("ServerScriptService")
end
