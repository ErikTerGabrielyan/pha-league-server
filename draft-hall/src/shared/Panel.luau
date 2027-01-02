--!strict
-- The control panel on an admin's or host's own screen. It only sends requests: the server checks every
-- one, so changing this script on a client gets nobody anything.
local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")

local Shared = script.Parent
local Screens = require(Shared.Screens)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color
local ActionFunction = Shared:WaitForChild("Remotes"):WaitForChild("Action") :: RemoteFunction

local Panel = {}

local W, H = 460, 646
local PAD = 14
local IW = W - PAD * 2 -- inner width

local state: any = nil
local role = "viewer"
local window: Frame? = nil
local opener: TextButton? = nil
local status: TextLabel? = nil
local statusToken = 0
local tabs: { [string]: { page: Frame, button: TextButton } } = {}
local refreshers: { () -> () } = {}
local frameSteps: { (number) -> () } = {}

local function say(text: string, good: boolean)
	if status then
		statusToken += 1
		local mine = statusToken
		status.Text = text
		status.TextColor3 = if good then C.good else C.bad
		task.delay(6, function()
			if statusToken == mine and status then
				status.Text = ""
			end
		end)
	end
end

local function act(name: string, arg: any?, done: string?)
	task.spawn(function()
		local sent, ok, message = pcall(function()
			return ActionFunction:InvokeServer(name, arg)
		end)
		if not sent then
			say("That didn't reach the server. Try again.", false)
		elseif not ok then
			say(message or "That didn't work.", false)
		else
			say(message or done or "Done.", true)
		end
	end)
end

-- ---------------------------------------------------------------- controls
local STYLES = {
	main = { C.accent, Util.ink(C.accent) },
	plain = { C.light, C.text },
	danger = { C.bad, C.white },
	on = { C.dark, C.white },
}

local function paint(b: TextButton, style: string)
	b.BackgroundColor3 = (STYLES :: any)[style][1]
	b.TextColor3 = (STYLES :: any)[style][2]
end

-- Changes when a logo turns out not to load, so lists that show logos know to draw themselves again.
local function logoKey(): number
	local n = 0
	for _ in Ui.broken do
		n += 1
	end
	return n
end

local function button(parent: Instance, text: string, x: number, y: number, w: number, h: number, style: string, click: () -> ()): TextButton
	local b = Ui.new("TextButton", {
		Text = text,
		Position = UDim2.fromOffset(x, y),
		Size = UDim2.fromOffset(w, h),
		BorderSizePixel = 0,
		FontFace = Ui.fonts.medium,
		TextSize = 18,
		AutoButtonColor = true,
	}, parent)
	paint(b, style)
	b.Activated:Connect(click)
	return b
end

-- Needs a second press within three seconds, for things people shouldn't do by accident.
local function sureButton(parent: Instance, text: string, x: number, y: number, w: number, h: number, style: string, click: () -> ()): TextButton
	local armed = 0
	local b: TextButton
	b = button(parent, text, x, y, w, h, style, function()
		if os.clock() - armed < 3 then
			armed = 0
			b.Text = text
			click()
			return
		end
		armed = os.clock()
		local mine = armed
		b.Text = "Sure?"
		task.delay(3, function()
			if armed == mine and b.Parent then
				b.Text = text
			end
		end)
	end)
	return b
end

local function field(parent: Instance, hint: string, x: number, y: number, w: number, submit: ((string) -> ())?): TextBox
	local box = Ui.new("TextBox", {
		PlaceholderText = hint,
		PlaceholderColor3 = C.muted,
		Text = "",
		Position = UDim2.fromOffset(x, y),
		Size = UDim2.fromOffset(w, 34),
		BackgroundColor3 = C.panel,
		BorderSizePixel = 0,
		TextColor3 = C.text,
		FontFace = Ui.fonts.regular,
		TextSize = 18,
		TextXAlignment = Enum.TextXAlignment.Left,
		TextTruncate = Enum.TextTruncate.AtEnd,
		ClearTextOnFocus = false,
	}, parent)
	Ui.new("UIPadding", { PaddingLeft = UDim.new(0, 10), PaddingRight = UDim.new(0, 10) }, box)
	if submit then
		box.FocusLost:Connect(function(enter)
			if enter then
				submit(box.Text)
			end
		end)
	end
	return box
