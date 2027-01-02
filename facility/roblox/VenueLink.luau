-- VenueLink: how an arena or a team facility talks to the league server (POST /v1/venues/..., see docs/VENUES-API.md).
-- The key is the experience secret "fbl_game_key": never write it in a script, and never require this from the client.
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")
local ServerStorage = game:GetService("ServerStorage")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local SSS = game:GetService("ServerScriptService")

local SERVER_URL = "https://pha-league-server-production-19293b7d.up.railway.app" -- FBL's league server. "" turns this off
local SECRET_NAME = "fbl_game_key"
local GROUP_ID, STAFF_RANK = 1179765, 11 -- above "Team Owners" (10): an owner is not staff in another team's facility

local Link = {}

-- Studio only: a StringValue "LeagueServerTest" in ServerStorage (Value = key, attribute Url) points at a test server.
local warned = false
local function target()
	if RunService:IsStudio() then
		local test = ServerStorage:FindFirstChild("LeagueServerTest")
		if test then return test:GetAttribute("Url"), test.Value end
		return nil -- a play-test never reaches the real league server
	end
	if SERVER_URL == "" then return nil end
	local ok, secret = pcall(function() return HttpService:GetSecret(SECRET_NAME) end)
	if ok and secret then return SERVER_URL, secret end
	if not warned then warned = true warn("[VenueLink] can't read the \"" .. SECRET_NAME .. "\" secret, so the hub doesn't see this server") end
	return nil
end
function Link.ready() return target() ~= nil end

-- returns the answer, or nil with the status code (0 = no answer at all) and the league server's sentence
function Link.post(path, body)
	local url, key = target()
	if not url then return nil, 0 end
	local ok, r = pcall(function()
		return HttpService:RequestAsync({Url = url .. path, Method = "POST", Headers = {["Content-Type"] = "application/json", ["X-FBL-Game-Key"] = key}, Body = HttpService:JSONEncode(body)})
	end)
	if not ok then return nil, 0 end
	local read, data = pcall(HttpService.JSONDecode, HttpService, r.Body)
	data = read and type(data) == "table" and data or nil
	if r.Success then return data or {}, r.StatusCode end
	return nil, r.StatusCode, data and data.message
end

local ranks = {}
function Link.isStaff(p)
	if ranks[p] == nil then
		local ok, rank = pcall(p.GetRankInGroup, p, GROUP_ID)
		if not ok or not p.Parent then return false end
		ranks[p] = rank >= STAFF_RANK
	end
	return ranks[p]
end
Players.PlayerRemoving:Connect(function(p) ranks[p] = nil end)

-- the game as the hub shows it, or nil when no teams are picked yet
local function gameNow()
	local setup = RS:FindFirstChild("LeagueSetup")
	local sb = RS:FindFirstChild("ScoreboardRemotes") and RS.ScoreboardRemotes:FindFirstChild("sbData")
	if not setup or not sb then return nil end
	local Franchises = require(SSS.GameDirector.Franchises)
	local function name(side)
		local f = Franchises.get(setup:GetAttribute(side .. "Team") or "")
		return f and f.name or ""
	end
	local home, away = name("Home"), name("Away")
	local live = setup:GetAttribute("LeagueState") == "live"
	local id = setup:GetAttribute("ScheduleGameId") or "" -- the schedule's own ID, "" for a game set up by hand
	if not live and (home == "" or away == "") then return nil end
	local d = _G.GameDirector
	local period = d and d.period or 0
	return {
		live = live, home = home, away = away,
		scheduleId = id ~= "" and id or nil,
		reserved = game.PrivateServerId ~= "" and game.PrivateServerOwnerId == 0 and not workspace:GetAttribute("TeamFacility") or nil, -- a game's own server: joined by its game, never by JobId
		scrimmage = setup:GetAttribute("Scrimmage") == true or setup:GetAttribute("Season") == "Scrimmage",
		homeScore = sb.HomeScore.Value, awayScore = sb.AwayScore.Value,
		clock = live and (period >= 3 and "Overtime" or period == 2 and "2nd half" or period == 1 and "1st half") or "",
	}
end

-- what the hub's list needs to know about this server
function Link.report(kind, extra)
	local list = {}
	for _, p in ipairs(Players:GetPlayers()) do
		table.insert(list, {id = tostring(p.UserId), name = p.Name, staff = Link.isStaff(p)})
	end
	local ok, g = pcall(gameNow)
	local body = {job = game.JobId ~= "" and game.JobId or "studio", kind = kind, place = tostring(game.PlaceId), max = Players.MaxPlayers, players = list, game = ok and g or nil}
	for k, v in pairs(extra or {}) do body[k] = v end
	return body
end

-- calls fn every 20 seconds, and a second after anyone joins or leaves. Roblox allows 500 requests a minute; this is about 3
function Link.every(fn)
	local due = true
	local function soon() task.delay(1, function() due = true end) end
	Players.PlayerAdded:Connect(soon)
	Players.PlayerRemoving:Connect(soon)
	task.spawn(function()
		local last = -math.huge
		while true do
			if due or os.clock() - last >= 20 then
				due, last = false, os.clock()
				local ok, why = pcall(fn)
				if not ok then warn("[VenueLink] " .. tostring(why)) end
			end
			task.wait(0.5)
		end
	end)
	return soon
end

return Link
