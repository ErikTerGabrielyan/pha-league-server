--!strict
-- Scouting and the draft room, in one window. Anyone can open it to search the players still on the board and save a
-- private list. For whoever runs a team it opens by itself when they're on the clock, with their list first, and lets
-- them make the pick. It only sends requests; the server checks every one.
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

local Shared = script.Parent
local Config = require(Shared.Config) :: any
local PlayerCard = require(Shared.PlayerCard)
local Screens = require(Shared.Screens)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local Who = require(Shared.Who)
local C = Ui.color
local ActionFunction = Shared:WaitForChild("Remotes"):WaitForChild("Action") :: RemoteFunction

local DraftRoom = {}

local W, H = 1180, 680
local HEAD, FOOT = 92, 76
local LIST = 430 -- width of the player list
local ROW = 58

local state: any = nil
local window: Frame? = nil
local openButton: TextButton? = nil
local header: Frame, detail: Frame, foot: Frame, list: ScrollingFrame
local clock: TextLabel? = nil
local clockBox: Frame? = nil
local search: TextBox
local chips: { [string]: TextButton } = {}
local filter, sort = "all", "stars"
local selected: string? = nil
local confirming = false
local message, messageGood = "", true
local saved: { { id: string, name: string } } = {} -- this player's list, in their own order
local profiles: { [string]: any } = {} -- id -> profile, or false while it loads
local wasUp = false
local listKey = ""

-- ---------------------------------------------------------------- whose room is this
-- The team this player picks for. An admin with no team follows whoever is on the clock.
local function myTeam(): (any?, boolean)
	local d = state.draft
	local slot = d.slots[d.current]
	local me = Players.LocalPlayer.UserId
	if slot and Who.runs(state.rosters[slot.team], me, Config.Access.CoachesCanPick) then
		return state.rosters[slot.team], true
	end
	for _, code in d.order do
		if Who.runs(state.rosters[code], me, Config.Access.CoachesCanPick) then
			return state.rosters[code], false
		end
	end
	if DraftRoom.admin and slot then
		return state.rosters[slot.team], true
	end
	return nil, false
end
DraftRoom.admin = false

local function canPickNow(): boolean
	local _, up = myTeam()
	return up and state.draft.phase == "live" and not state.draft.pickIn
end

local function fits(p: any, entry: any?): boolean
	return not entry or not state.draft.enforceCap or entry.used + (p.stars or 0) <= state.draft.cap
end

-- ---------------------------------------------------------------- small pieces
local function button(parent: Instance, text: string, x: number, y: number, w: number, h: number, size: number, color: Color3, click: () -> ()): TextButton
	local b = Ui.new("TextButton", {
		Text = text, Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BorderSizePixel = 0,
		BackgroundColor3 = color, TextColor3 = Util.ink(color), FontFace = Ui.fonts.bold, TextSize = size, AutoButtonColor = true,
	}, parent)
	b.Activated:Connect(click)
	return b
end

local function goalie(p: any): boolean
	if p.position and p.position ~= "Anywhere" then
		return p.position == "Goalkeeper"
	end
	return p.position == "Anywhere" or p.plays == "Goalkeeper" or p.plays == "Both"
end
local function field(p: any): boolean
	if p.position and p.position ~= "Anywhere" then
		return p.position ~= "Goalkeeper"
	end
	return p.position == "Anywhere" or p.plays ~= "Goalkeeper"
end

local function savedAt(id: string): number?
	for i, s in saved do
		if s.id == id then
			return i
		end
	end
	return nil
end

local saveToken = 0
-- Keeps the list on the server, so it's still there after leaving and coming back. Waits for a pause in the clicking.
local function storeList()
	saveToken += 1
	local mine = saveToken
	task.delay(1.5, function()
		if saveToken == mine then
			pcall(function()
				ActionFunction:InvokeServer("saveList", saved)
			end)
		end
	end)
end

local SORTS: { any } = {
	{ "stars", "Rating" }, { "pts", "Points" }, { "sv", "Saves" }, { "awards", "Awards" }, { "name", "A-Z" },
}

