-- HomeArenaLook: the time of day and light of the home arena that's loaded, on this computer. The Lighting script sets the
-- time every second, so this puts it straight back; with no home arena it does nothing.
local Lighting = game:GetService("Lighting")
local KEYS = {"ClockTime", "Brightness", "Ambient", "OutdoorAmbient", "FogColor", "FogStart", "FogEnd"}
local before
local function apply()
	if workspace:GetAttribute("HomeArena") then
		if not before then before = {} for _, k in ipairs(KEYS) do before[k] = Lighting[k] end end
		for _, k in ipairs(KEYS) do
			local v = workspace:GetAttribute("Arena" .. k)
			if v ~= nil and Lighting[k] ~= v then Lighting[k] = v end
		end
	elseif before then
		local old = before
		before = nil -- first: setting the time below calls this again
		for _, k in ipairs(KEYS) do Lighting[k] = old[k] end
	end
end
workspace:GetAttributeChangedSignal("HomeArena"):Connect(function() task.defer(apply) end)
Lighting:GetPropertyChangedSignal("ClockTime"):Connect(function() if before then apply() end end)
apply()
