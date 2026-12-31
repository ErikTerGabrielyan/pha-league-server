--!strict
-- Draws the three big screens on this player's client from the state the server sends.
local Players = game:GetService("Players")

local Shared = script.Parent
local Config = require(Shared.Config) :: any
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

local Screens = {}

local SIZES = { Main = Vector2.new(1400, 600), Left = Vector2.new(350, 600), Right = Vector2.new(350, 600) }
local TOP, BOTTOM = 56, 46

type Screen = { gui: SurfaceGui, base: Frame, holder: Frame?, scene: string?, update: any, since: number, clock: TextLabel? }
local screens: { [string]: Screen } = {}
local state: any = nil
local overlay: Frame? = nil

local function modules(): { [string]: any }
	local out = {}
	for _, m in Shared.Scenes:GetChildren() do
		if m:IsA("ModuleScript") then
			out[m.Name] = require(m)
		end
	end
	return out
end
local scenes = modules()

function Screens.attach(which: string, part: BasePart)
	local size = SIZES[which]
	local gui = Ui.new("SurfaceGui", {
		Name = "DraftScreen" .. which,
		Adornee = part,
		Face = Enum.NormalId.Back, -- screens face the seats, along +Z
		SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
		CanvasSize = size,
		LightInfluence = 0,
		Brightness = Config.Screen.Brightness,
		ClipsDescendants = true,
		ResetOnSpawn = false,
		ZIndexBehavior = Enum.ZIndexBehavior.Sibling,
	}, Players.LocalPlayer:WaitForChild("PlayerGui"))
	local base = Ui.box(gui, 0, 0, size.X, size.Y, C.bg)
	screens[which] = { gui = gui, base = base, holder = nil, scene = nil, update = nil, since = 0, clock = nil }
end

local function context(which: string, w: number, h: number): any
	local picked = {}
	for _, p in state.draft.picks do
		picked[p.overall] = p
	end
	return {
		w = w,
		h = h,
		which = which,
		draft = state.draft,
		rosters = state.rosters,
		prospects = state.prospects,
		screen = state.screen,
		picked = picked,
		config = Config,
		accent = Util.color(state.screen.accent),
	}
end

local function bars(holder: Frame, screen: Screen, accent: Color3, w: number, h: number): (number, number)
	local s, d = state.screen, state.draft
	local top, bottom = 0, 0
	if s.showTopBar then
		top = TOP
		local bar = Ui.box(holder, 0, 0, w, TOP, C.black)
		bar.ZIndex = 5
		local tag = Ui.box(bar, 0, 0, 150, TOP, accent)
		local logo = Util.image(Config.Event.Logo)
		if logo ~= "" then
			Ui.image(tag, 8, 4, 134, TOP - 8, logo)
		else
			Ui.text(tag, { Text = Config.Event.League, X = 0, Y = 0, W = 150, H = TOP, Size = 52, Align = "Center", Color = Util.ink(accent) })
		end
		Ui.text(bar, { Text = string.upper(`{s.title}  ·  {s.subtitle}`), X = 172, Y = 0, W = if d.league.practice then 520 else 700, H = TOP, Size = 36, Weight = "medium", Fit = true })
		local slot = d.slots[d.current]
		local practice = d.league.practice
		if practice then
			local tag2 = Ui.box(bar, 712, 11, 146, TOP - 22, C.bad)
			Ui.round(tag2, 6)
			Ui.text(tag2, { Text = "PRACTICE", X = 0, Y = 0, W = 146, H = TOP - 22, Size = 30, Align = "Center" })
		end
		local right = if d.phase == "done" then "DRAFT COMPLETE" elseif slot then `ROUND {slot.round} OF {d.rounds}  ·  PICK {slot.overall}` else ""
		Ui.text(bar, { Text = right, X = w - 530, Y = 0, W = 370, H = TOP, Size = 34, Align = "Right", Color = C.muted, Weight = "medium", Fit = true })
		screen.clock = Ui.text(bar, { Text = "", X = w - 140, Y = 0, W = 118, H = TOP, Size = 48, Align = "Right", Color = accent })
	end
	if s.showTicker then
		bottom = BOTTOM
		local bar = Ui.box(holder, 0, h - BOTTOM, w, BOTTOM, C.black)
		bar.ZIndex = 5
		bar.ClipsDescendants = true
		Ui.box(bar, 0, 0, w, 3, accent)
		local parts = {}
		if s.ticker ~= "" then
			table.insert(parts, string.upper(s.ticker))
		end
		for i = #d.picks, math.max(1, #d.picks - 9), -1 do
			local p = d.picks[i]
			table.insert(parts, `{p.overall}. {p.team}  {p.name}`)
		end
		local text = table.concat(parts, "     •     ")
		local label = Ui.text(bar, { Text = text, X = 0, Y = 4, W = 4000, H = BOTTOM - 4, Size = 32, Weight = "medium" })
		label.TextTruncate = Enum.TextTruncate.None
		label.Name = "Ticker"
	end
	return top, bottom
end

