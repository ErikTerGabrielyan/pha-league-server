-- The FACILITY button and panel: who may come in, guests, the ball, and who is here. Same look as LEAGUE SETUP, above it.
-- The server (ServerScriptService.Facility) checks every press. Only the team and league staff see it; everyone gets a way back to the Front Office.
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local TextChatService = game:GetService("TextChatService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local gui = script.Parent
local folder = RS:WaitForChild("Facility")
local rf, say = folder:WaitForChild("Request"), folder:WaitForChild("Say")

local C = Color3.fromRGB
local YEL, BLK, WHT = C(255, 196, 0), C(0, 0, 0), C(255, 255, 255)
local DARK2, GREY = C(38, 38, 44), C(170, 170, 180)
local RED, GREEN = C(225, 55, 55), C(60, 200, 100)
local ITALIC = Font.new("rbxasset://fonts/families/GothamSSm.json", Enum.FontWeight.Heavy, Enum.FontStyle.Italic)
local HEAVY = Font.new("rbxasset://fonts/families/GothamSSm.json", Enum.FontWeight.Heavy)
local MEDIUM = Font.new("rbxasset://fonts/families/GothamSSm.json", Enum.FontWeight.Medium)
local LOGO = "rbxassetid://135531523389532"

local function new(class, props, parent)
	local i = Instance.new(class)
	for k, v in pairs(props) do i[k] = v end
	i.Parent = parent
	return i
end
local function corner(o, r) new("UICorner", {CornerRadius = UDim.new(0, r)}, o) end
local function edge(o) new("UIStroke", {Color = YEL, Thickness = 2, ApplyStrokeMode = Enum.ApplyStrokeMode.Border}, o) end
local function label(parent, x, y, w, h, text, size, color, font, align)
	return new("TextLabel", {Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundTransparency = 1, Text = text, TextSize = size, TextColor3 = color or WHT,
		FontFace = font or HEAVY, TextXAlignment = align or Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd}, parent)
end
local function btn(parent, x, y, w, h, text, fn, color, ink)
	local b = new("TextButton", {Name = text, Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BackgroundColor3 = color or DARK2, TextColor3 = ink or WHT, Text = text,
		FontFace = HEAVY, TextSize = 12, AutoButtonColor = true}, parent)
	corner(b, 4)
	b.Activated:Connect(fn)
	return b
end

---------------------------------------------------------------- the button
local button = new("TextButton", {Name = "FacilityButton", AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, 10, 1, -72), Size = UDim2.fromOffset(160, 40), BackgroundColor3 = BLK,
	BackgroundTransparency = 0.15, Text = "", AutoButtonColor = true}, gui)
corner(button, 10) edge(button)
new("ImageLabel", {Size = UDim2.fromOffset(30, 30), Position = UDim2.fromOffset(6, 5), BackgroundTransparency = 1, Image = LOGO, ScaleType = Enum.ScaleType.Fit}, button)
local bt = label(button, 40, 9, 88, 22, "FACILITY", 15, YEL, ITALIC, Enum.TextXAlignment.Center)
local plus = label(button, 132, 8, 20, 24, "+", 20, WHT, HEAVY, Enum.TextXAlignment.Center)

---------------------------------------------------------------- the panel
local PW, PH = 420, 424
local panel = new("Frame", {Name = "FacilityPanel", AnchorPoint = Vector2.new(0, 1), Size = UDim2.fromOffset(PW, PH), BackgroundColor3 = BLK, BackgroundTransparency = 0.05, Visible = false, ZIndex = 5}, gui)
corner(panel, 8) edge(panel)
local fitScale = new("UIScale", {}, panel)
local stripe = new("Frame", {Position = UDim2.fromOffset(10, 10), Size = UDim2.fromOffset(6, 20), BorderSizePixel = 0, BackgroundColor3 = YEL}, panel)
local title = label(panel, 24, 8, PW - 150, 24, "", 16, YEL, ITALIC)
local note = label(panel, 10, PH - 26, PW - 20, 18, "Type /help for the chat commands", 12, GREY, MEDIUM)
local token = 0
local function tell(ok, text)
	token += 1
	local mine = token
	note.Text, note.TextColor3 = text or "", ok and GREEN or RED
	task.delay(6, function() if token == mine then note.Text, note.TextColor3 = "Type /help for the chat commands", GREY end end)
