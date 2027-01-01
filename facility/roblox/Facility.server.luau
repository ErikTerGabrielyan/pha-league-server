-- Facility: a team's own practice arena. The league server says whose it is, who may come in and who has commands, so a
-- player who is signed gets in right away and one who is released loses the commands within 20 seconds.
--   boss   owner, head coach, assistant coach and league staff: every command, Adonis Admin
--   player on the roster: every command except kicking teammates, Adonis Moderator
--   guest  invited, or let in while the facility is open: plays, no commands
-- The role is the player attribute FacilityRole, set here on the server. League Setup reads FacilityAdmin for its panel.
-- Nothing played here is saved or reported: the season is always Scrimmage and the results scripts aren't in this place.
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local SSS = game:GetService("ServerScriptService")
local RunService = game:GetService("RunService")
local TeleportService = game:GetService("TeleportService")
local TextChatService = game:GetService("TextChatService")
local AssetService = game:GetService("AssetService")

local Link = require(script:WaitForChild("VenueLink"))
local GD = SSS:WaitForChild("GameDirector")
local TM = require(GD:WaitForChild("TeamManager"))
local BM = require(GD:WaitForChild("BallManager"))
local Franchises = require(GD:WaitForChild("Franchises"))
local Config = require(GD:WaitForChild("Config"))
local STUDIO = RunService:IsStudio()

-- a scrimmage can go on with 2 a side, and a side that is short has 2 minutes, not 10
if not STUDIO then Config.LeagueMinPlayers = 2 end
Config.LeagueShortLossSeconds, Config.LeagueShortForfeitSeconds, Config.LeagueShortTieSeconds = 120, 120, 120

local folder = Instance.new("Folder")
folder.Name = "Facility"
folder:SetAttribute("Name", "")
folder:SetAttribute("Status", "private")
local rf = Instance.new("RemoteFunction")
rf.Name = "Request"
rf.Parent = folder
local say = Instance.new("RemoteEvent") -- a line in one player's chat
say.Name = "Say"
say.Parent = folder
folder.Parent = RS

local team = nil -- {id, name, color, color2}, once the league server has said whose server this is
local seen = {} -- [player] = true once the league server has said what they may do

---------------------------------------------------------------- the way back to the hub
local hubPlace = nil
local function findHub()
	if hubPlace then return hubPlace end
	pcall(function()
		local pages = AssetService:GetGamePlacesAsync()
		while not hubPlace do
			for _, place in ipairs(pages:GetCurrentPage()) do
				if place.PlaceId ~= game.PlaceId and string.find(place.Name, "Hub", 1, true) then hubPlace = place.PlaceId break end
			end
			if hubPlace or pages.IsFinished then break end
			pages:AdvanceToNextPageAsync()
		end
	end)
	return hubPlace
end
local function toHub(p, why)
	if why then say:FireClient(p, why) end
	if STUDIO then return end
	local hub = findHub()
	local ok = hub and pcall(function() TeleportService:TeleportAsync(hub, {p}) end)
	task.delay(ok and 12 or 0, function()
		if p.Parent then p:Kick((why and why .. " " or "") .. "Open the FBL Hub to go somewhere else.") end
	end)
end

---------------------------------------------------------------- roles
local function role(p) return p:GetAttribute("FacilityRole") end
local function inCharge(p) local r = role(p) return r == "boss" or r == "player" end
local function waiting() local d = _G.GameDirector return d ~= nil and d.state == "WaitingForPlayers" end

-- Adonis: temporary, never saved. Somebody who already has a higher rank there keeps it.
local LEVEL = {boss = {"Admins", 200}, player = {"Moderators", 100}}
local granted = {}
local function adonis(p)
	local run = SSS:FindFirstChild("FacilityAdonis") -- made by the plugin once Adonis has loaded
	if not run then return end
	local want = LEVEL[role(p) or ""]
	local name = want and want[1] or nil
	if granted[p] == name then return end
	local ok, done = pcall(function() return run:Invoke(p, name, want and want[2]) end)
	if ok and done then granted[p] = name else warn("[Facility] Adonis: " .. tostring(done)) end
