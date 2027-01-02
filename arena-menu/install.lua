-- Adds the GAMES, HUB & DRAFT HALL panel to a COPY of the League Server. Run once in Edit (command bar). Made by arena-menu/build.py.
-- It only adds three scripts and changes none. SETTINGS opens the panel (the display options installer adds that row).
local SSS, RS, SG = game:GetService("ServerScriptService"), game:GetService("ReplicatedStorage"), game:GetService("StarterGui")
assert(game.PlaceId ~= 81668714713302, "This is the live League Server: not here")
assert(SSS:FindFirstChild("LeagueSetup"), "This isn't the League Server: no LeagueSetup")
assert(not SSS:FindFirstChild("MenuBoard") and not RS:FindFirstChild("MatchCenter") and not SG:FindFirstChild("GamesMenuUI"), "Already installed")
local function add(class, name, source, parent)
	local o = Instance.new(class)
	o.Name, o.Source = name, source
	o.Parent = parent
end
add("Script", "MenuBoard", [=[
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
]=], SSS)
add("ModuleScript", "MatchCenter", [=[
-- MatchCenter (League Server): the list of games in the GAMES panel (StarterGui.GamesMenuUI). Made from Testing's by arena-menu/build.py, so change it there.
-- One list: games being played, games whose arena is open, games to come, then other open arenas. MenuBoard on the server feeds it.
local Storage = game:GetService("ReplicatedStorage")
local Http = game:GetService("HttpService")

local YEL, GREEN, RED, WHITE = Color3.fromRGB(255, 196, 0), Color3.fromRGB(46, 160, 90), Color3.fromRGB(214, 48, 49), Color3.new(1, 1, 1)
local PANEL, CARD, QUIET = Color3.fromRGB(16, 16, 20), Color3.fromRGB(36, 36, 44), Color3.fromRGB(190, 192, 200)
local INK = Color3.fromRGB(16, 22, 38)
local GOTHAM = "rbxasset://fonts/families/GothamSSm.json"
local ITALIC = Font.new(GOTHAM, Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
local BOLD, PLAIN = Font.new(GOTHAM, Enum.FontWeight.Bold), Font.new(GOTHAM, Enum.FontWeight.Medium)
local LEFT, MID, RIGHT = Enum.TextXAlignment.Left, Enum.TextXAlignment.Center, Enum.TextXAlignment.Right
local W, HEAD, ROW, IN = 440, 52, 108, 416 -- panel, its title, a game, and the cards inside

local Center = {}

local function make(class, props, parent)
	local o = Instance.new(class)
	for k, v in props do o[k] = v end
	o.Parent = parent
	return o
end
local function round(o, r) make("UICorner", { CornerRadius = UDim.new(0, r) }, o) return o end
local function box(parent, x, y, w, h, c) return make("Frame", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = c, BorderSizePixel = 0 }, parent) end
local function words(parent, x, y, w, h, size, font, c, align, str)
	return make("TextLabel", { Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundTransparency = 1, FontFace = font, TextSize = size, TextColor3 = c, TextXAlignment = align, TextTruncate = Enum.TextTruncate.AtEnd, Text = str or "" }, parent)
end
local function press(parent, name, x, y, w, h, c, str, fn)
	local b = round(make("TextButton", { Name = name, Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = c, BorderSizePixel = 0, AutoButtonColor = fn ~= nil, Text = "" }, parent), 10)
	words(b, 4, 0, w - 8, h, 20, ITALIC, fn and WHITE or QUIET, MID, str)
	if fn then b.Activated:Connect(fn) end
	return b
end
local function color(s, other)
	local ok, c = pcall(Color3.fromHex, s or "")
	return ok and s and c or other
end
local function onto(c) return .299 * c.R + .587 * c.G + .114 * c.B > .6 and INK or WHITE end
local function left(ms)
	local m = math.max(0, math.ceil(ms / 60000))
	if m < 1 then return "now" end
	if m < 60 then return "in " .. m .. " min" end
	local h = m // 60
	if h < 24 then return "in " .. h .. " h" .. (m % 60 > 0 and " " .. m % 60 .. " min" or "") end
	return "in " .. h // 24 .. (h // 24 == 1 and " day" or " days")
end
local function when(ms, f) return DateTime.fromUnixTimestampMillis(ms):FormatLocalTime(f, "en-us") end -- the player's own time zone

-- gui: the menu. say(ok, text): shows a sentence under its buttons. ask(fn): runs fn, after a question if leaving now would hurt
function Center.make(gui, say, ask)
	local news, go = Storage:WaitForChild("MenuBoard", 10), Storage:WaitForChild("MenuGo", 10)
	assert(news and go, "MenuBoard isn't running on the server")
	local root = round(make("Frame", { Name = "MatchCenter", Size = UDim2.fromOffset(W, 500), BackgroundColor3 = PANEL, BackgroundTransparency = .12, BorderSizePixel = 0, Active = true }, gui), 14)
	make("UIStroke", { Thickness = 2.5, Color = YEL, Transparency = .35 }, root)
	local scale = make("UIScale", {}, root)
	words(root, 18, 0, 200, HEAD, 26, ITALIC, YEL, LEFT, "GAMES")
	local side = words(root, W - 228, 0, 210, HEAD, 16, BOLD, WHITE, RIGHT)
	local list = make("ScrollingFrame", { Position = UDim2.fromOffset(12, HEAD), Size = UDim2.fromOffset(W - 12, 400), BackgroundTransparency = 1, BorderSizePixel = 0, ScrollBarThickness = 5, ScrollBarImageColor3 = YEL, CanvasSize = UDim2.new(), AutomaticCanvasSize = Enum.AutomaticSize.Y, ScrollingDirection = Enum.ScrollingDirection.Y }, root)
	make("UIListLayout", { SortOrder = Enum.SortOrder.LayoutOrder, Padding = UDim.new(0, 8) }, list)

	local data, got, off, drawn = nil, false, 0, nil -- the board, whether anything came yet, and the league server's clock minus ours
	local trip = 0
	local links = {}
	table.insert(links, go.OnClientEvent:Connect(function(ok, text)
		trip += 1
		local mine = trip
		say(ok, text)
		if not ok then trip = 0 return end
		task.delay(12, function() if trip == mine then trip = 0 say(false, "That didn't work. Try again in a moment!") end end) -- still here
	end))
	local function head(kind, which)
		if trip ~= 0 then return end -- already on the way
		ask(function() if trip == 0 then go:FireServer(kind, which) end end)
	end

	local order, tall, most = 0, 0, 500 -- how tall the list is, and the most room the panel may take
	local function fit() -- a short list gets a short panel
		local h = math.min(most, HEAD + tall + 12)
		root.Size, list.Size = UDim2.fromOffset(W, h), UDim2.fromOffset(W - 12, h - HEAD - 12)
	end
	local function row(h, clear)
		order += 1
		tall += h + (order > 1 and 8 or 0)
		return round(make("Frame", { Size = UDim2.fromOffset(IN, h), BackgroundColor3 = CARD, BackgroundTransparency = clear and 1 or .1, BorderSizePixel = 0, LayoutOrder = order }, list), 10)
	end
	local function label(str) words(row(22, true), 6, 0, IN - 12, 22, 15, BOLD, YEL, LEFT, str) end
	local function note(str, more)
		local r = row(104)
		words(r, 16, 18, IN - 32, 28, 22, ITALIC, WHITE, MID, str)
		words(r, 16, 50, IN - 32, 40, 16, PLAIN, QUIET, MID, more).TextWrapped = true
	end
	local function team(r, y, t, score)
		local c = color(t.color, INK)
		local chip = round(box(r, 12, y, 50, 26, c), 6)
		make("UIStroke", { Thickness = 1.5, Color = color(t.color2, WHITE), Transparency = .2 }, chip)
		words(chip, 0, 0, 50, 26, 14, BOLD, onto(c), MID, t.id)
		words(r, 72, y, score and 190 or 214, 26, #t.name > 22 and 14 or score and 16 or 17, BOLD, WHITE, LEFT, t.name)
		if score then words(r, 264, y, 34, 26, 20, ITALIC, YEL, RIGHT, tostring(score)) end
	end
	local function game(g, now)
		local r = row(ROW)
		if g.live then
			local tag = round(box(r, 12, 9, 50, 20, RED), 6)
			words(tag, 0, 0, 50, 20, 13, BOLD, WHITE, MID, "LIVE")
			words(r, 74, 9, 180, 20, 15, BOLD, WHITE, LEFT, g.clock ~= "" and g.clock or "Being played")
		else
			words(r, 14, 9, 270, 20, 15, BOLD, WHITE, LEFT, g.at and when(g.at, "ddd, MMM D") .. "   " .. when(g.at, "h:mm A") or "Time to be set")
		end
		team(r, 38, g.away, g.live and g.awayScore)
		team(r, 72, g.home, g.live and g.homeScore)
		if g.here then
			words(r, IN - 142, 46, 130, 44, 15, BOLD, YEL, RIGHT, "YOU'RE HERE")
		elseif g.arena or g.opensAt and now >= g.opensAt then
			words(r, IN - 142, 9, 130, 20, 14, PLAIN, QUIET, RIGHT, g.arena and g.arena.online .. " of " .. g.arena.max .. " in" or left(g.at - now))
			press(r, "Join " .. g.id, IN - 112, 44, 100, 48, GREEN, "JOIN", function() head("game", g.id) end)
		elseif g.at then
			words(r, IN - 142, 9, 130, 20, 14, PLAIN, QUIET, RIGHT, left(g.at - now))
			if g.opensAt and g.opensAt - now < 864e5 then
				words(r, IN - 122, 46, 110, 20, 14, PLAIN, QUIET, RIGHT, "Join opens")
				words(r, IN - 122, 66, 110, 22, 16, BOLD, WHITE, RIGHT, when(g.opensAt, "h:mm A"))
			end
		end
	end
	local function arena(a, n)
		local r = row(64)
		local g, full = a.game, a.max > 0 and a.online >= a.max
		local what = "No teams picked yet"
		if g then what = (g.scrimmage and "Scrimmage: " or "") .. g.away .. (g.live and " " .. g.awayScore .. " - " .. g.homeScore .. " " or " at ") .. g.home end
		words(r, 14, 10, IN - 140, 22, 17, BOLD, WHITE, LEFT, "Arena " .. n .. "   " .. a.online .. " of " .. a.max .. " in")
		words(r, 14, 33, IN - 140, 20, 14, PLAIN, QUIET, LEFT, what)
		press(r, "Arena " .. n, IN - 112, 10, 100, 44, full and PANEL or GREEN, full and "FULL" or "JOIN", not full and function() head("arena", a.job) end or nil)
	end

	local function fill()
		local keep = list.CanvasPosition
		for _, c in list:GetChildren() do if c:IsA("Frame") then c:Destroy() end end
		order, tall, side.Text = 0, 0, ""
		if not data then
			if got then note("NO SCHEDULE RIGHT NOW", "It comes back here by itself.") else note("LOADING", "Getting the schedule") end
			return
		end
		local now = DateTime.now().UnixTimestampMillis + off
		local live, open, later, others = {}, {}, {}, {}
		for _, g in data.games do table.insert(g.live and live or (g.here or g.arena or g.opensAt and now >= g.opensAt) and open or later, g) end
		for _, a in data.arenas do if a.job and not a.gameId then table.insert(others, a) end end
		side.Text = #live > 0 and #live .. " live now" or data.season.name
		for _, part in { { "LIVE NOW", live }, { "DOORS OPEN", open }, { "COMING UP", later } } do
			if #part[2] > 0 then
				label(part[1])
				for _, g in part[2] do game(g, now) end
			end
		end
		if #data.games == 0 then
			if not data.season.started then note(string.upper(data.season.name) .. " IS COMING", "Game times show up here once the season starts.")
			elseif data.nextRelease then note("NO GAMES YET", "Week " .. data.nextRelease.week .. " comes out " .. when(data.nextRelease.at, "ddd, MMM D") .. ".")
			else note("NO GAMES COMING UP", "New game times show up here by themselves.") end
		end
		if #others > 0 then
			label("OPEN ARENAS")
			for n, a in others do arena(a, n) end
		end
		list.CanvasPosition = keep
	end
	local function draw()
		fill()
		fit()
	end
	table.insert(links, news.OnClientEvent:Connect(function(d)
		data, got = d or nil, true
		local key = "down"
		if d then
			off = d.now - DateTime.now().UnixTimestampMillis
			key, d.now = d.now // 60000, nil -- the times count down by the minute
			key ..= Http:JSONEncode(d)
		end
		if key ~= drawn then drawn = key draw() end -- drawing again would take a button away from under somebody's finger
	end))
	draw()
	news:FireServer()

	local panel = { go = head }
	function panel.show(on) root.Visible = on end
	-- h: how tall the panel is before scaling
	function panel.place(x, y, h, size)
		root.Position, scale.Scale, most = UDim2.fromOffset(x, y), size, h
		fit()
	end
	function panel.close()
		for _, c in links do c:Disconnect() end
		root:Destroy()
	end
	return panel
end
return Center
]=], RS)
local ui = Instance.new("ScreenGui")
ui.Name, ui.ResetOnSpawn, ui.DisplayOrder, ui.ZIndexBehavior = "GamesMenuUI", false, 98, Enum.ZIndexBehavior.Sibling
add("LocalScript", "Client", [=[
-- GAMES, HUB & DRAFT HALL (League Server): the league's other games, and the way to them, the FBL Hub and the Draft Hall.
-- It stays hidden and has no button of its own: SETTINGS opens it with PlayerGui.OpenGamesMenu:Fire().
-- The list is ReplicatedStorage.MatchCenter, and the server side is ServerScriptService.MenuBoard.
-- Someone who is part of a game that has started is asked first, so one wrong tap can't take them out of it.
local RS = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")
local player = Players.LocalPlayer
local gui = script.Parent
local Center = require(RS:WaitForChild("MatchCenter"))

local YEL, BLK, WHT = Color3.fromRGB(255, 196, 0), Color3.new(), Color3.new(1, 1, 1)
local DARK, GREEN, RED = Color3.fromRGB(38, 38, 44), Color3.fromRGB(46, 160, 90), Color3.fromRGB(214, 48, 49)
local GOTHAM = "rbxasset://fonts/families/GothamSSm.json"
local ITALIC = Font.new(GOTHAM, Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
local BOLD = Font.new(GOTHAM, Enum.FontWeight.Bold)
local W, TOP = 440, 54 -- the list's width and the buttons above it

local function make(class, props, parent)
	local o = Instance.new(class)
	for k, v in props do o[k] = v end
	o.Parent = parent
	return o
end
local function button(name, x, y, w, h, color, ink, str, parent, fn)
	local b = make("TextButton", { Name = name, Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = color, BorderSizePixel = 0, Text = str, TextColor3 = ink, TextSize = 18, FontFace = ITALIC }, parent)
	make("UICorner", { CornerRadius = UDim.new(0, 10) }, b)
	make("UIStroke", { Thickness = 2, Color = YEL, Transparency = .35, ApplyStrokeMode = Enum.ApplyStrokeMode.Border }, b)
	b.Activated:Connect(fn)
	return b
end

---------------------------------------------------------------- the question before leaving a game
local shade = make("TextButton", { Name = "Leave", Size = UDim2.fromScale(1, 1), BackgroundColor3 = BLK, BackgroundTransparency = .45, BorderSizePixel = 0, Text = "", AutoButtonColor = false, Visible = false, ZIndex = 50 }, gui)
local card = make("Frame", { AnchorPoint = Vector2.new(.5, .5), Position = UDim2.fromScale(.5, .5), Size = UDim2.fromOffset(380, 176), BackgroundColor3 = Color3.fromRGB(16, 16, 20), BorderSizePixel = 0 }, shade)
make("UICorner", { CornerRadius = UDim.new(0, 14) }, card)
make("UIStroke", { Thickness = 2.5, Color = YEL }, card)
make("TextLabel", { Position = UDim2.fromOffset(20, 16), Size = UDim2.fromOffset(340, 28), BackgroundTransparency = 1, Text = "LEAVE THIS GAME?", TextColor3 = YEL, TextSize = 24, FontFace = ITALIC }, card)
make("TextLabel", { Position = UDim2.fromOffset(20, 50), Size = UDim2.fromOffset(340, 48), BackgroundTransparency = 1, Text = "It has already started, and the game would go on without you.", TextColor3 = WHT, TextSize = 16, FontFace = BOLD, TextWrapped = true }, card)
local yes
button("Stay", 20, 112, 164, 46, GREEN, WHT, "STAY", card, function() shade.Visible, yes = false, nil end)
button("LeaveNow", 196, 112, 164, 46, RED, WHT, "LEAVE", card, function()
	local f = yes
	shade.Visible, yes = false, nil
	if f then f() end
end)
local function playing()
	local setup = RS:FindFirstChild("LeagueSetup")
	local team = player.Team and player.Team.Name
	return setup ~= nil and (setup:GetAttribute("LeagueState") or "setup") ~= "setup" and (team == "Home" or team == "Away" or team == "Refs")
end
local function ask(fn)
	if not playing() then fn() return end
	yes, shade.Visible = fn, true
end

---------------------------------------------------------------- the panel, made the first time it's opened
local root, scale, panel, note, list
local token = 0
local function say(ok, text)
	token += 1
	local mine = token
	note.Text, note.TextColor3, note.Visible = text, ok and WHT or YEL, true
	task.delay(ok and 12 or 6, function() if token == mine then note.Visible = false end end)
end
local function fit()
	local s = gui.AbsoluteSize
	local size = math.clamp(math.min(s.Y / 900, (s.X - 16) / W), .75, 1)
	local side = s.X * .5 > W * size + 190 -- wide screens: beside STATS, STORE and SETTINGS. Small ones: in the middle
	local h = math.min(s.Y - (side and 60 or 16), 640 * size) / size
	scale.Scale = size
	root.AnchorPoint = side and Vector2.new(1, 1) or Vector2.new(.5, .5)
	root.Position = side and UDim2.new(1, -182, 1, -26) or UDim2.fromScale(.5, .5)
	panel.place(0, TOP, h - TOP, 1)
end
local function show(on)
	if on and not root then
		root = make("Frame", { Name = "Games", Size = UDim2.fromOffset(W, 600), BackgroundTransparency = 1, Visible = false }, gui)
		scale = make("UIScale", {}, root)
		note = make("TextLabel", { Name = "Note", AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, 8, 1, -8), Size = UDim2.fromOffset(W - 16, 46), ZIndex = 5, BackgroundColor3 = BLK, BackgroundTransparency = .1, BorderSizePixel = 0, Text = "", TextSize = 16, TextColor3 = WHT, FontFace = BOLD, TextWrapped = true, Visible = false }, root)
		make("UICorner", { CornerRadius = UDim.new(0, 10) }, note)
		panel = Center.make(root, say, ask)
		list = root.MatchCenter
		local function wrap() root.Size = UDim2.fromOffset(W, TOP + list.Size.Y.Offset) end -- a short list stays down by the buttons
		list:GetPropertyChangedSignal("Size"):Connect(wrap)
		wrap()
		button("Hub", 0, 0, 188, 44, DARK, WHT, "FBL HUB", root, function() panel.go("hub") end)
		button("Draft", 196, 0, 188, 44, DARK, WHT, "DRAFT HALL", root, function() panel.go("draft") end)
		button("Close", 392, 0, 48, 44, YEL, BLK, "X", root, function() show(false) end)
		gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
		fit()
	end
	if on then player:SetAttribute("OpenWindow", "games") end -- one window at a time, shared with STATS, STORE and SETTINGS
	if root then root.Visible = on end
	if not on then shade.Visible, yes = false, nil end
end
player:GetAttributeChangedSignal("OpenWindow"):Connect(function()
	if player:GetAttribute("OpenWindow") ~= "games" then show(false) end
end)
-- and it closes when the Play / Spectate panel is minimized, like they do
task.spawn(function()
	local director = player:WaitForChild("PlayerGui"):WaitForChild("GameDirectorUI", 30)
	if not director then return end
	director:GetAttributeChangedSignal("Minimized"):Connect(function()
		if director:GetAttribute("Minimized") == true then show(false) end
	end)
end)
-- SETTINGS looks for this to know there's something to open. Roblox clears it out of PlayerGui on every respawn, so it's made again
local function offer()
	local open = make("BindableEvent", { Name = "OpenGamesMenu" }, player:WaitForChild("PlayerGui"))
	open.Event:Connect(function() show(not (root and root.Visible)) end)
	open.AncestryChanged:Connect(function()
		if open.Parent then return end
		open:Destroy()
		task.defer(offer)
	end)
end
offer()
]=], ui)
ui.Parent = SG
print("installed")