end
local busy = false
local function ask(name, arg)
	if busy then return false end
	busy = true
	local ran, ok, text = pcall(function() return rf:InvokeServer(name, arg) end)
	busy = false
	tell(ran and ok, ran and text or "Couldn't reach the server")
	return ran and ok
end
btn(panel, PW - 122, 8, 112, 24, "FRONT OFFICE", function() ask("hub") end)

label(panel, 10, 40, 300, 16, "WHO CAN JOIN", 12, YEL, ITALIC)
local choices = {}
local cx = 10
for _, s in ipairs({{"private", "PRIVATE", "Team and guests", 112}, {"scrim", "LOOKING FOR A SCRIM", "Any league team", 164}, {"open", "OPEN", "Everyone", 112}}) do
	local CW = s[4]
	local b = btn(panel, cx, 58, CW, 42, "", function() ask(s[1]) end)
	cx += CW + 6
	b.Name = s[2]
	local a = label(b, 4, 5, CW - 8, 16, s[2], 11, WHT, HEAVY, Enum.TextXAlignment.Center)
	local c = label(b, 4, 22, CW - 8, 14, s[3], 11, GREY, MEDIUM, Enum.TextXAlignment.Center)
	choices[s[1]] = {b, a, c}
end

label(panel, 10, 108, 300, 16, "INVITE A GUEST FOR 12 HOURS", 12, YEL, ITALIC)
local box = new("TextBox", {Name = "Guest", Position = UDim2.fromOffset(10, 126), Size = UDim2.fromOffset(PW - 20 - 102, 30), BackgroundColor3 = DARK2, TextColor3 = WHT, PlaceholderText = "Roblox username",
	PlaceholderColor3 = GREY, Text = "", FontFace = MEDIUM, TextSize = 14, ClearTextOnFocus = false, TextXAlignment = Enum.TextXAlignment.Left}, panel)
corner(box, 4)
new("UIPadding", {PaddingLeft = UDim.new(0, 10), PaddingRight = UDim.new(0, 10)}, box)
btn(panel, PW - 106, 126, 96, 30, "INVITE", function() if ask("invite", box.Text) then box.Text = "" end end, YEL, BLK)

label(panel, 10, 164, 200, 16, "PRACTICE", 12, YEL, ITALIC)
for i, s in ipairs({{"GIVE ME BALL", "give", "me"}, {"CENTER BALL", "center"}, {"SHUFFLE", "shuffle"}, {"SWAP SIDES", "swap"}}) do
	btn(panel, 10 + (i - 1) * 101, 182, 97, 28, s[1], function() ask(s[2], s[3]) end).TextSize = 11
end

-- the list: who is here, the other teams, or the guests with an invite
local tab, tabs = "here", {}
local draw
for i, s in ipairs({{"here", "HERE NOW"}, {"teams", "SCRIMMAGES"}, {"guests", "GUESTS"}}) do
	tabs[s[1]] = btn(panel, 10 + (i - 1) * 134, 220, 132, 24, s[2], function() tab = s[1] draw() end)
	tabs[s[1]].TextSize = 11
end
local list = new("ScrollingFrame", {Position = UDim2.fromOffset(10, 250), Size = UDim2.fromOffset(PW - 20, PH - 250 - 30), BackgroundTransparency = 1, BorderSizePixel = 0, ScrollBarThickness = 4,
	ScrollBarImageColor3 = YEL, CanvasSize = UDim2.new(), AutomaticCanvasSize = Enum.AutomaticSize.Y}, panel)
new("UIListLayout", {Padding = UDim.new(0, 3), SortOrder = Enum.SortOrder.LayoutOrder}, list)

local WORD = {boss = "In charge", player = "Player", guest = "Guest"}
local open = false
local function read(name) -- a list the server keeps on the folder
	local ok, v = pcall(HttpService.JSONDecode, HttpService, folder:GetAttribute(name) or "[]")
	return ok and type(v) == "table" and v or {}