local function results(entry: any?): { any }
	local want = string.lower(search.Text)
	local out = {}
	if filter == "saved" then
		-- In the order they were ranked. Anyone who's gone stays on the list, marked with the team that took them.
		local open, gone = {}, {}
		for _, p in state.prospects do
			open[p.id] = p
		end
		for _, s in saved do
			if want == "" or string.find(string.lower(s.name), want, 1, true) then
				if open[s.id] then
					table.insert(out, open[s.id])
				else
					for _, pick in state.draft.picks do
						if pick.id == s.id then
							table.insert(gone, { id = s.id, name = s.name, takenBy = state.rosters[pick.team].team, overall = pick.overall })
						end
					end
				end
			end
		end
		table.move(gone, 1, #gone, #out + 1, out)
		return out
	end
	for _, p in state.prospects do
		local ok = want == "" or string.find(string.lower(p.name), want, 1, true) ~= nil
		if filter == "fits" then
			ok = ok and fits(p, entry)
		elseif filter == "goal" then
			ok = ok and goalie(p)
		elseif filter == "field" then
			ok = ok and field(p)
		end
		if ok then
			table.insert(out, p)
		end
	end
	table.sort(out, function(a, b)
		if sort ~= "name" then
			local x = if sort == "awards" then (a.awards or 0) + (a.titles or 0) else a[sort] or 0
			local y = if sort == "awards" then (b.awards or 0) + (b.titles or 0) else b[sort] or 0
			if x ~= y then
				return x > y
			end
		end
		return string.lower(a.name) < string.lower(b.name)
	end)
	return out
end

-- ---------------------------------------------------------------- drawing
local render: () -> ()

local function choose(id: string)
	selected = id
	confirming = false
	message = ""
	if profiles[id] == nil then
		profiles[id] = false
		task.spawn(function()
			local sent, ok, profile = pcall(function()
				return ActionFunction:InvokeServer("profile", id)
			end)
			if sent and ok then
				profiles[id] = profile
			else
				profiles[id] = nil -- ask again next time they're chosen
			end
			if selected == id then
				render()
			end
		end)
	end
	render()
end

local function drawHeader(entry: any?, up: boolean)
	header:ClearAllChildren()
	local d = state.draft
	local slot = d.slots[d.current]
	local team = if entry then entry.team else nil
	if team then
		Ui.crest(header, 12, 9, HEAD - 22, team, C.dark)
	else
		Ui.ball(header, 12, 10, 68)
	end
	Ui.box(header, 0, HEAD - 4, W, 4, C.accent)
	local live = d.phase == "live" or d.phase == "paused"
	local title = if d.phase == "done" then "THE DRAFT IS COMPLETE"
		elseif not live then "SCOUTING"
		elseif d.pickIn and up then "YOUR PICK IS IN"
		elseif up then "YOU'RE ON THE CLOCK"
		else "SCOUTING"
	Ui.text(header, { Text = title, X = 106, Y = 2, W = 560, Size = 56, Color = C.white, Fit = true })
	local line = if not slot then ""
		elseif up then `{team.Name}, round {slot.round}, pick {slot.overall}`
		else `{state.rosters[slot.team].team.Nick} are up now, round {slot.round}, pick {slot.overall}`
	if not live then
		line = `{#state.prospects} players on the board. Save the ones you like to your list`
	end
	if live and not up and team then
		for i = d.current + 1, #d.slots do
			if d.slots[i].team == team.Code and not d.slots[i].skipped then
				line ..= `. You're up in {i - d.current}.`
				break
			end
		end
	end
	Ui.text(header, { Text = line, X = 106, Y = 52, W = 560, Size = 30, Color = C.quiet, Weight = "medium", Fit = true })
	if entry then
		Ui.cap(header, 690, 24, 200, entry.used, d.cap, C.accent, true)
	end
	clockBox = Ui.box(header, 912, 0, 180, HEAD - 4, C.dark)
	clock = Ui.text(clockBox :: Frame, { Text = "", X = 10, Y = 0, W = 160, H = HEAD - 4, Size = 78, Align = "Center", Color = C.white })
	button(header, "X", W - 66, 22, 44, 44, 26, C.light, function()
		DraftRoom.close()
	end)
end

local function drawList(entry: any?)
	local found = results(entry)
	local key = table.concat({ filter, sort, search.Text, selected or "", if entry then tostring(entry.used) .. entry.team.Code else "" }, "|")
	for _, p in found do
		key ..= `{p.id}{p.stars}{p.position}{savedAt(p.id)}{p.takenBy and p.takenBy.Code}`
	end
	if key == listKey then
		return
	end
	listKey = key
	for _, c in list:GetChildren() do
		c:Destroy()
	end
	for i, p in found do
		if p.takenBy then
			local row = Ui.box(list, 0, (i - 1) * ROW, LIST - 14, ROW - 5, C.light)
			Ui.crest(row, 12, 6, 41, p.takenBy)
			Ui.text(row, { Text = p.name, X = 64, Y = 3, W = 290, Size = 28, Fit = true, Color = C.muted })
			Ui.text(row, { Text = `Drafted {string.lower(Util.ordinal(p.overall))} by the {p.takenBy.Nick}`, X = 64, Y = 29, W = 290, Size = 19, Color = C.muted, Weight = "regular", Fit = true })
			continue
		end
		local on = p.id == selected
		local row = Ui.new("TextButton", {
			Text = "", AutoButtonColor = not on, BorderSizePixel = 0, BackgroundColor3 = if on then C.light else C.panel,
			Position = UDim2.fromOffset(0, (i - 1) * ROW), Size = UDim2.fromOffset(LIST - 14, ROW - 5),
		}, list)
		if on then
			Ui.box(row, 0, 0, 6, ROW - 5, C.accent)
		end
		local ok = fits(p, entry)
		Ui.head(row, 12, 6, 41, p.id)
		Ui.text(row, { Text = p.name, X = 64, Y = 3, W = if filter == "saved" then 142 else 176, Size = 28, Fit = true, Color = if ok then C.text else C.muted })
		Ui.text(row, { Text = Util.position(p), X = 64, Y = 29, W = 176, Size = 19, Color = C.muted, Weight = "regular" })
		Ui.text(row, { Text = if p.stars then `{Util.stars(p.stars)}★` else "NR", X = 244, Y = 3, W = 116, Size = 28, Align = "Right", Color = if not ok then C.bad elseif p.stars then C.text else C.muted })
		local stat = if not ok then "Over your cap"
			elseif p.rookie then "First season"
			elseif p.keeper then `{Util.commas(p.sv)} saves`
			else `{Util.commas(p.pts)} pts`
		Ui.text(row, { Text = stat, X = 244, Y = 29, W = 116, Size = 19, Align = "Right", Color = if ok then C.muted else C.bad, Weight = "regular" })
		local save = Ui.new("TextButton", {
			Text = if savedAt(p.id) then "★" else "☆", BackgroundTransparency = 1, FontFace = Ui.fonts.bold, TextSize = 30,
			TextColor3 = if savedAt(p.id) then C.text else C.muted, Position = UDim2.fromOffset(LIST - 52, 0), Size = UDim2.fromOffset(38, ROW - 5),
		}, row)
		save.Activated:Connect(function()
			local at = savedAt(p.id)
			if at then
				table.remove(saved, at)
			elseif #saved < 60 then
				table.insert(saved, { id = p.id, name = p.name })
			end
			storeList()
			render()
		end)
		if filter == "saved" and search.Text == "" and i > 1 then
			-- Move them up the list.
			local up = Ui.new("TextButton", {
				Text = "▲", BackgroundTransparency = 1, FontFace = Ui.fonts.bold, TextSize = 20, TextColor3 = C.muted,
				Position = UDim2.fromOffset(208, 0), Size = UDim2.fromOffset(36, ROW - 5),
			}, row)
			up.Activated:Connect(function()
				local at, above = savedAt(p.id), savedAt(found[i - 1].id)
				if at and above then
					saved[at], saved[above] = saved[above], saved[at]
					storeList()
					render()
				end
			end)
		end
		row.Activated:Connect(function()
			choose(p.id)
		end)
	end
	if #found == 0 then
		Ui.text(list, { Text = if filter == "saved" then "Tap ☆ next to a player to keep them here." else "Nobody matches that.", X = 6, Y = 10, W = LIST - 30, Size = 24, Color = C.muted, Weight = "medium", Fit = true })
	end
	list.CanvasSize = UDim2.fromOffset(0, #found * ROW)
end

local function drawDetail(entry: any?, p: any?)
	detail:ClearAllChildren()
	local w, h = W - LIST - 40, H - HEAD - FOOT - 24
	if not p then
		Ui.text(detail, { Text = "Choose a player to see everything about them.", X = 0, Y = h / 2 - 20, W = w, Size = 34, Align = "Center", Color = C.muted, Weight = "medium", Fit = true })
		return
	end
	local profile = profiles[p.id]
	-- Who they are.
	local face = Ui.box(detail, 0, 0, 190, 190, C.light)
	face.BackgroundColor3 = if entry then Util.block(entry.team) else C.light
	Ui.avatar(face, 0, 0, 190, p.id)
	Ui.text(detail, { Text = p.name, X = 208, Y = -4, W = w - 208, Size = 66, Fit = true })
	local place = Ui.box(detail, 208, 66, 200, 32, C.dark)
	Ui.text(place, { Text = string.upper(Util.position(p)), X = 10, Y = 0, W = 180, H = 32, Size = 24, Align = "Center", Color = C.white, Fit = true })
	Ui.stars(detail, 424, 67, 30, p.stars)
	if not profile then
		Ui.text(detail, { Text = if profile == false then "Loading their history..." else "Their history didn't load. Choose them again to retry.", X = 208, Y = 112, W = w - 208, Size = 28, Color = C.muted, Weight = "medium" })
		return
	end
	local career = profile.career or {}
	local seasons = career.seasons or 0
	local about = if seasons == 0 then "First FBL season" else `{seasons} season{if seasons == 1 then "" else "s"}, {Util.commas(career.gp or 0)} games`
	if profile.teams then
		about ..= `. Played for {table.concat(profile.teams, ", ", 1, math.min(#profile.teams, 9))}`
	end
	Ui.text(detail, { Text = about, X = 208, Y = 106, W = w - 208, Size = 27, Color = C.muted, Weight = "medium", Fit = true })
	local more = {}
	if profile.best and (profile.best.pts or 0) > 0 and not PlayerCard.isKeeper(career) then
		table.insert(more, `Best season: {Util.commas(profile.best.pts)} points for {profile.best.t} in {profile.best.label}`)
	end
	local first = profile.drafted and profile.drafted[#profile.drafted]
	if first then
		table.insert(more, `First drafted {string.lower(Util.ordinal(first.pick))} overall by {first.team} in S{first.s}`)
	end
	for i, text in more do
		Ui.text(detail, { Text = text, X = 208, Y = 134 + (i - 1) * 27, W = w - 208, Size = 25, Weight = "regular", Fit = true })
	end

	-- All-time numbers with their league rank.
	local ranks = profile.ranks or {}
	local keys = { { "pts", "POINTS" }, { "ast", "ASSISTS" }, { "tka", "TAKEAWAYS" }, { "int", "INTERCEPTIONS" }, { "sv", "SAVES" } }
	if PlayerCard.isKeeper(career) then
		table.insert(keys, 1, table.remove(keys) :: any)
	end
	local tw = (w - 32) / 5
	for i, k in keys do
		local t = Ui.box(detail, (i - 1) * (tw + 8), 202, tw, 88, if i == 1 then C.accent else C.panel)
		local ink = if i == 1 then Util.ink(C.accent) else C.text
		Ui.box(t, 0, 0, tw, 3, C.text)
		Ui.text(t, { Text = Util.commas(career[k[1]] or 0), X = 10, Y = 6, W = tw - 20, Size = 46, Color = ink })
		Ui.text(t, { Text = k[2], X = 10, Y = 56, W = tw - 20, Size = 21, Color = if i == 1 then ink else C.muted, Fit = true })
		local rank = ranks[k[1]]
		if rank and rank <= 100 then
			Ui.text(t, { Text = `#{rank}`, X = 10, Y = 10, W = tw - 20, Size = 24, Color = ink, Align = "Right" })
		end
	end

	-- Everything they've won, and every season they've played. Both scroll.
	local y = 306
	local half = 290
	local function scroller(x: number, sw: number, rows: number, size: number): ScrollingFrame
		return Ui.new("ScrollingFrame", {
			Position = UDim2.fromOffset(x, y + 34), Size = UDim2.fromOffset(sw, h - y - 34), BackgroundTransparency = 1, BorderSizePixel = 0,
			ScrollBarThickness = 5, ScrollBarImageColor3 = C.muted, CanvasSize = UDim2.fromOffset(0, rows * size), ScrollingDirection = Enum.ScrollingDirection.Y,
		}, detail)
	end
	local honors = PlayerCard.honors(profile)
	Ui.text(detail, { Text = "ACCOLADES", X = 0, Y = y, W = half, Size = 30 })
	local left = scroller(0, half, math.max(#honors, 1), 27)
	if #honors == 0 then
		Ui.text(left, { Text = "None yet", X = 0, Y = 0, W = half, Size = 25, Color = C.muted, Weight = "medium" })
	end
	for i, text in honors do
		Ui.text(left, { Text = text, X = 0, Y = (i - 1) * 27, W = half - 14, Size = 25, Weight = "medium", Fit = true })
	end

	Ui.rule(detail, 0, y + 30, half, C.text)
	local columns = if (career.sv or 0) > 0 then { "gp", "pts", "ast", "tka", "int", "sv", "ga" } else { "gp", "pts", "ast", "tka", "int" }
	local x0 = half + 14
	local rw = w - x0
	Ui.text(detail, { Text = "SEASONS", X = x0, Y = y, W = 120, Size = 30 })
	local cw = (rw - 120 - 10) / #columns
	for c, k in columns do
		Ui.text(detail, { Text = string.upper(k), X = x0 + 110 + (c - 1) * cw, Y = y + 5, W = cw, Size = 22, Align = "Right", Color = C.muted, Weight = "medium" })
	end
	Ui.rule(detail, x0, y + 30, rw, C.text)
	local rows = profile.rows or {}
	local right = scroller(x0, rw, math.max(#rows, 1), 27)
	if #rows == 0 then
		Ui.text(right, { Text = "No games yet", X = 0, Y = 0, W = rw, Size = 25, Color = C.muted, Weight = "medium" })
	end
	for i, r in rows do
		local ry = (i - 1) * 27
		Ui.rule(right, 0, ry + 25, rw - 8)
		Ui.text(right, { Text = r.label, X = 4, Y = ry, W = 50, Size = 24, Color = C.muted, Weight = "medium" })
		Ui.text(right, { Text = r.t, X = 56, Y = ry, W = 60, Size = 24 })
		for c, k in columns do
			Ui.text(right, { Text = Util.commas(r[k] or 0), X = 110 + (c - 1) * cw, Y = ry, W = cw, Size = 24, Align = "Right", Weight = "medium" })
		end
	end
end

local function pick(p: any)
	confirming = false
	message, messageGood = "Sending your pick...", true
	render()
	task.spawn(function()
		local sent, ok, why = pcall(function()
			return ActionFunction:InvokeServer("pick", { id = p.id })
		end)
		messageGood = sent and ok
		message = if not sent then "That didn't reach the server. Try again." elseif not ok then why or "That didn't work." else `{p.name} is in. Watch the big screen.`
		render()
	end)
end

local function drawFoot(entry: any?, p: any?)
	foot:ClearAllChildren()
	Ui.box(foot, 0, 0, W, FOOT, C.panel)
	Ui.rule(foot, 0, 0, W, C.text)
	local live = canPickNow()
	if confirming and p and live then
		local slot = state.draft.slots[state.draft.current]
		Ui.text(foot, { Text = `Draft {p.name} {string.lower(Util.ordinal(slot.overall))} overall?`, X = 20, Y = 0, W = W - 540, H = FOOT, Size = 40, Fit = true })
		button(foot, "NOT YET", W - 500, 12, 170, FOOT - 24, 28, C.dark, function()
			confirming = false
			render()
		end)
		button(foot, "YES, DRAFT THEM", W - 316, 12, 300, FOOT - 24, 32, C.accent, function()
			pick(p)
		end)
		return
	end
	local info = message
	if info == "" and not entry then
		info = `{#saved} on your list. Only owners and coaches can pick.`
	elseif info == "" and p and entry then
		info = if fits(p, entry) then `{Util.stars(entry.used + (p.stars or 0))} of {state.draft.cap} stars after this pick` else `{p.name} would put you over the {state.draft.cap} star cap`
	end
	Ui.text(foot, { Text = info, X = 20, Y = 0, W = W - 360, H = FOOT, Size = 30, Weight = "medium", Fit = true, Color = if not messageGood or (p and not fits(p, entry)) then C.bad else C.text })
	if not entry then
		return
	end
	local ready = live and p ~= nil and fits(p, entry)
	local label = if state.draft.pickIn then "PICK IS IN" elseif state.draft.phase == "done" then "DRAFT COMPLETE" elseif state.draft.phase == "setup" then "NOT STARTED YET" elseif not live then "NOT YOUR PICK YET" elseif p then "DRAFT PLAYER" else "CHOOSE A PLAYER"
	local b = button(foot, label, W - 316, 12, 300, FOOT - 24, 32, if ready then C.accent else C.light, function()
		if ready then
			confirming = true
			message = ""
			render()
		end
	end)
	if not ready then
		b.TextColor3 = C.muted
		b.AutoButtonColor = false
	end
end

local shownDetail: any = nil
render = function()
	if not state or not window or not window.Visible then
		return
	end
	local entry, up = myTeam()
	local p: any = nil
	for _, x in state.prospects do
		if x.id == selected then
			p = x
		end
	end
	drawHeader(entry, up)
	drawList(entry)
	-- Redrawn only when it changes, so it doesn't jump back to the top while someone is reading.
	local key = if p then `{p.id}{p.stars}{p.position}{profiles[p.id] ~= nil and profiles[p.id] ~= false}{profiles[p.id] == nil}{entry and entry.team.Primary}` else "none"
	if key ~= shownDetail then
		shownDetail = key
		drawDetail(entry, p)
	end
	drawFoot(entry, p)
	for name, b in chips do
		local on = name == `filter:{filter}` or name == `sort:{sort}`
		b.BackgroundColor3 = if on then C.dark else C.light
		b.TextColor3 = if on then C.white else C.text
	end
end

-- ---------------------------------------------------------------- open and close
function DraftRoom.open()
	if not window or not state then
		return
	end
	if not window.Visible then
		local card = window.Parent and window.Parent:FindFirstChild("Drafted")
		if card then
			card:Destroy() -- "you've been drafted" would cover it
		end
		window.Visible = true
		window.Position = UDim2.new(0.5, 0, 0.5, 60)
		TweenService:Create(window, TweenInfo.new(0.45, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), { Position = UDim2.new(0.5, 0, 0.5, 0) }):Play()
	end
	if not selected and state.prospects[1] then
		choose(state.prospects[1].id)
	else
		render()
	end
end

function DraftRoom.close()
	if window then
		window.Visible = false
	end
end

function DraftRoom.toggle()
	if window and window.Visible then
		DraftRoom.close()
	else
		DraftRoom.open()
	end
end

function DraftRoom.set(newState: any)
	state = newState
	if not window then
		return
	end
	local entry, up = myTeam()
	if openButton then
		openButton.Text = if up and canPickNow() then "Make your pick" else "Scouting"
		local color = if up and canPickNow() then C.accent else C.dark
		openButton.BackgroundColor3, openButton.TextColor3 = color, Util.ink(color)
	end
	local onClock = up and canPickNow() and Who.runs(entry, Players.LocalPlayer.UserId, Config.Access.CoachesCanPick)
	if onClock and not wasUp and Players.LocalPlayer:GetAttribute("DraftPhoto") then
		onClock = false -- on again right away: it opens when their jersey photo is done
	elseif onClock and not wasUp then
		message, confirming = "", false
		search.Text = ""
		-- Start on their own list if anyone on it is still there.
		filter = "all"
		for _, p in state.prospects do
			if savedAt(p.id) then
				filter = "saved"
			end
		end
		local best = results(entry)[1]
		if best then
			choose(best.id)
		end
		-- Someone busy in the draft controls keeps them: the yellow "Make your pick" button opens this.
		local panel = window.Parent and window.Parent:FindFirstChild("Panel") :: Frame?
		if not (panel and panel.Visible) then
			DraftRoom.open()
		end
	elseif wasUp and not onClock and window.Visible then
		-- Their pick is in. Get out of the way of the big moment.
		window.Visible = false
		message = ""
	end
	wasUp = onClock -- a pick that's taken back opens the room again
	-- Whoever they were reading about is gone: move on to the next player in view.
	if window.Visible and selected then
		local still = false
		for _, p in state.prospects do
			still = still or p.id == selected
		end
		if not still then
			local found = results(entry)[1]
			if found and not found.takenBy then
				choose(found.id)
				return
			end
		end
	end
	render()
end

function DraftRoom.step(t: number)
	if window and window.Visible and state and clock then
		local left = Screens.timeLeft(t)
		local d = state.draft
		clock.Text = if d.phase == "live" or d.phase == "paused" then Util.clock(left) else ""
		if clockBox then
			clockBox.BackgroundColor3 = if d.phase == "live" and not d.pickIn and left <= 10 then C.bad else C.dark
		end
	end
end

function DraftRoom.start(gui: ScreenGui, addButton: (string, () -> ()) -> TextButton)
	local frame = Ui.box(gui, 0, 0, W, H, C.bg)
	window = frame
	Players.LocalPlayer:GetAttributeChangedSignal("DraftPhoto"):Connect(function()
		if state and state.draft and state.rosters and state.prospects and state.screen then
			DraftRoom.set(state)
		end
	end)
	frame.Name = "DraftRoom"
	frame.Active = true
	frame.Visible = false
	frame.ZIndex = 3
	frame.ClipsDescendants = true
	frame.AnchorPoint = Vector2.new(0.5, 0.5)
	frame.Position = UDim2.fromScale(0.5, 0.5)
	local scale = Ui.new("UIScale", {}, frame)
	local camera = workspace.CurrentCamera
	local function fit()
		local v = camera.ViewportSize
		scale.Scale = math.clamp(math.min((v.Y - 100) / H, (v.X - 24) / W), 0.3, 1.4)
	end
	fit()
	camera:GetPropertyChangedSignal("ViewportSize"):Connect(fit)

	header = Ui.box(frame, 0, 0, W, HEAD, C.dark)
	header.ClipsDescendants = true
	search = Ui.new("TextBox", {
		PlaceholderText = "Search players still on the board", PlaceholderColor3 = C.muted, Text = "", ClearTextOnFocus = false,
		Position = UDim2.fromOffset(14, HEAD + 12), Size = UDim2.fromOffset(LIST - 14, 38), BackgroundColor3 = C.panel, BorderSizePixel = 0,
		TextColor3 = C.text, FontFace = Ui.fonts.regular, TextSize = 21, TextXAlignment = Enum.TextXAlignment.Left,
	}, frame)
	Ui.new("UIPadding", { PaddingLeft = UDim.new(0, 12) }, search)
	search:GetPropertyChangedSignal("Text"):Connect(function()
		render()
	end)
	local function chipRow(kind: string, y: number, options: { any }, set: (string) -> ())
		local cw = (LIST - 14 - (#options - 1) * 5) / #options
		for i, o in options do
			local b = button(frame, o[2], 14 + (i - 1) * (cw + 5), y, cw, 28, 17, C.light, function()
				set(o[1])
				render()
			end)
			b.FontFace = Ui.fonts.medium
			chips[`{kind}:{o[1]}`] = b
		end
	end
	chipRow("filter", HEAD + 58, { { "all", "All" }, { "fits", "Fits cap" }, { "field", "Field" }, { "goal", "Goalies" }, { "saved", "My list" } }, function(v)
		filter = v
	end)
	chipRow("sort", HEAD + 91, SORTS, function(v)
		sort = v
	end)
	list = Ui.new("ScrollingFrame", {
		Position = UDim2.fromOffset(14, HEAD + 128), Size = UDim2.fromOffset(LIST - 4, H - HEAD - FOOT - 136), BackgroundTransparency = 1, BorderSizePixel = 0,
		ScrollBarThickness = 5, ScrollBarImageColor3 = C.muted, CanvasSize = UDim2.new(), ScrollingDirection = Enum.ScrollingDirection.Y,
	}, frame)
	detail = Ui.box(frame, LIST + 24, HEAD + 14, W - LIST - 40, H - HEAD - FOOT - 24)
	foot = Ui.box(frame, 0, H - FOOT, W, FOOT)
	openButton = addButton("Scouting", DraftRoom.toggle)
	task.spawn(function()
		local sent, ok, kept = pcall(function()
			return ActionFunction:InvokeServer("list")
		end)
		if sent and ok and type(kept) == "table" and #saved == 0 then
			saved = kept
			render()
		end
	end)
end

return DraftRoom