end

-- the league server and the game don't always spell a team the same way: the city is enough
local function franchise(name)
	local function key(s) return (string.gsub(string.lower(s), "[^%w ]", "")) end
	local full = key(name)
	local city = string.match(full, "^(.-)%s+%S+$") or full
	for _, k in ipairs(Franchises.keys()) do if key(Franchises.get(k).name) == full then return k end end
	for _, k in ipairs(Franchises.keys()) do if string.match(key(Franchises.get(k).name), "^(.-)%s+%S+$") == city then return k end end
	return nil
end
local function dress(side, name)
	local setup = RS:FindFirstChild("LeagueSetup")
	local key = name and franchise(name)
	local other = side == "Home" and "Away" or "Home"
	if not setup or not key or setup:GetAttribute(side .. "Team") ~= "" or setup:GetAttribute(other .. "Team") == key then return end
	setup:SetAttribute(side .. "Team", key)
	setup:SetAttribute(side .. "Kit", side == "Home" and 1 or 2)
	local d = _G.GameDirector
	if d and d.applyLeagueTeams then task.spawn(d.applyLeagueTeams) end
end

-- the team goes on Home and a visiting league player on Away, so everyone can practice straight away
local function place(p, theirs)
	if not waiting() then return end
	if p.Team and p.Team.Name ~= "Fans" then return end
	if theirs == team.id then TM.draftTo(p, "Home", "team facility")
	elseif theirs and role(p) == "guest" then TM.draftTo(p, "Away", "team facility") end
end

local function setRole(p, new, theirs)
	local old, first = role(p), not seen[p]
	seen[p] = true
	if old ~= new then
		p:SetAttribute("FacilityRole", new)
		p:SetAttribute("FacilityAdmin", (new == "boss" or new == "player") or nil)
		if not first and (old == "boss" or old == "player") and new == "guest" then say:FireClient(p, "You're not on the " .. team.name .. " roster any more, so your commands here are off.") end
	end
	adonis(p)
	if first then
		task.spawn(function()
			for _ = 1, 40 do if waiting() and p.Character then break end task.wait(0.5) end
			if not p.Parent then return end
			pcall(place, p, theirs)
			say:FireClient(p, "Welcome to the " .. team.name .. " facility." .. (inCharge(p) and " Type /help to see your commands, or press FACILITY." or ""))
		end)
	end
end

---------------------------------------------------------------- the league server
local refresh -- asks again in a second
local function setTeam(t)
	team = t
	folder:SetAttribute("Name", t.name)
	folder:SetAttribute("Color", t.color or "#FFC400")
	task.spawn(function()
		for _ = 1, 60 do if waiting() and RS:FindFirstChild("LeagueSetup") then break end task.wait(0.5) end
		dress("Home", t.name)
	end)
end
local function claim()
	if team then return true end
	for _, p in ipairs(Players:GetPlayers()) do
		local t, status, why = Link.post("/v1/venues/claim", {psid = game.PrivateServerId, user = tostring(p.UserId)})
		if t and t.id then setTeam(t) return true end
		if status == 403 or status == 404 then toHub(p, why or "Open a team facility from the FBL Hub.") end
	end
	return false
end
local function beat()
	if #Players:GetPlayers() == 0 or not claim() then return end
	local d = Link.post("/v1/venues/beat", Link.report("facility", {team = team.id}))
	if not d then return end -- the league server is away: everyone keeps what they have
	folder:SetAttribute("Status", d.status or "private")
	for _, p in ipairs(Players:GetPlayers()) do
		local r = d.roles and d.roles[tostring(p.UserId)]
		if not r then continue end
		if r.role then setRole(p, r.role, r.team)
		elseif seen[p] then setRole(p, "guest", r.team) -- already inside: they may finish, but can't come back
		else toHub(p, d.message or "This facility is private right now.") end
	end
end

-- Studio: no league server unless a test one is set up. The first player is the owner, the second a player, the rest visitors.
local function pretend()
	if not team then setTeam({id = "TOR", name = "Toronto Wizards", color = "#55AAFF"}) end
	for i, p in ipairs(Players:GetPlayers()) do
		if not seen[p] then setRole(p, i == 1 and "boss" or i == 2 and "player" or "guest", i <= 2 and "TOR" or "PHX") end
	end
