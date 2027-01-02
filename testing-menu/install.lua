-- Adds the live schedule, FBL Hub and Draft Hall buttons to the join menu. Made by testing-menu/build.py.
local SSS, RS = game:GetService("ServerScriptService"), game:GetService("ReplicatedStorage")
local menu = game:GetService("StarterPlayer").StarterPlayerScripts:FindFirstChild("JoinMenu")
assert(menu, "This isn't Flickball Testing: no JoinMenu")
assert(not RS:FindFirstChild("MatchCenter") and not SSS:FindFirstChild("MenuBoard"), "Already installed")
local source = string.gsub(menu.Source, "\r\n", "\n")
local function swap(old, new)
	local a, b = string.find(source, old, 1, true)
	assert(a and not string.find(source, old, b + 1, true), "The menu has changed, nothing was touched: " .. string.sub(old, 1, 60))
	source = string.sub(source, 1, a - 1) .. new .. string.sub(source, b + 1)
end
swap([=[
	tutorial = "TUTORIAL",
]=], [=[
	tutorial = "TUTORIAL",
	hub = "FBL HUB",
	draft = "DRAFT HALL",
]=])
swap([=[
local function refit()
	local h = cam.ViewportSize.Y
	fit.Scale = math.clamp((h - 40) / 660, 0.5, 1.15)
end
refit()
cam:GetPropertyChangedSignal("ViewportSize"):Connect(refit)
col.Position = UDim2.new(0.5, 0, 0, 20)
]=], [=[
-- and the live schedule (RS.MatchCenter) goes beside it, as big as the room allows. Without room for it, the column stays in the middle
local games, logo
local function refit()
	local h, w = cam.ViewportSize.Y, gui.AbsoluteSize.X > 0 and gui.AbsoluteSize.X or cam.ViewportSize.X
	local short = h < 560
	if logo then logo.Size = short and UDim2.fromOffset(64, 64) or UDim2.fromOffset(150, 150) end
	fit.Scale = math.clamp((h - 40) / (short and 640 or 726), 0.5, 1.15)
	local colW, gap, edge = 420 * fit.Scale, short and 14 or 40, 16
	local room = w - colW - gap - edge * 2
	local size = math.min(short and 0.95 or fit.Scale, room / 440)
	local fits = games ~= nil and size >= 0.6
	if games then games.show(fits) end
	if not fits then col.Position = UDim2.new(0.5, 0, 0, 20) return end
	local left = (w - colW - gap - 440 * size) / 2
	col.Position = UDim2.fromOffset(left + colW / 2, 20)
	games.place(left + colW + gap, short and 12 or 48, math.min((h - (short and 24 or 96)) / size, 680), size)
end
cam:GetPropertyChangedSignal("ViewportSize"):Connect(refit)
gui:GetPropertyChangedSignal("AbsoluteSize"):Connect(refit)
]=])
swap([=[
local logo = Instance.new("ImageLabel")
]=], [=[
logo = Instance.new("ImageLabel")
]=])
swap([=[
local status = Instance.new("TextLabel")
]=], [=[
-- the other FBL games, side by side
local pair = Instance.new("Frame")
pair.Name = "Places" pair.LayoutOrder = 8 pair.Size = UDim2.fromOffset(360, 54) pair.BackgroundTransparency = 1 pair.Parent = col
local hubBtn = button("HubButton", 8, TEXT.hub, BTN_DARK)
local draftBtn = button("DraftButton", 8, TEXT.draft, BTN_DARK)
for k, b in ipairs({hubBtn, draftBtn}) do
	b.Size = UDim2.fromOffset(174, 54) b.TextSize = 22 b.Parent = pair
	b.AnchorPoint = Vector2.new(0.5, 0.5) b.Position = UDim2.fromOffset(k == 1 and 87 or 273, 27)
end

local status = Instance.new("TextLabel")
]=])
swap([=[
status.LayoutOrder = 8 status.Size = UDim2.fromOffset(420, 40)]=], [=[
status.LayoutOrder = 9 status.Size = UDim2.fromOffset(420, 76)]=])
swap([=[
status.FontFace = ITALIC status.TextSize = 26]=], [=[
status.FontFace = ITALIC status.TextYAlignment = Enum.TextYAlignment.Top status.TextSize = 22]=])
swap([=[
status.Parent = col

]=], [=[
status.Parent = col

-- the live schedule. The menu works as before if it can't load
local okGames, made = pcall(function()
	return require(RS:WaitForChild("MatchCenter", 10)).make(gui, function(ok, text)
		status.Text, status.TextColor3, status.Visible = text, ok and Color3.new(1, 1, 1) or YEL, true
	end)
end)
if okGames then games = made else warn("[JoinMenu] no schedule: " .. tostring(made)) end
refit()

]=])
swap([=[
	menuOpen = false
	RunService:Unbind]=], [=[
	menuOpen = false
	if games then games.close() games = nil end
	RunService:Unbind]=])
swap([=[
	for _, b in ipairs(buttons) do b.Visible = on end
]=], [=[
	for _, b in ipairs(buttons) do b.Visible = on end
	if games then
		if on then refit() else games.show(false) end
	end
]=])
swap([=[
tutBtn.Activated:Connect(function() onChoice("tutorial") end)]=], [=[
tutBtn.Activated:Connect(function() onChoice("tutorial") end)
hubBtn.Activated:Connect(function() if not busy and games then games.go("hub") end end)
draftBtn.Activated:Connect(function() if not busy and games then games.go("draft") end end)]=])
local board = Instance.new("Script") board.Name = "MenuBoard" board.Source = [=[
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
	if kind == "hub" then place, name = HUB, "the FBL Hub"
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
]=]
local center = Instance.new("ModuleScript") center.Name = "MatchCenter" center.Source = [=[
-- MatchCenter: the live schedule beside the join menu's buttons (StarterPlayerScripts.JoinMenu), in the same look.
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

-- gui: the menu. say(ok, text): shows a sentence under its buttons
function Center.make(gui, say)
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
		go:FireServer(kind, which)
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
		if g.arena or g.opensAt and now >= g.opensAt then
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
		for _, g in data.games do table.insert(g.live and live or (g.arena or g.opensAt and now >= g.opensAt) and open or later, g) end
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
]=]
menu.Source = source
board.Parent, center.Parent = SSS, RS
print("installed")
