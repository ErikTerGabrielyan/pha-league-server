--!strict
-- Everything in the hall that wears a team's name or colors: desk signs, business cards, wall banners and light strips.
local Players = game:GetService("Players")

local Ui = require(script.Parent.Ui)
local Util = require(script.Parent.Util)
local Who = require(script.Parent.Who)
local C = Ui.color

local EMPTY = Color3.fromRGB(61, 61, 61) -- carpet and trim of a section nobody has

local Signs = {}

type Sign = { part: BasePart, gui: SurfaceGui, frame: Frame, slot: number, draw: (Frame, any, boolean) -> (), key: string }
local signs: { Sign } = {}
local strips: { [BasePart]: number } = {}
local state: any = nil

-- The team's next pick that hasn't been made, counting the one they're on.
local function nextPick(code: string): any?
	local d = state.draft
	local made = {}
	for _, p in d.picks do
		made[p.overall] = true
	end
	for i = d.current, #d.slots do
		if d.slots[i].team == code and not made[i] and not d.slots[i].skipped then
			return d.slots[i]
		end
	end
	return nil
end

-- Where the lottery put them, if their ball is out.
local function drawn(code: string): number?
	local l = state.draft.lottery
	for _, s in if l then l.shown else {} do
		if s.team == code then
			return s.place
		end
	end
	return nil
end

-- Part of the desk in front of the owner.
local function desk(f: Frame, entry: any, live: boolean)
	local team = entry.team
	local color = if live then C.accent else Util.block(team)
	Ui.box(f, 0, 0, 400, 100, color)
	Ui.crest(f, 12, 14, 72, team, color)
	Ui.text(f, { Text = string.upper(team.City), X = 100, Y = 8, W = 290, Size = 32, Color = Util.ink(color), Fit = true })
	Ui.text(f, { Text = if live then "ON THE CLOCK" else string.upper(team.Nick), X = 100, Y = 36, W = 290, Size = 54, Color = Util.ink(color), Fit = true })
end

-- The team's business card: logo, name and who runs it.
local function card(f: Frame, entry: any, live: boolean)
	local team = entry.team
	local a = Util.block(team)
	local ink = Util.ink(a)
	Ui.box(f, 0, 0, 700, 246, a)
	Ui.crest(f, 48, 38, 170, team, a)
	Ui.text(f, { Text = string.upper(team.City), X = 246, Y = 52, W = 426, Size = 60, Color = ink, Fit = true })
	Ui.text(f, { Text = string.upper(team.Nick), X = 246, Y = 106, W = 426, Size = 100, Color = ink, Fit = true })
	Ui.box(f, 0, 246, 700, 154, if live then C.accent else C.panel)
	local owner = Who.owner(entry)
	if live then
		Ui.text(f, { Text = "ON THE CLOCK", X = 48, Y = 266, W = 604, H = 122, Size = 104, Color = Util.ink(C.accent), Fit = true })
	elseif owner then
		Ui.head(f, 48, 278, 96, owner.id or "", C.light)
		Ui.text(f, { Text = owner.name, X = 164, Y = 274, W = 488, Size = 64, Fit = true })
		Ui.text(f, { Text = "Team owner", X = 164, Y = 336, W = 300, Size = 42, Color = C.muted, Weight = "medium" })
	else
		Ui.text(f, { Text = "OWNER TO BE ANNOUNCED", X = 48, Y = 300, W = 604, Size = 50, Fit = true })
	end
end

local function banner(f: Frame, entry: any, _live: boolean)
	local team = entry.team
	local a, bright = Util.block(team), Util.onTeam(team)
	Ui.box(f, 0, 0, 480, 800, a)
	for i = 0, 2 do -- cloth stripes, like a scarf
		Ui.box(f, 0, 22 + i * 34, 480, 16, bright)
		Ui.box(f, 0, 694 + i * 34, 480, 16, bright)
	end
	Ui.crest(f, 85, 160, 310, team, a)
	Ui.text(f, { Text = string.upper(team.City), X = 30, Y = 500, W = 420, Size = 68, Align = "Center", Color = Util.ink(a), Fit = true })
	Ui.text(f, { Text = string.upper(team.Nick), X = 30, Y = 566, W = 420, Size = 116, Align = "Center", Color = Util.ink(a), Fit = true })
end

-- The logo set into the marble of the owner's table.
local function inlay(f: Frame, entry: any, _live: boolean)
	Ui.crest(f, 15, 15, 270, entry.team)
end