end

local function caption(parent: Instance, text: string, y: number, x: number?, w: number?): TextLabel
	return Ui.text(parent, { Text = text, X = x or 0, Y = y, W = w or IW, Size = 22, Color = C.muted, Weight = "medium" })
end

local function scroller(parent: Instance, x: number, y: number, w: number, h: number): ScrollingFrame
	return Ui.new("ScrollingFrame", {
		Position = UDim2.fromOffset(x, y),
		Size = UDim2.fromOffset(w, h),
		BackgroundTransparency = 1,
		BorderSizePixel = 0,
		ScrollBarThickness = 5,
		ScrollBarImageColor3 = C.muted,
		CanvasSize = UDim2.new(),
		ScrollingDirection = Enum.ScrollingDirection.Y,
	}, parent)
end

local function clearList(list: ScrollingFrame)
	for _, c in list:GetChildren() do
		c:Destroy()
	end
end

-- ---------------------------------------------------------------- shared list of available players
local function playerList(parent: Instance, y: number, h: number, row: (Frame, any) -> ()): (() -> (), (number) -> ())
	local search = field(parent, "Search players", 0, y, IW)
	local list = scroller(parent, 0, y + 42, IW, h - 42)
	local shownFor: any, shownText: string? = nil, nil
	local function fill()
		if not state or (shownFor == state.prospects and shownText == search.Text) then
			return
		end
		shownFor, shownText = state.prospects, search.Text
		clearList(list)
		local want = string.lower(search.Text)
		local n = 0
		for _, p in state.prospects do
			if want == "" or string.find(string.lower(p.name), want, 1, true) then
				local r = Ui.box(list, 0, n * 50, IW - 10, 46, C.panel)
				Ui.head(r, 5, 5, 36, p.id)
				Ui.text(r, { Text = p.name, X = 50, Y = 2, W = 180, Size = 25, Fit = true })
				local line = if p.rookie then "New to FBL" elseif p.keeper then `{Util.commas(p.sv)} saves` else `{Util.commas(p.pts)} pts`
				Ui.text(r, { Text = `{if p.stars then Util.stars(p.stars) .. "★" else "Not rated"}, {line}`, X = 50, Y = 24, W = 180, Size = 19, Color = C.muted, Weight = "regular" })
				row(r, p)
				n += 1
			end
		end
		if n == 0 then
			caption(list, if want == "" then "Nobody is on the board. Add players on the Players tab." else "No one by that name on the board.", 6)
		end
		list.CanvasSize = UDim2.fromOffset(0, n * 50)
	end
	search:GetPropertyChangedSignal("Text"):Connect(fill)
	-- Moves the list down to make room above it. It still ends in the same place.
	local function shift(by: number)
		search.Position = UDim2.fromOffset(0, y + by)
		list.Position = UDim2.fromOffset(0, y + 42 + by)
		list.Size = UDim2.fromOffset(IW, h - 42 - by)
	end
	return fill, shift
end