end

if not STUDIO and (game.PrivateServerId == "" or game.PrivateServerOwnerId ~= 0) then
	-- somebody opened the place by itself instead of through the hub
	local function out(p) task.wait(2) toHub(p, "Team facilities open from the FBL Hub.") end
	Players.PlayerAdded:Connect(out)
	for _, p in ipairs(Players:GetPlayers()) do task.spawn(out, p) end
	return
end
local alone = STUDIO and not Link.ready()
refresh = Link.every(alone and pretend or beat)
Players.PlayerAdded:Connect(function(p)
	task.wait(25) -- no answer about them yet: they came through the hub, which checked a moment ago
	if p.Parent and not seen[p] and team then setRole(p, "guest", nil) end
end)
Players.PlayerRemoving:Connect(function(p) seen[p], granted[p] = nil, nil end)
game:BindToClose(function()
	if team and not alone then Link.post("/v1/venues/beat", Link.report("facility", {team = team.id, closing = true, players = {}})) end
end)
task.spawn(function() -- Adonis can finish loading after people are in
	if SSS:WaitForChild("FacilityAdonis", 120) then for _, p in ipairs(Players:GetPlayers()) do if seen[p] then adonis(p) end end end
end)

---------------------------------------------------------------- commands
local STATUS = {private = "private", scrim = "scrim", open = "open"}
local function setStatus(p, status)
	if alone then folder:SetAttribute("Status", status) return true, "Set to " .. status .. " (Studio test)." end
	local d, _, why = Link.post("/v1/hub/action", {user = tostring(p.UserId), action = "facility_status", teamId = team.id, status = status, staff = Link.isStaff(p)})
	if not d then return false, why or "The league server isn't answering. Try again in a minute." end
	folder:SetAttribute("Status", status)
	return true, d.message
end
local function invite(p, name, back)
	name = string.match(name or "", "^@?([%w_]+)$")
	if not name or #name < 3 or #name > 20 then return false, "Type a Roblox username." end
	local ok, id = pcall(Players.GetUserIdFromNameAsync, Players, name)
	if not ok or not id then return false, "There's no Roblox player called " .. name .. "." end
	if alone then return true, name .. (back and " is off the list" or " is invited") .. " (Studio test)." end
	local d, _, why = Link.post("/v1/hub/action", {user = tostring(p.UserId), action = back and "facility_uninvite" or "facility_invite", teamId = team.id, guestId = tostring(id), name = name, staff = Link.isStaff(p)})
	if not d then return false, why or "The league server isn't answering. Try again in a minute." end
	return true, d.message