-- The tablets on the owner's table: when their next pick is.
local function tablet(f: Frame, entry: any, live: boolean)
	local team = entry.team
	local color = Util.block(team)
	Ui.box(f, 0, 0, 360, 178, color)
	Ui.crest(f, 18, 24, 84, team, color)
	local l = state.draft.lottery
	if l and l.step ~= "done" then
		-- Their place once it's drawn. Until then there's no order to show.
		local place = drawn(team.Code)
		Ui.text(f, { Text = if place then "YOUR PICK" else "LOTTERY", X = 118, Y = 28, W = 226, Size = 44, Color = Util.ink(color), Fit = true })
		Ui.text(f, { Text = if place then `#{place}` else "?", X = 118, Y = 68, W = 226, Size = 100, Color = Util.ink(color), Fit = true })
		Ui.text(f, { Text = if place then "From the lottery" else "Still in the bowl", X = 18, Y = 188, W = 324, Size = 44, Color = C.white, Weight = "medium", Fit = true })
		return
	end
	Ui.text(f, { Text = if live then "YOU'RE UP" else "NEXT PICK", X = 118, Y = 28, W = 226, Size = 44, Color = Util.ink(color), Fit = true })
	local pick = nextPick(team.Code)
	Ui.text(f, { Text = if pick then `#{pick.overall}` else "DONE", X = 118, Y = 68, W = 226, Size = 100, Color = Util.ink(color), Fit = true })
	Ui.text(f, { Text = if pick then `Round {pick.round}` else "No picks left", X = 18, Y = 188, W = 324, Size = 44, Color = C.white, Weight = "medium", Fit = true })
end

-- The league's logo on the podium.
local function seal(f: Frame)
	Ui.ball(f, 20, 20, 260)
end

local function empty(f: Frame, w: number, h: number)
	local size = math.min(w, h) * 0.62
	Ui.ball(f, (w - size) / 2, (h - size) / 2, size)
end

local function refresh()
	if not state then
		return
	end
	local slot = state.draft.slots[state.draft.current]
	local function at(section: number): (any?, boolean)
		local code = state.draft.sections[section]
		local entry = if code and code ~= "" then state.rosters[code] else nil
		return entry, entry ~= nil and slot ~= nil and slot.team == code and state.draft.phase == "live"
	end
	for i = #signs, 1, -1 do -- the lottery set comes and goes, and takes its signs with it
		if not signs[i].part:IsDescendantOf(workspace) then
			signs[i].gui:Destroy()
			table.remove(signs, i)
		end
	end
	for _, s in signs do
		if s.slot == 0 then -- the league's own, drawn once
			if s.key == "" then
				s.key = "league"
				s.draw(s.frame, nil, false)
			end
			continue
		end
		local entry, live = at(s.slot)
		local owner = if entry then Who.owner(entry) else nil
		local key = if entry then `{entry.team.Code}{entry.team.Name}{entry.team.Primary}{entry.team.Secondary}{entry.team.Logo}{Ui.broken[Util.image(entry.team.Logo)]}{live}{owner and owner.name}{if s.draw == tablet then (nextPick(entry.team.Code) or { overall = 0 }).overall else ""}{if s.draw == tablet and state.draft.lottery then `{state.draft.lottery.step == "done"}{drawn(entry.team.Code)}` else ""}` else "none"
		if s.key ~= key then
			s.key = key
			s.frame:ClearAllChildren()
			if entry then
				s.draw(s.frame, entry, live)
			else
				empty(s.frame, s.frame.Size.X.Offset, s.frame.Size.Y.Offset)
			end
		end
	end
	for part, section in strips do
		local entry = at(section)
		if part.Name == "SectionCarpet" then
			part.Color = if entry then Util.block(entry.team):Lerp(C.black, 0.25) else EMPTY
		else
			part.Color = if entry then Util.block(entry.team) else EMPTY
		end
	end
end

local KINDS: { [string]: any } = {
	Sign = { w = 400, h = 100, draw = desk, faces = { Enum.NormalId.Back, Enum.NormalId.Front } },
	Card = { w = 700, h = 400, draw = card, faces = { Enum.NormalId.Back, Enum.NormalId.Front } },
	TableLogo = { w = 300, h = 300, draw = inlay, faces = { Enum.NormalId.Back }, near = 90, clear = true },
	Tablet = { w = 360, h = 240, draw = tablet, faces = { Enum.NormalId.Back }, near = 90 },
	LeagueSeal = { w = 300, h = 300, draw = seal, faces = { Enum.NormalId.Back } },
	Banner = { w = 480, h = 800, draw = banner, faces = { Enum.NormalId.Front } },
}

-- Hand every part of the hall to this; it keeps the ones it knows.
function Signs.add(part: Instance)
	local section = part:GetAttribute("Slot")
	if not part:IsA("BasePart") or type(section) ~= "number" then
		return
	end
	if part.Name == "TeamTrim" or part.Name == "SectionCarpet" then
		strips[part] = section
		return
	end
	local kind = KINDS[part.Name]
	if not kind then
		return
	end
	for _, normal in kind.faces do
		local gui = Ui.new("SurfaceGui", {
			Name = "DraftSign",
			Adornee = part,
			Face = normal,
			SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
			CanvasSize = Vector2.new(kind.w, kind.h),
			LightInfluence = 0,
			ResetOnSpawn = false,
			MaxDistance = kind.near or 400,
		}, Players.LocalPlayer:WaitForChild("PlayerGui"))
		local frame = Ui.box(gui, 0, 0, kind.w, kind.h, C.dark)
		if kind.clear then -- let the marble show around the logo
			frame.BackgroundTransparency = 1
		end
		table.insert(signs, { part = part, gui = gui, frame = frame, slot = section, draw = kind.draw, key = "" })
	end
end

function Signs.set(newState: any)
	state = newState
	refresh()
end

function Signs.refresh()
	refresh()
end

return Signs
