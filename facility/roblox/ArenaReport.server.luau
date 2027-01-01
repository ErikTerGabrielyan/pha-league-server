-- ArenaReport: shows this arena in the front office hub: who is playing, the score and how many people are here.
-- It only reads, so it can't change play, and if the league server is down the arena carries on.
-- Scrimmages are shown as scrimmages. Nothing here touches results, standings or the schedule.
local Link = require(script:WaitForChild("VenueLink"))
if workspace:GetAttribute("TeamFacility") or game.PrivateServerId ~= "" then return end -- private servers aren't listed
Link.every(function() Link.post("/v1/venues/beat", Link.report("arena")) end)
game:BindToClose(function()
	if Link.ready() then Link.post("/v1/venues/beat", Link.report("arena", {closing = true, players = {}})) end
end)
