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