end
local function row(i, name)
	local r = new("Frame", {Name = name, LayoutOrder = i, Size = UDim2.fromOffset(PW - 28, 34), BackgroundColor3 = DARK2, BorderSizePixel = 0}, list)
	corner(r, 4)
	return r
end
local function empty(text) label(row(1, "Empty"), 8, 0, PW - 44, 34, text, 12, GREY, MEDIUM) end
local HAS = {private = "Private", scrim = "Wants a scrim", open = "Open"}
local function drawTeams(teams)
	local RANK = {asked_you = 1, go = 2, coming = 3, waiting = 4}
	local function rank(t) return RANK[t.scrim or ""] or t.status == "scrim" and 5 or t.online > 0 and 6 or 7 end
	table.sort(teams, function(a, b) local x, y = rank(a), rank(b) if x ~= y then return x < y end return a.name < b.name end)
	for i, t in ipairs(teams) do
		local r = row(i, t.name)
		label(r, 8, 2, 196, 18, t.name, 13, WHT, HEAVY)
		local say = t.scrim == "asked_you" and "Challenges you" or t.scrim == "go" and "Said yes" or t.scrim == "coming" and "Can join you here" or t.scrim == "waiting" and "Waiting for an answer" or HAS[t.status] or "Private"
		label(r, 8, 18, 196, 14, say .. (t.online > 0 and ", " .. t.online .. " there" or ""), 11, t.scrim and YEL or GREY, MEDIUM)
		if t.scrim == "asked_you" then
			btn(r, 212, 3, 84, 28, "ACCEPT", function() ask("accept", t.name) end, YEL, BLK).TextSize = 11
			btn(r, 300, 3, 88, 28, "DECLINE", function() ask("decline", t.name) end, BLK).TextSize = 11
		elseif t.scrim == "go" or not t.scrim and t.status ~= "private" and t.online > 0 then
			if not t.scrim then btn(r, 212, 3, 84, 28, "CHALLENGE", function() ask("challenge", t.name) end, BLK).TextSize = 10 end
			btn(r, 300, 3, 88, 28, "GO THERE", function() ask("go", t.name) end, YEL, BLK).TextSize = 11
		elseif not t.scrim then
			btn(r, 300, 3, 88, 28, "CHALLENGE", function() ask("challenge", t.name) end, BLK).TextSize = 11
		end
	end
	if #teams == 0 then empty("The other teams will show up here soon.") end
end
local function drawGuests(guests)
	for i, g in ipairs(guests) do
		local r = row(i, g.name)
		label(r, 8, 0, 190, 34, g.name, 13, WHT, HEAVY)
		label(r, 200, 0, 90, 34, g.minutes >= 60 and math.floor(g.minutes / 60) .. " h left" or g.minutes .. " min left", 11, GREY, MEDIUM)
		btn(r, 300, 3, 88, 28, "REMOVE", function() ask("uninvite", g.name) end, RED).TextSize = 11
	end
	if #guests == 0 then empty("Nobody has an invite right now.") end