local function draw(which: string)
	local screen = screens[which]
	if not screen or not state then
		return
	end
	local name = state.screen[string.lower(which)]
	local scene = scenes[name] or scenes.off
	local size = SIZES[which]
	local fresh = screen.scene ~= name
	-- A new pick on the pick scene counts as a new scene, so its numbers count up again.
	local last = state.draft.lastPick
	local key = if name == "pick" and last then `pick{last.overall}{last.id}` else name
	fresh = fresh or screen.gui:GetAttribute("Key") ~= key
	screen.gui:SetAttribute("Key", key)
	screen.scene = name
	screen.clock = nil

	local holder = Ui.box(screen.base, 0, 0, size.X, size.Y, C.bg)
	holder.ClipsDescendants = true
	local accent = Util.color(state.screen.accent)
	local top, bottom = 0, 0
	if which == "Main" and not scene.Bare then
		top, bottom = bars(holder, screen, accent, size.X, size.Y)
	elseif not scene.Bare then
		Ui.box(holder, 0, 0, size.X, 5, accent)
	end
	local content = Ui.box(holder, 0, top, size.X, size.Y - top - bottom)
	content.ClipsDescendants = true
	local ok, update = pcall(scene.Build, content, context(which, size.X, size.Y - top - bottom))
	if not ok then
		warn(`[DraftHall] the "{name}" scene has an error:`, update)
		update = nil
	end
	screen.update = update
	if fresh then
		screen.since = os.clock()
		content.Position = UDim2.fromOffset(0, top)
		-- A strip of the accent color wipes across on every scene change.
		local wipe = Ui.box(holder, 0, top, size.X, size.Y - top - bottom, accent)
		wipe.ZIndex = 4
		wipe.Name = "Wipe"
	end
	local old = screen.holder
	screen.holder = holder
	if old then
		old:Destroy()
	end
end

function Screens.set(newState: any, changed: string)
	state = newState
	if not (state.draft and state.rosters and state.prospects and state.screen) then
		state = nil
		return
	end
	for which, screen in screens do
		screen.gui.Brightness = state.screen.brightness
		draw(which)
	end
	-- "The pick is in" goes away with the reveal, or if the pick is taken back.
	if changed == "draft" and not state.draft.pickIn then
		Screens.clearOverlay()
	end
end

function Screens.redraw()
	for which in screens do
		draw(which)
	end
end

function Screens.timeLeft(now: number): number
	if not state then
		return 0
	end
	local d = state.draft
	return if d.deadline then math.max(0, d.deadline - now) else d.remaining
end

-- Call every frame: moves the clock, the ticker, the wipe and anything a scene animates.
function Screens.step(now: number)
	if not state then
		return
	end
	local left = Screens.timeLeft(now)
	for _, screen in screens do
		local age = os.clock() - screen.since
		if screen.clock then
			local d = state.draft
			screen.clock.Text = if d.phase == "live" or d.phase == "paused" then Util.clock(left) else ""
		end
		if screen.update then
			screen.update(left, age)
		end
		local holder = screen.holder
		if holder then
			local wipe = holder:FindFirstChild("Wipe") :: Frame?
			if wipe then
				local t = age / 0.55
				if t >= 1 then
					wipe:Destroy()
				else
					local w = screen.gui.CanvasSize.X
					local x = w * (1 - (1 - t) ^ 3)
					wipe.Position = UDim2.fromOffset(x, wipe.Position.Y.Offset)
					wipe.Size = UDim2.fromOffset(w - x, wipe.Size.Y.Offset)
				end
			end
			local ticker = holder:FindFirstChild("Ticker", true) :: TextLabel?
			if ticker then
				local span = ticker.TextBounds.X
				local w = screen.gui.CanvasSize.X
				if span > w - 40 then
					ticker.Position = UDim2.fromOffset(w - (now * 90) % (span + w), 4)
				else
					ticker.Position = UDim2.fromOffset(20, 4)
				end
			end
		end
	end
	if overlay then
		local pulse = overlay:FindFirstChild("Pulse") :: Frame?
		if pulse then
			pulse.BackgroundTransparency = 0.72 + 0.2 * math.sin(now * 6)
		end
	end
end

function Screens.clearOverlay()
	if overlay then
		overlay:Destroy()
		overlay = nil
	end
end

-- Covers the main screen until the name is revealed.
function Screens.pickIn(team: any)
	Screens.clearOverlay()
	local main = screens.Main
	if not main then
		return
	end
	local size = SIZES.Main
	local a = Util.color(team.Primary)
	local bright = Util.bright(team)
	local o = Ui.box(main.gui, 0, 0, size.X, size.Y, a)
	o.ZIndex = 10
	Ui.fade(o, 0, 0, size.X, size.Y, a, C.black, 90, 0, 0.25)
	local pulse = Ui.box(o, 0, 0, size.X, size.Y, bright, 0.8)
	pulse.Name = "Pulse"
	Ui.box(o, 0, 0, size.X, 14, bright)
	Ui.box(o, 0, size.Y - 14, size.X, 14, bright)
	Ui.crest(o, 90, 170, 260, team)
	Ui.text(o, { Text = string.upper(team.Name), X = 400, Y = 150, W = 920, Size = 64, Weight = "medium", Fit = true })
	Ui.text(o, { Text = "THE PICK IS IN", X = 400, Y = 210, W = 940, Size = 230, H = 230, Fit = true })
	overlay = o
end

-- { { Name, Title } } for the panel's buttons.
function Screens.list(kind: string): { any }
	local out = {}
	for name, s in scenes do
		if s.For == kind or s.For == "both" then
			table.insert(out, { Name = name, Title = s.Title })
		end
	end
	table.sort(out, function(a, b)
		return a.Title < b.Title
	end)
	return out
end

return Screens
