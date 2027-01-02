-- MenuBoard (League Server): the other games in the GAMES panel (StarterGui.GamesMenuUI), and the trips to them, the hub and the draft hall.
-- Made from Testing's MenuBoard by arena-menu/build.py, so change it there.
-- Reads the league server's public page GET /public/board (docs/VENUES-API.md). That needs no key, so this place doesn't hold one.
-- It only reads: nothing here touches play, results or the schedule. If the league server is down, the menu says so and the trips still work.
local Players = game:GetService("Players")
local Storage = game:GetService("ReplicatedStorage")
local Http = game:GetService("HttpService")
local Teleport = game:GetService("TeleportService")
local RunService = game:GetService("RunService")
local SSS = game:GetService("ServerScriptService")

local SERVER = "https://pha-league-server-production-19293b7d.up.railway.app" -- FBL's league server
local ARENA = 81668714713302 -- Flickball League Server
local HUB = 105629288163081 -- FBL Hub
local DRAFT = 110943186131672 -- FBL Draft Hall
local GROUP, ARENA_RANK = 1179765, 1 -- the arena only lets in members of the FBL group, so tell them here
local EVERY = 10 -- seconds between looks at the league server

local news = Instance.new("RemoteEvent") news.Name = "MenuBoard" news.Parent = Storage -- to the menu: the newest board, or false when there is none
local go = Instance.new("RemoteEvent") go.Name = "MenuGo" go.Parent = Storage -- from the menu: where to. Back: whether it works, and a sentence

-- Studio only: a StringValue "MenuBoardTest" in ServerStorage holds a made-up board, so a play-test never asks the real league server.
local function ask()
	if RunService:IsStudio() then
		local test = game:GetService("ServerStorage"):FindFirstChild("MenuBoardTest")
		return test and Http:JSONDecode(test.Value) or nil
	end
	local r = Http:RequestAsync({ Url = SERVER .. "/public/board", Method = "GET" })
	if not r.Success then error("the league server answered " .. r.StatusCode) end
	return Http:JSONDecode(r.Body)
end

-- The game played right here is marked, and this arena is left out of the open ones
local function others(d)
	local setup = Storage:FindFirstChild("LeagueSetup")
	local mine = setup and setup:GetAttribute("ScheduleGameId") or ""
	for _, g in d.games do g.here = g.id == mine or g.arena ~= nil and g.arena.job == game.JobId and game.JobId ~= "" or nil end
	for i = #d.arenas, 1, -1 do if d.arenas[i].job == game.JobId then table.remove(d.arenas, i) end end
	return d
end
-- A scheduled game's own server: the league server knows its ID. Comes with the scheduled games (ServerScriptService.ArenaReport)
local function ownServer(p, id)
	local report = SSS:FindFirstChild("ArenaReport")
	local link = report and report:FindFirstChild("VenueLink")
	if not link then return nil, "This arena can't open that game's server yet." end
	local ok, d, code, why = pcall(function()
		local Link = require(link)
		return Link.post("/v1/arena/enter", { gameId = id, place = tostring(ARENA), staff = Link.isStaff(p) })
	end)
	if ok and d and type(d.serverId) == "string" then return d.serverId end
	if ok and (code == 404 or code == 409) and why then return nil, why end -- not open yet, or over
	return nil, "Couldn't reach the league server. Try again in a minute."
end

local board, seen = nil, 0 -- the newest answer and when it came
local warned = false
local function look()
	local ok, d = pcall(ask)
	if ok and type(d) == "table" and type(d.games) == "table" and type(d.arenas) == "table" then
		board, seen, warned = others(d), os.clock(), false
	else
		if not ok and not warned then warned = true warn("[MenuBoard] " .. tostring(d)) end
		if os.clock() - seen > 60 then board = nil end -- an old score is worse than none
	end
	news:FireAllClients(board or false)
end
task.spawn(function()
	while true do
		if #Players:GetPlayers() > 0 then look() end
		task.wait(EVERY)
	end
end)
news.OnServerEvent:Connect(function(p) if board or seen > 0 or warned then news:FireClient(p, board or false) end end) -- a menu that just opened

---------------------------------------------------------------- travel
-- What the menu sends is only looked up. Places come from this script, servers from the league server.
local trips, last = {}, {}
local function inGroup(p)
	local ok, rank = pcall(p.GetRankInGroupAsync, p, GROUP)
	return not ok or rank >= ARENA_RANK -- when Roblox doesn't say, the arena checks for itself
end
local function travel(p, place, options)
	trips[p] = true
	local ok, why = pcall(function() Teleport:TeleportAsync(place, { p }, options) end)
	if not ok then
		warn("[MenuBoard] travel: " .. tostring(why))
		trips[p] = nil
		go:FireClient(p, false, "Couldn't get you there. Try again in a moment.")
	end
end
go.OnServerEvent:Connect(function(p, kind, which)
	if last[p] and os.clock() - last[p] < 3 then return end
	last[p] = os.clock()
	local place, job, name, own
	if kind == "hub" then place, name = HUB, "the FBL Hub"
	elseif kind == "draft" then place, name = DRAFT, "the Draft Hall"
	elseif kind == "game" and type(which) == "string" then
		local g
		for _, x in board and board.games or {} do if x.id == which then g = x end end
		if not g then go:FireClient(p, false, "That game isn't on the schedule any more.") return end
		if g.here then go:FireClient(p, false, "You're already at that game.") return end
		if not g.arena and (not g.opensAt or DateTime.now().UnixTimestampMillis < g.opensAt) then go:FireClient(p, false, "That game's arena isn't open yet.") return end
		place, name, own = ARENA, g.away.name .. " at " .. g.home.name, g.id -- every scheduled game has a server of its own
		job = g.arena and g.arena.job or nil -- only when it's being played in an ordinary arena
	elseif kind == "arena" and type(which) == "string" then
		for _, a in board and board.arenas or {} do if a.job == which and tonumber(a.place) == ARENA then job = a.job end end
		if not job then go:FireClient(p, false, "That arena has closed.") return end
		place, name = ARENA, "the arena"
	else
		return
	end
	if place == ARENA and not inGroup(p) then go:FireClient(p, false, "Join the FBL Roblox group first to enter the arena. Just joined? Rejoin.") return end
	if RunService:IsStudio() then go:FireClient(p, false, "Travel only works in the published game.") return end
	if not p.Parent then return end
	go:FireClient(p, true, "Heading to " .. name)
	local options = Instance.new("TeleportOptions")
	if own and not job then
		local server, why = ownServer(p, own)
		if not p.Parent then return end
		if not server then go:FireClient(p, false, why) return end
		if server == game.PrivateServerId then go:FireClient(p, false, "You're already at that game.") return end
		options.ReservedServerId = server
	end
	if job then options.ServerInstanceId = job end
	travel(p, place, options)
end)
Teleport.TeleportInitFailed:Connect(function(p, result, why)
	if not trips[p] then return end -- one of the arena's own trips (ScheduledGames)
	trips[p] = nil
	warn("[MenuBoard] travel: " .. result.Name .. " " .. tostring(why))
	if result == Enum.TeleportResult.GameFull then go:FireClient(p, false, "That server is full.") return end
	go:FireClient(p, false, "Couldn't get you there. Try again in a moment.")
end)
Players.PlayerRemoving:Connect(function(p) trips[p], last[p] = nil, nil end)
