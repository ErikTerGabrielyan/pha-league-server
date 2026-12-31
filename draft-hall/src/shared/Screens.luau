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
local overlaySince = 0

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
		local bar = Ui.box(holder, 0, 0, w, TOP, C.white)
		bar.ZIndex = 5
		Ui.box(bar, 0, TOP - 6, w, 6, accent)
		local tag = Ui.plate(bar, 0, 0, 330, TOP - 6, C.black)
		Ui.ball(tag, 12, 4, TOP - 14)
		Ui.box(tag, 68, 9, 5, TOP - 24, accent).Rotation = 12
		Ui.text(tag, { Text = string.upper(s.title), X = 86, Y = 0, W = 220, H = TOP - 6, Size = 38, Fit = true })
		Ui.text(bar, { Text = string.upper(s.subtitle), X = 346, Y = 0, W = if d.league.practice then 350 else 500, H = TOP - 6, Size = 32, Color = C.black, Fit = true })
		local slot = d.slots[d.current]
		local practice = d.league.practice
		if practice then
			Ui.tag(bar, 706, 8, 150, TOP - 22, "PRACTICE", Color3.fromRGB(216, 38, 44))
		end
		local right = if d.phase == "done" then "DRAFT COMPLETE" elseif slot then `ROUND {slot.round} OF {d.rounds}  ·  PICK {slot.overall}` else ""
		Ui.text(bar, { Text = right, X = w - 540, Y = 0, W = 380, H = TOP - 6, Size = 32, Align = "Right", Color = C.black, Fit = true })
		local plate = Ui.plate(bar, w - 146, 0, 146, TOP - 6, C.black, "left")
		screen.clock = Ui.text(plate, { Text = "", X = 14, Y = 0, W = 122, H = TOP - 6, Size = 46, Align = "Center", Color = accent })
	end
	if s.showTicker then
		bottom = BOTTOM
		local bar = Ui.box(holder, 0, h - BOTTOM, w, BOTTOM, accent)
		bar.ZIndex = 5
		bar.ClipsDescendants = true
		local parts = {}
		if s.ticker ~= "" then
			table.insert(parts, string.upper(s.ticker))
		end
		for i = #d.picks, math.max(1, #d.picks - 9), -1 do
			local p = d.picks[i]
			table.insert(parts, `{p.overall}. {p.team}  {p.name}`)
		end
		local text = table.concat(parts, "     •     ")
		local label = Ui.text(bar, { Text = text, X = 0, Y = 0, W = 4000, H = BOTTOM, Size = 32, Color = Util.ink(accent) })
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
	if which == "Main" and not scene.Bare then
		Ui.turf(holder, size.X, size.Y, C.bg, Color3.fromRGB(33, 33, 33), 0.93)
	end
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
	local a = Util.block(team)
	local on = Util.onTeam(team)
	local o = Ui.box(main.gui, 0, 0, size.X, size.Y, a)
	o.ZIndex = 10
	Ui.turf(o, size.X, size.Y, a, a:Lerp(Util.ink(a), 0.06), 0.8)
	Ui.crest(o, 80, 60, 210, team)
	Ui.text(o, { Text = string.upper(team.City), X = 330, Y = 66, W = 980, Size = 70, Color = Util.ink(a), Fit = true })
	Ui.text(o, { Text = string.upper(team.Nick), X = 330, Y = 128, W = 980, Size = 140, Color = on, Fit = true })
	local plate = Ui.box(o, 0, 310, size.X, 230, C.black)
	local accent = Util.color(state.screen.accent)
	Ui.box(plate, 0, 0, size.X, 10, accent)
	Ui.ball(plate, 70, 40, 160)
	Ui.text(plate, { Text = "THE PICK IS IN", X = 280, Y = 14, W = 1060, H = 210, Size = 200, Color = accent, Fit = true })
	o.Position = UDim2.fromOffset(size.X, 0)
	overlay, overlaySince = o, os.clock()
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
