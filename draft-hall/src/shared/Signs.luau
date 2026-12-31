--!strict
-- Name signs around the hall: one on each team table and one above each pair of jerseys.
local Players = game:GetService("Players")

local Ui = require(script.Parent.Ui)
local Util = require(script.Parent.Util)

local Signs = {}

local tables: { [BasePart]: Frame } = {}
local jerseys: { [BasePart]: Frame } = {}
local shown: { [Frame]: string } = {}
local state: any = nil

local function face(part: BasePart, normal: Enum.NormalId, w: number, h: number): Frame
	local gui = Ui.new("SurfaceGui", {
		Name = "DraftSign",
		Adornee = part,
		Face = normal,
		SizingMode = Enum.SurfaceGuiSizingMode.FixedSize,
		CanvasSize = Vector2.new(w, h),
		LightInfluence = 0,
		ResetOnSpawn = false,
		MaxDistance = 180,
	}, Players.LocalPlayer:WaitForChild("PlayerGui"))
	return Ui.box(gui, 0, 0, w, h, Ui.color.black)
end

local function fill(frame: Frame, team: any?, w: number, h: number, live: boolean)
	local key = if team then `{team.Code}{team.Name}{team.Primary}{team.Logo}{live}` else "none"
	if shown[frame] == key then
		return
	end
	shown[frame] = key
	frame:ClearAllChildren()
	if not team then
		Ui.text(frame, { Text = "FBL", X = 0, Y = 0, W = w, H = h, Size = h * 0.7, Align = "Center", Color = Ui.color.light })
		return
	end
	local bright = Util.bright(team)
	Ui.fade(frame, 0, 0, w, h, Util.color(team.Primary), Ui.color.black, 0, 0, 0.4)
	Ui.box(frame, 0, h - 8, w, 8, bright)
	local size = h * 0.68
	Ui.crest(frame, h * 0.12, h * 0.12, size, team)
	Ui.text(frame, { Text = string.upper(team.City), X = h, Y = h * 0.08, W = w - h - 10, Size = h * 0.32, Weight = "medium", Fit = true })
	Ui.text(frame, { Text = if live then "ON THE CLOCK" else string.upper(team.Nick), X = h, Y = h * 0.36, W = w - h - 10, Size = h * 0.5, Color = if live then bright else Ui.color.text, Fit = true })
end

local function refresh()
	if not state then
		return
	end
	local slot = state.draft.slots[state.draft.current]
	for part, frame in tables do
		local code = state.draft.order[part:GetAttribute("Slot") :: number]
		local live = code ~= nil and slot ~= nil and slot.team == code and state.draft.phase == "live"
		fill(frame, code and state.rosters[code].team, 400, 100, live)
	end
	for part, frame in jerseys do
		local code = part:GetAttribute("Team")
		fill(frame, code and state.rosters[code] and state.rosters[code].team, 480, 100, false)
	end
end

function Signs.table(part: BasePart)
	if not tables[part] then
		-- Signs face the seats.
		tables[part] = face(part, Enum.NormalId.Back, 400, 100)
		refresh()
	end
end

function Signs.jersey(part: BasePart)
	if not jerseys[part] then
		jerseys[part] = face(part, Enum.NormalId.Front, 480, 100)
		part:GetAttributeChangedSignal("Team"):Connect(refresh)
		refresh()
	end
end

function Signs.set(newState: any)
	state = newState
	refresh()
end

return Signs
