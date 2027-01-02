--!strict
-- Draws the three big screens on this player's client from the state the server sends.
local Debris = game:GetService("Debris")
local Players = game:GetService("Players")

local Shared = script.Parent
local Config = require(Shared.Config) :: any
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

local Screens = {}

local SIZES = { Main = Vector2.new(1400, 600), Left = Vector2.new(350, 600), Right = Vector2.new(350, 600), FarLeft = Vector2.new(350, 600), FarRight = Vector2.new(350, 600) }
local TOP, BOTTOM = 56, 46
local LABEL = 130 -- width of the ticker's label

type Screen = { gui: SurfaceGui, base: Frame, holder: Frame?, scene: string?, update: any, since: number, clock: TextLabel?, clockBox: Frame? }
local screens: { [string]: Screen } = {}
local state: any = nil
local overlay: Frame? = nil
local overlaySince = 0
local overlayUntil: number? = nil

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
	screens[which] = { gui = gui, base = base, holder = nil, scene = nil, update = nil, since = 0, clock = nil, clockBox = nil }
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
		calls = function(): any -- the crowd's calls, always the newest
			return (state and state.calls) or { overall = 0, total = 0, top = {}, best = {} }
		end,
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
		local bar = Ui.box(holder, 0, 0, w, TOP, C.dark)
		bar.ZIndex = 5
		local tag = Ui.plate(bar, 0, 0, 320, TOP - 4, accent)
		Ui.ball(tag, 12, 4, TOP - 12)
		Ui.text(tag, { Text = string.upper(s.title), X = 68, Y = 0, W = 230, H = TOP - 4, Size = 40, Color = Util.ink(accent), Fit = true })
		Ui.box(bar, 0, TOP - 4, w, 4, accent)
		local practice = d.league.practice
		Ui.text(bar, { Text = string.upper(s.subtitle), X = 344, Y = 0, W = if practice then 340 else 490, H = TOP - 4, Size = 34, Color = C.white, Fit = true })
		local slot = d.slots[d.current]
		if practice then
			Ui.tag(bar, 706, 10, 130, TOP - 24, "PRACTICE", C.bad)
		end
		local right = if d.phase == "done" then "DRAFT COMPLETE" elseif slot then `ROUND {slot.round} OF {d.rounds}, PICK {slot.overall}` else ""
		Ui.text(bar, { Text = right, X = w - 540, Y = 0, W = 380, H = TOP - 4, Size = 34, Align = "Right", Color = C.white, Fit = true })
		local box = Ui.box(bar, w - 140, 0, 140, TOP - 4, C.dark)
		if d.phase == "live" or d.phase == "paused" then
			Ui.box(bar, w - 141, 10, 2, TOP - 24, C.muted)
		end
		screen.clockBox = box
		screen.clock = Ui.text(box, { Text = "", X = 10, Y = 0, W = 120, H = TOP - 4, Size = 48, Align = "Center", Color = C.white })
	end
	if s.showTicker then
		bottom = BOTTOM
		local strip = Ui.box(holder, 0, h - BOTTOM, w, BOTTOM, C.panel)
		strip.ZIndex = 5
		Ui.rule(strip, 0, 0, w, C.dark)
		Ui.tag(strip, 0, 2, LABEL, BOTTOM - 2, "LATEST", accent)
		local bar = Ui.box(strip, LABEL, 2, w - LABEL, BOTTOM - 2)
		bar.ClipsDescendants = true
		local parts = {}
		if s.ticker ~= "" then
			table.insert(parts, s.ticker)
		end
		for i = #d.picks, math.max(1, #d.picks - 9), -1 do
			local p = d.picks[i]
			table.insert(parts, `Pick {p.overall}: {p.name} to {state.rosters[p.team].team.Name}`)
		end
		for i = #d.slots, 1, -1 do
			local t = d.slots[i]
			if t.from and not t.skipped and state.rosters[t.from] then
				table.insert(parts, math.min(#parts, if s.ticker ~= "" then 1 else 0) + 1, `Trade: pick {t.overall} goes from {state.rosters[t.from].team.City} to {state.rosters[t.team].team.City}`)
			end
		end
		local text = table.concat(parts, "     |     ")
		local label = Ui.text(bar, { Text = text, X = 0, Y = 0, W = 4000, H = BOTTOM - 2, Size = 36, Color = C.text, Weight = "medium" })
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
	screen.clock, screen.clockBox = nil, nil

	local holder = Ui.box(screen.base, 0, 0, size.X, size.Y, C.bg)
	holder.ClipsDescendants = true
	local accent = Util.color(state.screen.accent)
	local top, bottom = 0, 0
	if which == "Main" and not scene.Bare then
		top, bottom = bars(holder, screen, accent, size.X, size.Y)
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
		-- The old picture covers the new one for a moment: text and images take a few frames to appear.
		old.Name = "Old"
		old.ZIndex = 9
		Debris:AddItem(old, 0.1)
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
	if changed == "draft" and not state.draft.pickIn and not overlayUntil then
		Screens.clearOverlay()
	end
end

-- The crowd's calls changed. Only views that list them are drawn again; the clock reads them by itself.
function Screens.calls(newState: any)
	if not state then
		return
	end
	state = newState
	for which in screens do
		local scene = scenes[state.screen[string.lower(which)]]
		if scene and scene.Calls then
			draw(which)
		end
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
			if screen.clockBox then
				screen.clockBox.BackgroundColor3 = if d.phase == "live" and not d.pickIn and left <= 10 then C.bad else C.dark
			end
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
				local w = screen.gui.CanvasSize.X - LABEL
				if span > w - 40 then
					ticker.Position = UDim2.fromOffset(w - (now * 90) % (span + w), 0)
				else
					ticker.Position = UDim2.fromOffset(20, 0)
				end
			end
		end
	end
	if overlay then
		-- Slides in from the right.
		local t = math.clamp((os.clock() - overlaySince) / 0.45, 0, 1)
		overlay.Position = UDim2.fromOffset(SIZES.Main.X * (1 - t) ^ 3, 0)
		if overlayUntil and os.clock() > overlayUntil then
			Screens.clearOverlay()
		end
	end
end

function Screens.clearOverlay()
	overlayUntil = nil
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
	local a = Util.block(team)
	local o = Ui.box(main.gui, 0, 0, size.X, size.Y, a)
	o.ZIndex = 10
	Ui.crest(o, 80, 50, 210, team, a)
	Ui.text(o, { Text = string.upper(team.City), X = 330, Y = 52, W = 980, Size = 74, Color = Util.ink(a), Fit = true })
	Ui.text(o, { Text = string.upper(team.Nick), X = 330, Y = 120, W = 980, Size = 150, Color = Util.ink(a), Fit = true })
	local accent = Util.color(state.screen.accent)
	local plate = Ui.box(o, 0, 310, size.X, 230, accent)
	Ui.tag(plate, 80, 22, 190, 46, "BREAKING", C.bad)
	Ui.ball(plate, 90, 76, 140)
	Ui.text(plate, { Text = "THE PICK IS IN", X = 330, Y = 10, W = 980, H = 210, Size = 200, Color = Util.ink(accent), Fit = true })
	Ui.box(o, 0, 540, size.X, size.Y - 540, C.dark)
	o.Position = UDim2.fromOffset(size.X, 0)
	overlay, overlaySince = o, os.clock()
end

-- A pick changed hands. Over the main screen for a few seconds, unless a pick is coming in.
function Screens.trade(from: any, to: any, overall: number)
	local main = screens.Main
	if not main or not state or (state.draft and state.draft.pickIn) then
		return
	end
	Screens.clearOverlay()
	local size = SIZES.Main
	local o = Ui.box(main.gui, 0, 0, size.X, size.Y, C.bg)
	o.ZIndex = 10
	local accent = Util.color(state.screen.accent)
	local half = size.X / 2
	for i, team in { from, to } do
		local color = Util.block(team)
		local side = Ui.box(o, (i - 1) * half, 0, half, 400, color)
		Ui.crest(side, half / 2 - 85, 74, 170, team, color)
		Ui.text(side, { Text = if i == 1 then "FROM" else "TO", X = 0, Y = 18, W = half, Size = 42, Align = "Center", Color = Util.ink(color) })
		Ui.text(side, { Text = string.upper(team.City), X = 30, Y = 252, W = half - 60, Size = 48, Align = "Center", Color = Util.ink(color), Fit = true })
		Ui.text(side, { Text = string.upper(team.Nick), X = 30, Y = 296, W = half - 60, Size = 92, Align = "Center", Color = Util.ink(color), Fit = true })
	end
	Ui.box(o, half - 3, 0, 6, 400, C.white)
	local band = Ui.box(o, 0, 400, size.X, size.Y - 400, accent)
	Ui.tag(band, 60, 72, 220, 56, "TRADE", C.bad)
	local slot = state.draft.slots[overall]
	Ui.text(band, { Text = `PICK {overall} CHANGES HANDS`, X = 320, Y = 20, W = 1020, H = 104, Size = 100, Color = Util.ink(accent), Fit = true })
	Ui.text(band, { Text = if slot then `Round {slot.round}, pick {slot.index}. The {to.Nick} are up in that spot.` else "", X = 320, Y = 126, W = 1020, Size = 44, Color = Util.ink(accent), Weight = "medium", Fit = true })
	o.Position = UDim2.fromOffset(size.X, 0)
	overlay, overlaySince, overlayUntil = o, os.clock(), os.clock() + 7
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