-- ---------------------------------------------------------------- tabs
local function draftTab(page: Frame)
	local card = Ui.box(page, 0, 0, IW, 84, C.panel)
	local crest = Ui.box(card, 10, 12, 60, 60)
	local who = Ui.text(card, { Text = "", X = 82, Y = 8, W = 220, Size = 36, Fit = true })
	local what = Ui.text(card, { Text = "", X = 82, Y = 46, W = 220, Size = 22, Color = C.muted, Weight = "medium", Fit = true })
	local clock = Ui.text(card, { Text = "", X = IW - 130, Y = 8, W = 118, H = 68, Size = 60, Align = "Right" })
	table.insert(frameSteps, function(t)
		clock.Text = if state and state.draft.phase ~= "done" then Util.clock(Screens.timeLeft(t)) else ""
	end)

	local y = 94
	local start, reveal, takeBack, skip, override: TextButton
	local overrideOn = false
	local sync: TextLabel
	local trouble: TextLabel
	if role == "admin" then
		local q = (IW - 18) / 4
		start = button(page, "Start", 0, y, q, 38, "main", function()
			act(if state.draft.phase == "live" then "pause" else "start")
		end)
		reveal = button(page, "Reveal", q + 6, y, q, 38, "plain", function()
			act("reveal")
		end)
		skip = sureButton(page, "Skip", (q + 6) * 2, y, q, 38, "plain", function()
			act("skip")
		end)
		sureButton(page, "Undo pick", (q + 6) * 3, y, q, 38, "danger", function()
			act("undo")
		end)
		y += 44
		button(page, "-15s", 0, y, q, 32, "plain", function()
			act("addTime", -15)
		end)
		button(page, "+15s", q + 6, y, q, 32, "plain", function()
			act("addTime", 15)
		end)
		button(page, "Full clock", (q + 6) * 2, y, q, 32, "plain", function()
			act("setTime", state.draft.secondsPerPick)
		end)
		takeBack = button(page, "Take back", (q + 6) * 3, y, q, 32, "plain", function()
			act("takeBack")
		end)
		y += 38
		override = button(page, "Ignore cap: off", 0, y, q * 1.5, 28, "plain", function()
			overrideOn = not overrideOn
			override.Text = `Ignore cap: {if overrideOn then "on" else "off"}`
			paint(override, if overrideOn then "on" else "plain")
		end)
		sync = Ui.text(page, { Text = "", X = q * 1.5 + 10, Y = y, W = IW - q * 1.5 - 80, Size = 20, H = 28, Color = C.muted, Weight = "regular", Fit = true })
		button(page, "Resend", IW - 64, y, 64, 28, "plain", function()
			act("retrySync")
		end)
		y += 36
		trouble = Ui.text(page, { Text = "", X = 0, Y = y, W = IW, H = 58, Size = 19, Color = C.bad, Weight = "medium", Wrap = true })
	elseif role == "host" then
		reveal = button(page, "Reveal the pick", 0, y, IW, 40, "main", function()
			act("reveal")
		end)
		y += 50
	end

	local canPick = role ~= "host"
	local fill, shift = playerList(page, y, H - 116 - y, function(r, p)
		if canPick then
			sureButton(r, "Pick", IW - 10 - 78, 6, 72, 34, "main", function()
				act("pick", { id = p.id, override = overrideOn }, `{p.name} is in.`)
			end)
		end
		button(r, "Show", IW - 10 - 156, 6, 72, 34, "plain", function()
			act("spotlight", p.id)
		end)
	end)

	local shownTeam: string? = nil
	table.insert(refreshers, function()
		local d = state.draft
		local slot = d.slots[d.current]
		local team = slot and state.rosters[slot.team].team
		who.Text = if team then team.Name elseif d.phase == "done" then "Draft complete" else "No teams in the order"
		what.Text = if d.pickIn then "Pick is in, waiting for the reveal" elseif slot then `Round {slot.round}, pick {slot.overall}{if d.phase == "paused" then ", paused" elseif d.phase == "setup" then ", not started" else ""}` else ""
		if shownTeam ~= (team and team.Code) then
			shownTeam = team and team.Code
			crest:ClearAllChildren()
			if team then
				Ui.crest(crest, 0, 0, 60, team)
			end
		end
		if start then
			start.Text = if d.phase == "live" then "Pause" elseif d.phase == "paused" then "Resume" else "Start"
			paint(takeBack, if d.pickIn then "danger" else "plain")
			paint(skip, "plain")
			local l = d.league
			local failed = 0
			local why = ""
			for _, p in d.picks do
				if p.sync == "failed" then
					failed += 1
					why = `Pick {p.overall}: {p.syncMessage or "not saved"}`
				end
			end
			sync.Text = if not l.enabled then "League server: off"
				elseif l.practice then if l.online then `PRACTICE with {l.season or "league"} data. Picks are not sent.` else "PRACTICE, not connected. Picks are not sent."
				elseif failed > 0 then why
				elseif l.waiting > 0 then `{l.waiting} pick(s) waiting{if l.online then "" else ", not connected"}`
				else if l.online then `LIVE. Picks go into {l.season or "the league"}.` else "LIVE, but not connected. Picks will wait."
			-- Why it isn't connected needs more room than the line above has.
			trouble.Text = if l.enabled and not l.online then l.message else ""
			shift(if trouble.Text ~= "" then 62 else 0)
			sync.TextColor3 = if failed > 0 then C.bad elseif l.practice then C.text elseif l.online then C.good else C.muted
		end
		if reveal then
			paint(reveal, if d.pickIn then "main" else "plain")
		end
		fill()
	end)
