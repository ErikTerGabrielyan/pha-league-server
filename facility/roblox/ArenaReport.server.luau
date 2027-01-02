-- ArenaReport: shows this arena in the front office hub: who is playing, the score and how many people are here.
-- It only reads, so it can't change play, and if the league server is down the arena carries on.
-- Scrimmages are shown as scrimmages. Nothing here touches results, standings or the schedule.
local Link = require(script:WaitForChild("VenueLink"))
local OWN_SERVER = game.PrivateServerId ~= "" and game.PrivateServerOwnerId == 0 -- made for one scheduled game (scheduled-games/)
if workspace:GetAttribute("TeamFacility") or (game.PrivateServerId ~= "" and not OWN_SERVER) then return end -- private servers aren't listed
Link.every(function()
	local r = Link.report("arena")
	if OWN_SERVER and not (r.game and r.game.scheduleId) then return end -- it can't be joined like a normal arena, so it only counts as its game
	Link.post("/v1/venues/beat", r)
end)
game:BindToClose(function()
	if Link.ready() then Link.post("/v1/venues/beat", Link.report("arena", {closing = true, players = {}})) end
end)
