-- SCHEDULE HEADLINE (league server): the TV headline while a scheduled game waits to start. Everybody in the server sees it:
-- the countdown to tip-off, whose starting lineup is still missing, and a request to delay the game.
-- The two teams' owners and coaches, and league staff, also get the DELAY button. The server checks every press
-- (ServerScriptService.LeagueSetup.ScheduledGames). It reads the Schedule... attributes of ReplicatedStorage.LeagueSetup.
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local UIS = game:GetService("UserInputService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local gui = script.Parent
local folder = RS:WaitForChild("LeagueSetup")
local rf = folder:WaitForChild("Request")
local clip = RS:WaitForChild("LeagueClipboard")

local C = Color3.fromRGB
local YEL, BLK, WHT = C(255, 196, 0), C(0, 0, 0), C(255, 255, 255)
local DARK, GREY, RED, GREEN = C(38, 38, 44), C(165, 165, 175), C(215, 45, 45), C(60, 200, 100)
local ITALIC = Font.new("rbxasset://fonts/families/GothamSSm.json", Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
local BOLD = Font.new("rbxasset://fonts/families/GothamSSm.json", Enum.FontWeight.Bold)
local LEFT = Enum.TextXAlignment.Left

local function new(class, props, parent)
	local i = Instance.new(class)
	for k, v in props do i[k] = v end
	i.Parent = parent
	return i
end
local function corner(o, r) new("UICorner", {CornerRadius = UDim.new(0, r)}, o) end
local function label(x, y, w, h, size, color, font, parent)
	return new("TextLabel", {Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundTransparency = 1, Text = "", TextSize = size, TextColor3 = color, FontFace = font,
		TextXAlignment = LEFT, TextTruncate = Enum.TextTruncate.AtEnd}, parent)
end

-- ===== the headline =====
local W, H = 700, 88
local root = new("Frame", {Name = "Headline", Size = UDim2.fromOffset(W, H), BackgroundColor3 = BLK, BackgroundTransparency = 0.08, BorderSizePixel = 0, Visible = false}, gui)
corner(root, 8)
new("UIStroke", {Color = YEL, Thickness = 2}, root)
local fit = new("UIScale", {Scale = 1}, root)
local clockBox = new("Frame", {Name = "Clock", Size = UDim2.fromOffset(150, H), BackgroundColor3 = YEL, BorderSizePixel = 0}, root)
corner(clockBox, 8)
local clockTop = label(0, 11, 150, 14, 12, BLK, ITALIC, clockBox)
local clockBig = label(0, 26, 150, 38, 36, BLK, ITALIC, clockBox)
local clockLow = label(0, 66, 150, 13, 11, BLK, BOLD, clockBox)
for _, l in {clockTop, clockBig, clockLow} do l.TextXAlignment = Enum.TextXAlignment.Center end
local tag = label(164, 8, 430, 13, 11, YEL, ITALIC, root)
local teams = {}
for i, side in {"Away", "Home"} do
	local x = 164 + (i - 1) * 264
	local name = label(x, 23, 250, 18, 15, WHT, ITALIC, root)
	local dot = new("Frame", {Name = side .. "Dot", Position = UDim2.fromOffset(x, 45), Size = UDim2.fromOffset(8, 8), BackgroundColor3 = RED, BorderSizePixel = 0}, root)
	corner(dot, 4)
	teams[side] = {name = name, dot = dot, state = label(x + 13, 42, 237, 14, 11, GREY, BOLD, root)}
end
local strip = new("Frame", {Name = "Strip", Position = UDim2.fromOffset(158, 61), Size = UDim2.fromOffset(W - 164, 22), BackgroundColor3 = WHT, BorderSizePixel = 0, ClipsDescendants = true}, root)
corner(strip, 4)
local news = label(8, 0, W - 180, 22, 12, BLK, BOLD, strip)
local hide = new("TextButton", {Name = "Hide", Position = UDim2.fromOffset(W - 26, 5), Size = UDim2.fromOffset(20, 16), BackgroundTransparency = 1, Text = "\u{2013}", TextColor3 = GREY, TextSize = 16, FontFace = BOLD}, root)
local small = new("TextButton", {Name = "Show", Size = UDim2.fromOffset(170, 28), BackgroundColor3 = YEL, Text = "", TextColor3 = BLK, TextSize = 13, FontFace = ITALIC, Visible = false}, gui)
corner(small, 6)

-- ===== the buttons above it: DELAY, and the answer to a request =====
local bar = new("Frame", {Name = "Buttons", Size = UDim2.fromOffset(W, 30), BackgroundTransparency = 1, Visible = false}, gui)
local barFit = new("UIScale", {Scale = 1}, bar)
local barList = new("UIListLayout", {FillDirection = Enum.FillDirection.Horizontal, Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder, HorizontalAlignment = Enum.HorizontalAlignment.Right}, bar)
local toast = new("TextLabel", {Name = "Notice", AnchorPoint = Vector2.new(0.5, 0), Position = UDim2.new(0.5, 0, 0, 120), Size = UDim2.fromOffset(440, 44), BackgroundColor3 = BLK, BackgroundTransparency = 0.1, TextColor3 = WHT,
	FontFace = BOLD, TextSize = 14, TextWrapped = true, Text = "", Visible = false}, gui)
corner(toast, 8)
new("UIStroke", {Color = YEL, Thickness = 2, ApplyStrokeMode = Enum.ApplyStrokeMode.Border}, toast)
local toastN = 0
local function say(text)
	toastN += 1
	local my = toastN
	toast.Text, toast.Visible = text, true
	task.delay(7, function() if toastN == my then toast.Visible = false end end)
end

local function at(k) return folder:GetAttribute(k) end
local function localTime(sec) return DateTime.fromUnixTimestamp(sec):FormatLocalTime("LT", "en-us") end
local function side() return player:GetAttribute("ScheduleSide") end
local function move()
	local ok, m = pcall(function() return HttpService:JSONDecode(at("ScheduleMove")) end)
	return ok and type(m) == "table" and m or nil
end
local open, sure, sending, drawn = false, nil, false, nil
local draw
local function send(what)
	if sending then return end
	sending = true
	local ok, res = pcall(function() return rf:InvokeServer("schedTime", what) end)
	sending, open, sure = false, false, nil
	say(ok and type(res) == "table" and (res.msg or res.err) or "Couldn't reach the server")
	draw()
end
local function drawButtons()
	local m, mine, staff = move(), side(), player:GetAttribute("ScheduleStaff")
	local list = {}
	local function add(text, color, fn, w) table.insert(list, {text, color, fn, w}) end
	if (mine or staff) and at("LeagueState") == "setup" then
		if m and m.by ~= mine or m and staff then
			add("ACCEPT", GREEN, function() send({action = "accept", offerId = m.id}) end, 90)
			add("DECLINE", RED, function() send({action = "decline", offerId = m.id}) end, 90)
		end
		if m and m.by == mine then add("TAKE BACK", DARK, function() send({action = "withdraw", offerId = m.id}) end, 100) end
		if not m and at("ScheduleStatus") == "scheduled" then
			local ask = mine and "ASK FOR " or "DELAY "
			if sure then
				add(mine and "YES, ASK TO POSTPONE" or "YES, POSTPONE IT", RED, function() send({action = "postpone"}) end, 180)
				add("CANCEL", DARK, function() sure = nil draw() end, 80)
			elseif open then
				for _, n in {5, 10, 15, 30} do add((n == 5 and ask or "") .. "+" .. n .. " MIN", YEL, function() send({action = "delay", minutes = n}) end, n == 5 and 130 or 80) end
				add("POSTPONE", RED, function() sure = true draw() end, 90)
				add("X", DARK, function() open = false draw() end, 30)
			else
				add("DELAY THE GAME", YEL, function() open = true draw() end, 140)
			end
		end
	end
	local key = #list .. tostring(m and m.id) .. tostring(sure)
	for _, b in list do key ..= b[1] end
	if key == drawn then return #list > 0 end -- (only when they change, so a press is never lost)
	drawn = key
	for _, b in bar:GetChildren() do if b:IsA("TextButton") then b:Destroy() end end
	for i, b in list do
		local o = new("TextButton", {Name = "B" .. i, LayoutOrder = i, Size = UDim2.fromOffset(b[4], 28), BackgroundColor3 = b[2], TextColor3 = (b[2] == YEL or b[2] == GREEN) and BLK or WHT, Text = b[1], TextSize = 12, FontFace = BOLD}, bar)
		corner(o, 6)
		o.Activated:Connect(b[3])
	end
	return #list > 0
end

local function clockText(s)
	s = math.max(0, math.ceil(s))
	if s >= 86400 then local d = math.floor(s / 86400) return d .. (d == 1 and " DAY" or " DAYS") end
	if s >= 3600 then return string.format("%d:%02d:%02d", s // 3600, s % 3600 // 60, s % 60) end
	return string.format("%d:%02d", s // 60, s % 60)
end
local function nameOf(s) return at("Schedule" .. s) or s end
local function manager(s)
	local id = at(s .. "Manager") or 0
	return id ~= 0 and Players:GetPlayerByUserId(id) or nil
end
local function headlines(left) -- what the white strip says, one after the other
	local owe = {}
	for _, s in {"Away", "Home"} do if not clip:GetAttribute(s .. "LineupFull") then table.insert(owe, s) end end
	local m = move()
	if at("ScheduleStatus") == "postponed" then return {"This game is postponed. Either team can offer a new time in the league menu."} end
	if m then
		local who = nameOf(m.by)
		return {who .. (m.postpone and " ask to postpone." or " ask to start at " .. localTime(m.at) .. ".") .. " It's up to " .. nameOf(m.by == "Home" and "Away" or "Home") .. " now."}
	end
	if at("LeagueState") == "countdown" then return {"Here we go! Players, get ready."} end
	local out = {}
	if #owe == 2 then
		table.insert(out, (left > 0 and "Both teams still owe a starting lineup. It's due by tip-off." or "The game starts once both teams hand in their starting lineup."))
	elseif #owe == 1 then
		table.insert(out, (left > 0 and "Waiting on the " or "The game starts once we have the ") .. nameOf(owe[1]) .. (left > 0 and " starting lineup. It's due by tip-off." or " starting lineup."))
	else
		table.insert(out, at("ScheduleAuto") and "Both lineups are in. The game starts by itself at tip-off." or "Both lineups are in. A ref or both Team Managers press START GAME.")
	end
	for _, s in owe do
		local p = manager(s)
		table.insert(out, p and (p.Name .. ", fill all 4 boxes on your CLIPBOARD.") or ("The " .. nameOf(s) .. " owner or coach isn't here yet."))
	end
	return out
end
local folded = false
draw = function()
	local st = at("LeagueState")
	local on = (at("ScheduleGameId") or "") ~= "" and (st == "setup" or st == "countdown") and not at("Scrimmage")
	root.Visible, small.Visible = on and not folded, on and folded
	if not on then bar.Visible = false open, sure = false, nil return end
	local buttons = drawButtons()
	bar.Visible = buttons and not folded
	-- where it goes: along the bottom like on TV, or at the top of a phone, where the thumbs are at the bottom
	local vp = gui.AbsoluteSize
	local phone = UIS.TouchEnabled or vp.X < 900
	local k = math.min(1, (vp.X - 20) / W, phone and 0.72 or (vp.X - 380) / W)
	fit.Scale, barFit.Scale = k, k
	barList.HorizontalAlignment = phone and Enum.HorizontalAlignment.Center or Enum.HorizontalAlignment.Right
	bar.Size = UDim2.fromOffset(phone and 560 or W, 30) -- (a phone's jump button is under the right end of the headline)
	local x, y = (vp.X - W * k) / 2, phone and 8 or vp.Y - H * k - 76
	local setup = player.PlayerGui:FindFirstChild("LeagueSetupUI")
	if not phone and setup and setup:FindFirstChild("Panel") and setup.Panel.Visible then -- next to the League Setup panel, or above it
		if vp.X >= 590 + W * k + 190 then x = math.max(x, 590) else y = 66 end
	end
	root.Position = UDim2.fromOffset(x, y)
	bar.Position = UDim2.fromOffset(x, y < 100 and y + H * k + 6 or y - 30 * k - 6)
	small.Position = UDim2.fromOffset((vp.X - 170) / 2, phone and 8 or vp.Y - 104)

	local left = (at("ScheduleAt") or 0) - workspace:GetServerTimeNow()
	local owing = not (clip:GetAttribute("HomeLineupFull") and clip:GetAttribute("AwayLineupFull"))
	local hot = false
	if at("ScheduleStatus") == "postponed" then
		clockTop.Text, clockBig.Text, clockLow.Text = "THIS GAME IS", "LATER", "POSTPONED"
	elseif st == "countdown" then
		clockTop.Text, clockBig.Text, clockLow.Text = "STARTING IN", clockText((at("CountdownEndsAt") or 0) - workspace:GetServerTimeNow()), "GAME ON"
	elseif left > 0 then
		clockTop.Text, clockBig.Text, clockLow.Text = "TIP-OFF IN", clockText(left), localTime(at("ScheduleAt"))
		hot = owing and left <= 300
	else
		clockTop.Text, clockBig.Text, clockLow.Text = "IT'S", "GAME TIME", owing and "WAITING FOR LINEUPS" or "READY"
		hot = owing
	end
	clockBig.TextSize = #clockBig.Text > 7 and 23 or (#clockBig.Text > 5 and 30 or 36)
	clockBox.BackgroundColor3 = hot and RED or YEL
	for _, l in {clockTop, clockBig, clockLow} do l.TextColor3 = hot and WHT or BLK end
	small.Text = clockTop.Text .. " " .. clockBig.Text
	local week = at("ScheduleWeek") or 0
	tag.Text = string.upper(tostring(at("Season") or "")) .. (week > 0 and "  |  WEEK " .. week or "") .. "  |  PLAYERS HERE: " .. (at("ScheduleAwayHere") or "") .. " - " .. (at("ScheduleHomeHere") or "")
	for s, t in teams do
		local full = clip:GetAttribute(s .. "LineupFull")
		t.name.Text = (s == "Home" and "AT  " or "") .. string.upper(nameOf(s))
		t.dot.BackgroundColor3 = full and GREEN or RED
		t.state.Text, t.state.TextColor3 = full and "LINEUP IN" or "LINEUP NEEDED", full and GREEN or WHT
	end
	local list = headlines(left)
	news.Text = list[math.floor(os.clock() / 6) % #list + 1]
end
hide.Activated:Connect(function() folded = true draw() end)
small.Activated:Connect(function() folded = false draw() end)

-- a sentence from the server for this player only, like "That game's arena opens in 2 hours"
local function heard()
	local ok, n = pcall(function() return HttpService:JSONDecode(player:GetAttribute("ScheduleNotice")) end)
	if ok and type(n) == "table" and n.text then say(n.text) end
end
player:GetAttributeChangedSignal("ScheduleNotice"):Connect(heard)
if player:GetAttribute("ScheduleNotice") then heard() end

while true do
	draw()
	task.wait(0.25)
end