end

local function playersTab(page: Frame)
	local name = field(page, "Roblox username", 0, 0, IW - 236, function(text)
		act("addProspect", text)
	end)
	button(page, "Add", IW - 230, 0, 70, 34, "main", function()
		act("addProspect", name.Text)
		name.Text = ""
	end)
	button(page, "Add this server", IW - 154, 0, 154, 34, "plain", function()
		act("addServer")
	end)
	local fill = playerList(page, 44, H - 116 - 44, function(r, p)
		button(r, "-", IW - 10 - 180, 6, 32, 34, "plain", function()
			act("setStars", { id = p.id, stars = if p.stars and p.stars > 0.5 then p.stars - 0.5 else nil })
		end)
		button(r, "+", IW - 10 - 144, 6, 32, 34, "plain", function()
			act("setStars", { id = p.id, stars = (p.stars or 0) + 0.5 })
		end)
		sureButton(r, "Remove", IW - 10 - 104, 6, 98, 34, "danger", function()
			act("removeProspect", p.id)
		end)
	end)
	table.insert(refreshers, fill)
end

local SWATCHES = { "#FBE30C", "#FFFFFF", "#0088FF", "#3EF08A", "#FF3B4A", "#B45CFF", "#FF8C1A", "#00D5E0" }

local function screenTab(page: Frame)
	local list = scroller(page, 0, 0, IW, H - 116)
	local w = IW - 10
	local y = 0
	local function set(key: string, value: any)
		act("set", { key = key, value = value })
	end

	local function choices(title: string, key: string, options: { any }, cols: number)
		caption(list, title, y)
		y += 26
		local bw = (w - (cols - 1) * 6) / cols
		local made = {}
		for i, o in options do
			local b = button(list, o.Title, ((i - 1) % cols) * (bw + 6), y + ((i - 1) // cols) * 36, bw, 32, "plain", function()
				set(key, o.Name)
			end)
			b.TextSize = 16
			made[o.Name] = b
		end
		y += math.ceil(#options / cols) * 36 + 8
		table.insert(refreshers, function()
			for name, b in made do
				paint(b, if state.screen[key] == name then "on" else "plain")
			end
		end)
	end
	choices("MAIN SCREEN", "main", Screens.list("main"), 3)
	choices("LEFT SCREEN", "left", Screens.list("side"), 3)
	choices("RIGHT SCREEN", "right", Screens.list("side"), 3)
	choices("FAR LEFT SCREEN", "farleft", Screens.list("side"), 3)
	choices("FAR RIGHT SCREEN", "farright", Screens.list("side"), 3)

	-- Which team the Team view shows.
	caption(list, "TEAM VIEW SHOWS", y)
	y += 26
	local teamBox = Ui.box(list, 0, y, w, 1)
	local teamKey = ""
	local teamButtons: { [string]: TextButton } = {}
	table.insert(refreshers, function()
		local key = table.concat(state.draft.order, ",")
		if key ~= teamKey then
			teamKey = key
			teamBox:ClearAllChildren()
			teamButtons = {}
			for i, code in state.draft.order do
				teamButtons[code] = button(teamBox, code, ((i - 1) % 8) * 52, ((i - 1) // 8) * 34, 48, 30, "plain", function()
					set("team", code)
				end)
			end
		end
		for code, b in teamButtons do
			paint(b, if state.screen.team == code then "on" else "plain")
		end
	end)
	y += 76

	local toggles = {
		{ "autoScenes", "Change views by itself" }, { "waitForHost", "Hold picks for a reveal" },
		{ "showTopBar", "Top bar" }, { "showTicker", "Bottom ticker" },
		{ "effects", "Lights and confetti" }, { "sounds", "Sounds" },
		{ "ownerOnStage", "Owner on stage for their pick" },
	}
	caption(list, "OPTIONS", y)
	y += 26
	for i, t in toggles do
		local bw = (w - 6) / 2
		local b = button(list, t[2], ((i - 1) % 2) * (bw + 6), y + ((i - 1) // 2) * 36, bw, 32, "plain", function()
			set(t[1], not state.screen[t[1]])
		end)
		b.TextSize = 16
		table.insert(refreshers, function()
			paint(b, if state.screen[t[1]] then "on" else "plain")
		end)
	end
	y += math.ceil(#toggles / 2) * 36 + 8

	caption(list, "COLOR", y)
	y += 26
	for i, hex in SWATCHES do
		local b = button(list, "", (i - 1) * 40, y, 34, 32, "plain", function()
			set("accent", hex)
		end)
		b.BackgroundColor3 = Util.color(hex)
	end
	field(list, "#HEX", 8 * 40 + 4, y, w - 8 * 40 - 4, function(text)
		set("accent", string.upper(text))
	end)
	y += 42
	button(list, "Dimmer", 0, y, 90, 32, "plain", function()
		set("brightness", state.screen.brightness - 0.2)
	end)
	button(list, "Brighter", 96, y, 90, 32, "plain", function()
		set("brightness", state.screen.brightness + 0.2)
	end)
	sureButton(list, "Back to Config", w - 150, y, 150, 32, "danger", function()
		act("resetScreen")
	end)
	y += 44

	caption(list, "TEXT  (press Enter to save)", y)
	y += 26
	for _, f in {
		{ "title", "Title" }, { "subtitle", "Subtitle" }, { "ticker", "Ticker message" },
		{ "headline", "Message view: headline" }, { "body", "Message view: text" }, { "image", "Image view: Roblox image ID" },
	} do
		local box = field(list, f[2], 0, y, w, function(text)
			set(f[1], text)
		end)
		table.insert(refreshers, function()
			if not box:IsFocused() then
				box.Text = tostring(state.screen[f[1]])
			end
		end)
		y += 40
	end
	list.CanvasSize = UDim2.fromOffset(0, y + 10)
end

local function orderTab(page: Frame)
	local rounds = caption(page, "", 0, 0, 130)
	button(page, "-", 130, 0, 34, 30, "plain", function()
		act("setRounds", state.draft.rounds - 1)
	end)
	button(page, "+", 168, 0, 34, 30, "plain", function()
		act("setRounds", state.draft.rounds + 1)
	end)
	local snake = button(page, "Snake", 212, 0, 100, 30, "plain", function()
		act("setSnake", not state.draft.snake)
	end)
	sureButton(page, "Shuffle", 318, 0, IW - 318, 30, "plain", function()
		act("shuffle")
	end)
	local seconds = caption(page, "", 38, 0, 130)
	for i, n in { 30, 60, 90, 120, 180 } do
		button(page, tostring(n), 130 + (i - 1) * 37, 38, 34, 30, "plain", function()
			act("setSecondsPerPick", n)
		end)
	end

	sureButton(page, "Worst first", 318, 38, IW - 318, 30, "plain", function()
		act("worstFirst")
	end)

	-- What happens when a team's clock reaches zero.
	caption(page, "At 0:00", 76)
	local timeUp = {}
	for i, o in { { "wait", "Wait" }, { "skip", "Skip them" }, { "auto", "Pick for them" } } do
		local bw = (IW - 90 - 12) / 3
		timeUp[o[1]] = button(page, o[2], 90 + (i - 1) * (bw + 6), 74, bw, 30, "plain", function()
			act("setTimeUp", o[1], if o[1] == "auto" then "Out of time: top player on the owner's list, or else the best rated." else nil)
		end)
	end

	local note = caption(page, "", 110)
	local list = scroller(page, 0, 138, IW, H - 116 - 138 - 80)
	local shown = ""
	table.insert(refreshers, function()
		local d = state.draft
		rounds.Text = `Rounds: {d.rounds}`
		seconds.Text = `Seconds: {d.secondsPerPick}`
		paint(snake, if d.snake then "on" else "plain")
		for what, b in timeUp do
			paint(b, if d.timeUp == what then "on" else "plain")
		end
		local setup = d.phase == "setup"
		note.Text = if setup then "Order of the first round. Tap a team below it to add it." else "Tap a team to trade it the pick on the clock."
		local key = `{setup}{table.concat(d.order, ",")}{d.current}{logoKey()}`
		if key == shown then
			return
		end
		shown = key
		clearList(list)
		local y = 0
		local w = IW - 10
		local inDraft = {}
		if setup then
			for i, code in d.order do
				inDraft[code] = true
				local team = state.rosters[code].team
				local r = Ui.box(list, 0, y, w, 42, C.panel)
				Ui.text(r, { Text = tostring(i), X = 8, Y = 0, W = 28, H = 42, Size = 28, Align = "Center" })
				Ui.crest(r, 42, 5, 32, team)
				Ui.text(r, { Text = team.Name, X = 84, Y = 0, W = w - 220, H = 42, Size = 26, Fit = true })
				button(r, "Up", w - 132, 5, 40, 32, "plain", function()
					act("moveTeam", { team = code, by = -1 })
				end)
				button(r, "Dn", w - 88, 5, 40, 32, "plain", function()
					act("moveTeam", { team = code, by = 1 })
				end)
				button(r, "X", w - 44, 5, 38, 32, "danger", function()
					act("toggleTeam", code)
				end)
				y += 46
			end
			y += 8
		end
		local codes = {}
		for code in state.rosters do
			if not inDraft[code] then
				table.insert(codes, code)
			end
		end
		table.sort(codes, function(a, b)
			-- Mid-draft, the teams taking part come first.
			local x, z = table.find(d.order, a) ~= nil, table.find(d.order, b) ~= nil
			return if x ~= z then x else a < b
		end)
		for i, code in codes do
			local bw = (w - 6) / 2
			local b = button(list, state.rosters[code].team.Name, ((i - 1) % 2) * (bw + 6), y + ((i - 1) // 2) * 36, bw, 32, "plain", function()
				if setup then
					act("toggleTeam", code)
				else
					act("tradeSlot", { overall = d.current, team = code }, `{code} now has pick {d.current}.`)
				end
			end)
			b.TextSize = 16
		end
		y += math.ceil(#codes / 2) * 36
		list.CanvasSize = UDim2.fromOffset(0, y)
	end)

	local base = H - 116 - 72
	local jump = field(page, "Go to pick number", 0, base, IW - 100, function(text)
		act("goTo", tonumber(text))
	end)
	button(page, "Go", IW - 94, base, 94, 34, "plain", function()
		act("goTo", tonumber(jump.Text))
	end)
	local reset = field(page, "Type RESET to start the draft over", 0, base + 40, IW - 100)
	button(page, "Reset", IW - 94, base + 40, 94, 34, "danger", function()
		act("reset", reset.Text)
		reset.Text = ""
	end)
end

-- The live lottery: the odds, then who draws.
local function lotteryTab(page: Frame)
	local start = button(page, "Bring out the bowl", 0, 0, 250, 38, "main", function()
		act(if state.draft.lottery and state.draft.lottery.step ~= "done" then "lotteryAuto" else "lotteryStart")
	end)
	sureButton(page, "Put it away", 256, 0, IW - 256, 38, "danger", function()
		act("lotteryStop")
	end)
	local line = caption(page, "", 44)
	line.TextColor3 = C.text
	local first = button(page, "", 0, 74, 250, 30, "plain", function()
		act("lotteryFirst", not state.draft.lotteryLast)
	end)
	button(page, "Even odds", 256, 74, IW - 256, 30, "plain", function()
		act("lotteryEven")
	end)
	local note = caption(page, "", 108)
	local list = scroller(page, 0, 136, IW, H - 116 - 136)
	local shown = ""
	local function refresh()
		local d = state.draft
		local l = d.lottery
		local running = l and l.step ~= "done"
		start.Text = if running then "Draw the rest by itself" else "Bring out the bowl"
		paint(start, if running then "plain" elseif d.phase == "setup" then "main" else "plain")
		first.Text = if d.lotteryLast then "First ball: the last pick" else "First ball: pick 1"
		line.Text = if not l then "Set the odds, then bring out the bowl."
			elseif not running then "The order is set. Start the draft when you're ready."
			elseif l.step == "wait" then "Choose who draws."
			else `{if l.picker then l.picker.name else "Nobody"} is drawing{if l.nextPicker then `. Next: {l.nextPicker}` else ""}`
		local key: string
		local players = {}
		if running then
			note.Text = "Who draws next? You can change this between balls."
			for _, p in Players:GetPlayers() do
				table.insert(players, p)
			end
			table.sort(players, function(a, b)
				return string.lower(a.Name) < string.lower(b.Name)
			end)
			key = `run{l.picker and l.picker.id}{l.nextPicker}`
			for _, p in players do
				key ..= `,{p.UserId}`
			end
		else
			note.Text = "Balls in the bowl, and the chance of coming out first"
			key = `odds{logoKey()}`
			for _, code in d.order do
				key ..= `{code}{d.lotteryBalls[code] or 1}`
			end
		end
		if key == shown then
			return
		end
		shown = key
		clearList(list)
		local w = IW - 10
		if running then
			for i, p in players do
				local r = Ui.box(list, 0, (i - 1) * 46, w, 42, C.panel)
				Ui.head(r, 5, 4, 34, tostring(p.UserId))
				Ui.text(r, { Text = p.Name, X = 48, Y = 0, W = w - 160, H = 42, Size = 25, Fit = true })
				local here = l.picker and l.picker.id == tostring(p.UserId)
				button(r, if here then "Drawing" elseif l.nextPicker == p.Name then "Next" else "Choose", w - 104, 5, 98, 32, if here then "on" else "plain", function()
					act("lotteryChoose", p.UserId)
				end)
			end
			list.CanvasSize = UDim2.fromOffset(0, #players * 46)
			return
		end
		local total = 0
		for _, code in d.order do
			total += d.lotteryBalls[code] or 1
		end
		for i, code in d.order do
			local team = state.rosters[code].team
			local n = d.lotteryBalls[code] or 1
			local r = Ui.box(list, 0, (i - 1) * 46, w, 42, C.panel)
			Ui.crest(r, 6, 5, 32, team)
			Ui.text(r, { Text = team.Name, X = 48, Y = 0, W = w - 236, H = 42, Size = 25, Fit = true })
			Ui.text(r, { Text = `{math.round(n / total * 1000) / 10}%`, X = w - 184, Y = 0, W = 70, H = 42, Size = 22, Align = "Right", Color = C.muted, Weight = "medium" })
			button(r, "-", w - 106, 5, 30, 32, "plain", function()
				act("lotteryBalls", { team = code, balls = n - 1 })
			end)
			Ui.text(r, { Text = tostring(n), X = w - 74, Y = 0, W = 34, H = 42, Size = 26, Align = "Center" })
			button(r, "+", w - 38, 5, 30, 32, "plain", function()
				act("lotteryBalls", { team = code, balls = n + 1 })
			end)
		end
		list.CanvasSize = UDim2.fromOffset(0, #d.order * 46)
	end
	table.insert(refreshers, refresh)
	-- People come and go without the draft changing.
	local last = 0
	table.insert(frameSteps, function(t)
		if state and page.Visible and t - last > 1 then
			last = t
			refresh()
		end
	end)
end

-- ---------------------------------------------------------------- the window
-- Who can walk past the top of the stairs.
local function doorsTab(page: Frame)
	local switch = button(page, "", 0, 0, 170, 38, "main", function()
		act("doors", not (state.doors and state.doors.on))
	end)
	local line = Ui.text(page, { Text = "", X = 182, Y = 0, W = IW - 182, H = 38, Size = 20, Weight = "medium", Wrap = true })
	caption(page, "Let someone in by username", 48)
	local box
	local function invite()
		if box.Text ~= "" then
			act("letIn", box.Text)
			box.Text = ""
		end
	end
	box = field(page, "Roblox username", 0, 74, IW - 106, invite)
	button(page, "Let in", IW - 98, 74, 98, 34, "plain", invite)
	local list = scroller(page, 0, 120, IW, H - 116 - 120)
	local shown: any = nil
	local function refresh()
		local d = state.doors
		if not d or d == shown then
			return
		end
		shown = d
		switch.Text = if d.on then "Door is on" else "Door is off"
		paint(switch, if d.on then "on" else "plain")
		line.Text = if d.status == "on" then "Only the league, people signed up and your guests get in."
			elseif d.status == "checking" then "Waiting for the league's list."
			elseif d.status == "league" then "No list from the league server, so anyone can walk in."
			else "Anyone can walk in."
		clearList(list)
		local w, y = IW - 10, 0
		local function rows(title: string, people: { any }, label: string, style: string, name: string)
			Ui.text(list, { Text = title, X = 0, Y = y, W = w, H = 28, Size = 20, Color = C.muted, Weight = "medium" })
			y += 30
			for _, p in people do
				local r = Ui.box(list, 0, y, w, 42, C.panel)
				Ui.head(r, 5, 4, 34, p.id)
				Ui.text(r, { Text = p.name, X = 48, Y = 0, W = w - 160, H = 42, Size = 25, Fit = true })
				button(r, label, w - 104, 5, 98, 32, style, function()
					act(name, p.id)
				end)
				y += 46
			end
			y += 6
		end
		rows(if #d.outside == 0 then "Nobody is waiting outside" else `Not on the list ({#d.outside})`, d.outside, "Let in", "main", "letIn")
		rows(if #d.guests == 0 then "No guests yet" else `Guests ({#d.guests})`, d.guests, "Remove", "plain", "removeGuest")
		list.CanvasSize = UDim2.fromOffset(0, y)
	end
	table.insert(refreshers, refresh)
end

local function show(name: string)
	for n, t in tabs do
		t.page.Visible = n == name
		paint(t.button, if n == name then "on" else "plain")
	end
end

local function toggle()
	if window then
		window.Visible = not window.Visible
	end
end

local function build(gui: ScreenGui)
	local frame = Ui.box(gui, 0, 0, W, H, C.bg)
	window = frame
	frame.Name = "Panel"
	frame.Active = true
	frame.Visible = false
	frame.AnchorPoint = Vector2.new(1, 0.5)
	frame.Position = UDim2.new(1, -12, 0.5, 0)
	Ui.box(frame, 0, 0, W, 41, C.dark)
	Ui.box(frame, 0, 41, W, 4, C.accent)
	local plate = Ui.plate(frame, 0, 0, 252, 41, C.accent)
	Ui.ball(plate, 10, 4, 32)
	local scale = Ui.new("UIScale", {}, frame)
	local camera = workspace.CurrentCamera
	local function fit()
		local v = camera.ViewportSize
		scale.Scale = math.clamp(math.min((v.Y - 90) / H, (v.X - 24) / W), 0.4, 1.25)
	end
	fit()
	camera:GetPropertyChangedSignal("ViewportSize"):Connect(fit)

	Ui.text(plate, { Text = "DRAFT CONTROLS", X = 50, Y = 0, W = 180, H = 41, Size = 32, Color = Util.ink(C.accent), Fit = true })
	button(frame, "Close", W - PAD - 70, 6, 70, 28, "plain", toggle)
	local names = if role == "admin" then { "Draft", "Players", "Screen", "Order", "Lottery", "Doors" } else { "Draft", "Screen" }
	local builders: { [string]: (Frame) -> () } = { Draft = draftTab, Players = playersTab, Screen = screenTab, Order = orderTab, Lottery = lotteryTab, Doors = doorsTab }
	local tw = (IW - (#names - 1) * 6) / #names
	for i, name in names do
		local page = Ui.box(frame, PAD, 90, IW, H - 116)
		local b = button(frame, name, PAD + (i - 1) * (tw + 6), 53, tw, 30, "plain", function()
			show(name)
		end)
		b.Visible = #names > 1
		tabs[name] = { page = page, button = b }
		builders[name](page)
	end
	status = Ui.text(frame, { Text = "", X = PAD, Y = H - 30, W = IW, Size = 22, Weight = "medium", Fit = true })
	show("Draft")
end

function Panel.set(newState: any)
	state = newState
	if window then
		for _, refresh in refreshers do
			refresh()
		end
	end
end

-- Only admins and hosts get the controls.
function Panel.start(gui: ScreenGui, myRole: string, addButton: (string, () -> ()) -> TextButton)
	if window and role ~= myRole then -- a host who turned out to be an admin, or someone who isn't either any more
		window:Destroy()
		window, status = nil, nil
		table.clear(tabs)
		table.clear(refreshers)
		table.clear(frameSteps)
	end
	role = myRole
	if opener then
		opener.Visible = role ~= "viewer"
	end
	if role == "viewer" or window then
		return
	end
	build(gui)
	if opener then
		return
	end
	opener = addButton("Draft controls", toggle)
	paint(opener :: TextButton, "main")
	UserInputService.InputBegan:Connect(function(input, typing)
		if not typing and input.KeyCode == Enum.KeyCode.P then
			toggle()
		end
	end)
end

function Panel.step(t: number)
	if window and window.Visible and state then
		for _, step in frameSteps do
			step(t)
		end
	end
end

return Panel