end
function draw()
	local mine = player:GetAttribute("FacilityRole")
	local runs = mine == "boss" or mine == "player"
	local name = folder:GetAttribute("Name") or ""
	bt.Text = runs and "FACILITY" or "LEAVE"
	plus.Text = not runs and ">" or open and "\u{2013}" or "+"
	if not runs then open = false end
	panel.Visible = open
	if not open then return end
	title.Text = string.upper(name) .. " FACILITY"
	local ok, c = pcall(Color3.fromHex, folder:GetAttribute("Color") or "")
	stripe.BackgroundColor3 = ok and c or YEL
	for k, b in pairs(choices) do
		local on = folder:GetAttribute("Status") == k
		b[1].BackgroundColor3, b[2].TextColor3, b[3].TextColor3 = on and YEL or DARK2, on and BLK or WHT, on and BLK or GREY
	end
	for _, r in ipairs(list:GetChildren()) do if r:IsA("Frame") then r:Destroy() end end
	local all, teams, guests = Players:GetPlayers(), read("Teams"), read("Guests")
	local asking = 0
	for _, t in ipairs(teams) do if t.scrim == "asked_you" then asking += 1 end end
	tabs.here.Text = "HERE NOW: " .. #all
	tabs.teams.Text = asking > 0 and "SCRIMMAGES: " .. asking .. " NEW" or "SCRIMMAGES"
	tabs.guests.Text = "GUESTS: " .. #guests
	for k, b in pairs(tabs) do b.BackgroundColor3, b.TextColor3 = k == tab and YEL or DARK2, k == tab and BLK or WHT end
	if tab == "teams" then drawTeams(teams) return elseif tab == "guests" then drawGuests(guests) return end
	table.sort(all, function(a, b) return string.lower(a.Name) < string.lower(b.Name) end)
	for i, p in ipairs(all) do
		local r = row(i, p.Name)
		local his = p:GetAttribute("FacilityRole")
		label(r, 8, 0, 138, 34, p.Name, 13, WHT, HEAVY)
		label(r, 148, 0, 60, 34, WORD[his or ""] or "Joining", 11, GREY, MEDIUM)
		local side = p.Team and p.Team.Name
		for j, s in ipairs({"Home", "Away", "Fans"}) do
			local on = side == s
			btn(r, 206 + (j - 1) * 45, 3, 42, 28, string.upper(s), function() ask(string.lower(s), p.Name) end, on and YEL or BLK, on and BLK or WHT).TextSize = 10
		end
		if p ~= player and (his == "guest" or mine == "boss" and his == "player") then
			btn(r, 344, 3, 44, 28, "KICK", function() ask("kick", p.Name) end, RED).TextSize = 10
		end
	end
end
-- straight above LEAGUE SETUP and OFFICIALS, whichever of them this player has
local wasCovered = false
local function fit()
	local size = gui.AbsoluteSize
	local y = 26
	for _, n in ipairs({{"OfficialsUI", "OfficialsButton"}, {"LeagueSetupUI", "LeagueButton"}}) do
		local g = player.PlayerGui:FindFirstChild(n[1])
		local b = g and g:FindFirstChild(n[2])
		if b and b.Visible then y = math.max(y, size.Y - b.AbsolutePosition.Y + 6) end
	end
	button.Position = UDim2.new(0, 10, 1, -y)
	-- LEAGUE SETUP's panel opens over this button: step aside while it's up
	local setup = player.PlayerGui:FindFirstChild("LeagueSetupUI")
	local theirs = setup and setup:FindFirstChild("Panel")
	local covered = theirs ~= nil and theirs.Visible
	if covered and not wasCovered and open then open = false draw() end
	wasCovered = covered
	button.Visible = not covered
	local s = math.clamp((size.Y - 20) / PH, 0.5, 1)
	fitScale.Scale = s
	-- beside the buttons when there isn't room above them
	local above = size.Y - y - 46 >= PH * s + 4
	panel.Position = above and UDim2.new(0, 10, 1, -(y + 46)) or UDim2.new(0, 178, 1, -10)
end
local leaving = -10
button.Activated:Connect(function()
	local mine = player:GetAttribute("FacilityRole")
	if mine ~= "boss" and mine ~= "player" then -- visitors: press twice to leave
		if os.clock() - leaving < 3 then ask("hub") return end
		leaving = os.clock()
		bt.Text = "SURE?"
		task.delay(3, draw)
		return
	end
	open = not open
	fit()
	draw()
end)
say.OnClientEvent:Connect(function(text)
	local channels = TextChatService:FindFirstChild("TextChannels")
	local channel = channels and (channels:FindFirstChild("RBXSystem") or channels:FindFirstChild("RBXGeneral"))
	if channel then channel:DisplaySystemMessage("[Facility] " .. text) end
end)
local function watch(p)
	p:GetPropertyChangedSignal("Team"):Connect(draw)
	p:GetAttributeChangedSignal("FacilityRole"):Connect(draw)
end
for _, p in ipairs(Players:GetPlayers()) do watch(p) end
Players.PlayerAdded:Connect(function(p) watch(p) draw() end)
Players.PlayerRemoving:Connect(function() task.defer(draw) end)
folder.AttributeChanged:Connect(draw)
fit()
draw()
while true do
	task.wait(0.2)
	fit()
end