end
-- who a command is for: nobody named = yourself, "all", "guests", "team", or the start of a name
local function who(p, text)
	text = string.lower(string.match(text or "", "^%s*@?(.-)%s*$"))
	if text == "" or text == "me" then return {p} end
	local out = {}
	for _, q in ipairs(Players:GetPlayers()) do
		if text == "all" or text == "guests" and role(q) == "guest" or text == "team" and p.Team and q.Team == p.Team
			or string.sub(string.lower(q.Name), 1, #text) == text or string.sub(string.lower(q.DisplayName), 1, #text) == text then table.insert(out, q) end
	end
	return out
end
local function move(side)
	return function(p, arg)
		local setup = RS:FindFirstChild("LeagueSetup")
		if setup and setup:GetAttribute("LeagueState") == "countdown" then return false, "The scrimmage is about to start." end
		local list, n = who(p, arg), 0
		for _, q in ipairs(list) do
			local now = q.Team and q.Team.Name
			if now == side or now == "Refs" or now == "Media" then continue end
			if now == "Home" or now == "Away" then TM.toFans(q, "team facility") end
			if side ~= "Fans" then TM.draftTo(q, side, "team facility") end
			n += 1
		end
		if #list == 0 then return false, "Nobody here matches that name." end
		return true, n == 1 and #list == 1 and list[1].Name .. " moved to " .. side .. "." or n .. " moved to " .. side .. "."
	end
end
local function practicing() if waiting() then return true end return false, "Not during a scrimmage." end
local function kick(p, arg)
	if string.match(arg or "", "^%s*$") then return false, "Say who: /kick name, or /kick guests." end
	local list, n = who(p, arg), 0
	for _, q in ipairs(list) do
		if q ~= p and (role(q) == "guest" or role(p) == "boss" and role(q) == "player") then
			toHub(q, "You were sent out of the " .. team.name .. " facility.")
			n += 1
		end
	end
	if n == 0 then return false, #list == 0 and "Nobody here matches that name." or "You can't send them out." end
	return true, n .. " sent back to the hub."
end
local HELP = {
	"/private  /scrim  /open: who can join",
	"/invite name  /uninvite name: one guest, for 12 hours",
	"/home name  /away name  /fans name: move someone (also all, guests, team)",
	"/give name: hand over the ball.  /center: ball to the middle",
	"/kick name: send someone back to the hub.  /hub: go back yourself",
	"Scrimmages: press LEAGUE SETUP. Admin commands such as :bring, :to and :respawn work too, :cmds lists them",
}
local COMMANDS
COMMANDS = {
	private = function(p) return setStatus(p, "private") end,
	scrim = function(p) return setStatus(p, "scrim") end,
	open = function(p) return setStatus(p, "open") end,
	invite = function(p, arg) return invite(p, arg) end,
	uninvite = function(p, arg) return invite(p, arg, true) end,
	home = move("Home"), away = move("Away"), fans = move("Fans"),
	give = function(p, arg)
		local ok, why = practicing()
		if not ok then return false, why end
		local q = who(p, arg)[1]
		if not q then return false, "Nobody here matches that name." end
		if not q.Team or q.Team.Name ~= "Home" and q.Team.Name ~= "Away" then return false, q.Name .. " isn't on Home or Away." end
		if not q.Character then return false, q.Name .. " is still loading." end
		BM.giveTo(q)
		return true, q.Name .. " has the ball."
	end,
	center = function()
		local ok, why = practicing()
		if not ok then return false, why end
		BM.cleanup()
		BM.spawnAt(Config.Field.Centre + Vector3.new(0, 3, 0), 0)
		return true, "Ball to the middle."
	end,
	kick = kick,
	hub = function(p) toHub(p) return true, STUDIO and "Travel only works in the published game." or "Heading to the hub." end,
	help = function(p)
		for _, line in ipairs(HELP) do say:FireClient(p, line) end
		return true
	end,
}
local FOR_ALL = {hub = true}
local last = {}
Players.PlayerRemoving:Connect(function(p) last[p] = nil end)
local function run(p, name, arg)
	local fn = type(name) == "string" and COMMANDS[name]
	if not fn then return false, "There's no such command." end
	if not team or not seen[p] then return false, "One moment, still checking the roster." end
	if not FOR_ALL[name] and not inCharge(p) then return false, "Only the " .. team.name .. " have commands here." end
	if last[p] and os.clock() - last[p] < 0.5 then return false, "One thing at a time." end
	last[p] = os.clock()
	arg = type(arg) == "string" and string.sub(arg, 1, 60) or ""
	local ran, ok, text = pcall(fn, p, arg)
	if not ran then warn("[Facility] /" .. name .. ": " .. tostring(ok)) return false, "That didn't work." end
	if ok and name ~= "help" then print("[Facility] " .. p.Name .. ": /" .. name .. " " .. arg) end
	return ok, text
end
rf.OnServerInvoke = function(p, name, arg) return run(p, name, arg) end

for name in pairs(COMMANDS) do
	local c = Instance.new("TextChatCommand")
	c.Name = "Facility_" .. name
	c.PrimaryAlias = "/" .. name
	c.Triggered:Connect(function(source, text)
		local p = Players:GetPlayerByUserId(source.UserId)
		if not p then return end
		local _, answer = run(p, name, string.match(text, "^%S+%s*(.-)%s*$"))
		if answer then say:FireClient(p, answer) end
	end)
	c.Parent = TextChatService
end
