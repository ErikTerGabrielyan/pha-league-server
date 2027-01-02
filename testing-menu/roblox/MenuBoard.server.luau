-- MenuBoard: the live schedule on the main menu, and the trips to the arenas, the hub and the draft hall.
-- Reads the league server's public page GET /public/board (docs/VENUES-API.md). That needs no key, so this place doesn't hold one.
-- It only reads: nothing here touches play, results or the schedule. If the league server is down, the menu says so and the trips still work.
local Players = game:GetService("Players")
local Storage = game:GetService("ReplicatedStorage")
local Http = game:GetService("HttpService")
local Teleport = game:GetService("TeleportService")
local RunService = game:GetService("RunService")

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

local board, seen = nil, 0 -- the newest answer and when it came
local warned = false
local function look()
	local ok, d = pcall(ask)
	if ok and type(d) == "table" and type(d.games) == "table" and type(d.arenas) == "table" then
		board, seen, warned = d, os.clock(), false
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
local function travel(p, place, options, picked)
	trips[p] = { place = place, picked = picked }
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
	local place, job, data, name
	if kind == "hub" then place, name = HUB, "the FBL Front Office"
	elseif kind == "draft" then place, name = DRAFT, "the Draft Hall"
	elseif kind == "game" and type(which) == "string" then
		local g
		for _, x in board and board.games or {} do if x.id == which then g = x end end
		if not g then go:FireClient(p, false, "That game isn't on the schedule any more.") return end
		if not g.arena and (not g.opensAt or DateTime.now().UnixTimestampMillis < g.opensAt) then go:FireClient(p, false, "That game's arena isn't open yet.") return end
		-- Every scheduled game has a server of its own. The arena reads this ID, checks it and brings them there: it decides nothing else
		place, name, data = ARENA, g.away.name .. " at " .. g.home.name, { fblGame = g.id }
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
	if job then options.ServerInstanceId = job end
	if data then options:SetTeleportData(data) end
	travel(p, place, options, job and { data = data } or nil)
end)
Teleport.TeleportInitFailed:Connect(function(p, result, why)
	local trip = trips[p]
	if not trip then return end -- one of the menu's other buttons
	trips[p] = nil
	warn("[MenuBoard] travel: " .. result.Name .. " " .. tostring(why))
	if result == Enum.TeleportResult.GameFull then go:FireClient(p, false, "That server is full.") return end
	if trip.picked then -- that server just closed: any arena will do, and it still hears which game
		local options = Instance.new("TeleportOptions")
		if trip.picked.data then options:SetTeleportData(trip.picked.data) end
		travel(p, trip.place, options)
		return
	end
	go:FireClient(p, false, "Couldn't get you there. Try again in a moment.")
end)
Players.PlayerRemoving:Connect(function(p) trips[p], last[p] = nil, nil end)
