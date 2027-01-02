--!strict
-- FBL draft hall, server side. Owns the draft, checks who may do what, and tells every client what to show.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TextService = game:GetService("TextService")

local Shared = ReplicatedStorage:WaitForChild("DraftHall")
local Config = require(Shared:WaitForChild("Config")) :: any
local TeamList = require(Shared:WaitForChild("Teams")) :: any
local Util = require(Shared:WaitForChild("Util"))
local Who = require(Shared:WaitForChild("Who"))
local Remotes = Shared:WaitForChild("Remotes")
local StateEvent = Remotes:WaitForChild("State") :: RemoteEvent
local ActionFunction = Remotes:WaitForChild("Action") :: RemoteFunction

local Access = require(script.Parent.Access)
local Archive = require(script.Parent.Archive)
local Fame = require(script.Parent.Fame)
local Roles = require(script.Parent.Roles)
local Backend = require(script.Parent.Backend)
local Calls = require(script.Parent.Calls)
local Doors = require(script.Parent.Doors)
local Engine = require(script.Parent.Engine)
local Lottery = require(script.Parent.Lottery)
local Mirror = require(script.Parent.Mirror)
local Podium = require(script.Parent.Podium)
local Sections = require(script.Parent.Sections)
local Stage = require(script.Parent.Stage)

local function now(): number
	return workspace:GetServerTimeNow()
end

-- ---------------------------------------------------------------- state
local teams: { [string]: any } = {}
for _, t in TeamList do
	teams[t.Code] = t
end

local draft = Engine.new(Config.Draft)
for i = #draft.order, 1, -1 do
	if not teams[draft.order[i]] then
		warn(`[DraftHall] Config.Draft.Order has "{draft.order[i]}", which isn't in Teams. Leaving it out.`)
		table.remove(draft.order, i)
	end
end
draft:_buildSlots()

local function defaultScreen(): any
	local s, e = Config.Screen, Config.Event
	return {
		main = s.Main,
		left = s.Left,
		right = s.Right,
		farleft = s.FarLeft,
		farright = s.FarRight,
		showTopBar = s.ShowTopBar,
		showTicker = s.ShowTicker,
		autoScenes = s.AutoScenes,
		brightness = s.Brightness,
		title = e.Title,
		subtitle = e.Subtitle,
		ticker = e.Ticker,
		headline = "",
		body = "",
		image = "",
		accent = Config.Theme.Accent,
		effects = true,
		sounds = true,
		waitForHost = Config.Reveal.WaitForHost,
		ownerOnStage = Config.Reveal.OwnerOnStage,
		team = draft.order[1],
		player = nil :: string?,
	}
end
local screen: any = defaultScreen()
local spotlight: any = nil -- the player on the "player" scene, with their profile
local positions: { [string]: string } = {} -- what players said they prefer to play, by user ID
local lotteryBalls: { [string]: number } = {} -- how many balls each team gets; one if it isn't in here
local lotteryLast: boolean = Config.Draft.Lottery.FirstBallIsLastPick
local lastPick: any = nil -- the last revealed pick, with the player's profile

local function fillFromLeagueData()
	draft.rosters = {}
	draft.prospects = {}
	local rosters = Archive.rosters()
	for code, list in rosters do
		if teams[code] then
			draft.rosters[code] = {}
			for _, p in list do
				if Config.Draft.StartingRosters ~= "empty" or p.role == "OWN" then
					table.insert(draft.rosters[code], p)
				elseif p.id then
					table.insert(draft.prospects, { id = p.id, name = p.name, stars = p.stars })
				end
			end
		end
	end
	for _, p in Archive.prospects() do
		draft:addProspect(p)
	end
	draft:sortProspects()
end
fillFromLeagueData()

-- ---------------------------------------------------------------- saving
local store: DataStore? = nil
do
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore("FBLDraftHall")
	end)
	if ok then
		store = result
	end
end
local dirty = false
local season: any = nil -- { number, name, cap, test } from the league server
local latest: any = nil -- the newest league data, to start over from after a reset
local activeTeams: { string } = {} -- what the league server says is active
local practice = not Config.Backend.Enabled or Config.Backend.Mode ~= "live" or RunService:IsStudio()
-- Practice drafts are kept apart, so draft night never opens on one.
local saveName: string = if Config.Backend.Enabled and practice then Config.SaveName .. "/practice" else Config.SaveName
local canSave = false -- stays off if the last draft couldn't be read, so it's never overwritten by an empty one

local function saveNow()
	if not store or not dirty or not canSave or not Mirror.hosting() then
		return
	end
	dirty = false
	local ok, err = pcall(function()
		(store :: DataStore):SetAsync(saveName, { draft = draft:save(now()), screen = screen, lastPick = lastPick, positions = positions, lotteryBalls = lotteryBalls, lotteryLast = lotteryLast, calls = Calls.save(), doors = Doors.save() })
	end)
	if not ok then
		dirty = true
		warn("[DraftHall] couldn't save the draft, will try again:", err)
	end
end

local function loadSaved()
	if not store then
		return
	end
	local ok, data = pcall(function()
		return (store :: DataStore):GetAsync(saveName)
	end)
	if not ok then
		warn("[DraftHall] saving is off in this server (turn on Studio Access to API Services to test it):", data)
		return
	end
	canSave = true
	if data and data.draft then
		draft:load(data.draft)
		Calls.load(data.calls)
		Doors.load(data.doors)
		lastPick = data.lastPick
		positions = data.positions or {}
		lotteryBalls = data.lotteryBalls or {}
		if data.lotteryLast ~= nil then
			lotteryLast = data.lotteryLast
		end
		for k, v in data.screen or {} do
			screen[k] = v
		end
	end
end

-- ---------------------------------------------------------------- telling clients
local profiles: { [string]: any } = {} -- kept for a minute, so browsing players doesn't flood the league server
local function profileOf(id: string, name: string): any
	local kept = profiles[id]
	if kept and os.clock() - kept.at < 60 then
		return kept.value
	end
	local value = Backend.profile(id, name) or Archive.find(id, name) or { name = name, id = id, career = { seasons = 0 }, rows = {} }
	profiles[id] = { at = os.clock(), value = value }
	return value
end

local function entryOf(code: string): any
	return if teams[code] then { team = teams[code], players = draft.rosters[code] or {} } else nil
end
local function runsTeam(player: Player, code: string): boolean
	return Who.runs(entryOf(code), player.UserId, Config.Access.CoachesCanPick)
end
local function teamOf(player: Player): string?
	local all = {}
	for code in teams do
		all[code] = entryOf(code)
	end
	return Who.teamOf(all, player.UserId)
end

local function draftPayload(): any
	local picks = {}
	for _, p in draft.picks do
		table.insert(picks, p)
	end
	table.sort(picks, function(a, b)
		return a.overall < b.overall
	end)
	return {
		phase = draft.phase,
		rounds = draft.rounds,
		snake = draft.snake,
		secondsPerPick = draft.secondsPerPick,
		timeUp = draft.whenTimeRunsOut,
		order = draft.order,
		sections = Sections.list,
		slots = draft.slots,
		picks = picks,
		current = draft.current,
		deadline = draft.deadline,
		remaining = draft.remaining,
		lottery = Lottery.state,
		lotteryBalls = lotteryBalls,
		lotteryLast = lotteryLast,
		pickIn = draft.pending ~= nil, -- never who: clients could read it before the reveal
		cap = draft.cap,
		enforceCap = draft.enforceCap,
		lastPick = lastPick,
		league = { enabled = Backend.enabled(), online = Backend.online, message = Backend.message, waiting = Backend.waiting(), practice = Backend.enabled() and practice, season = season and season.name },
	}
end

local function rosterPayload(): any
	local out = {}
	for code, team in teams do
		local goalies = 0
		for _, p in draft.rosters[code] or {} do
			p.position = positions[p.id or ""]
			local s = Archive.summary(p.id, p.name)
			if p.position == "Goalkeeper" or (not p.position and (s.plays == "Goalkeeper" or s.plays == "Both")) then
				goalies += 1
			end
		end
		out[code] = { team = team, players = draft.rosters[code] or {}, used = draft:capUsed(code), goalies = goalies }
	end
	return out
end

local function prospectPayload(): any
	local out = {}
	for i, p in draft.prospects do
		local s = Archive.summary(p.id, p.name)
		s.id, s.name, s.stars, s.position = p.id, p.name, p.stars, positions[p.id]
		out[i] = s
	end
	return out
end

local function screenPayload(): any
	local out = table.clone(screen)
	out.spotlight = spotlight
	return out
end

local shownCalls: any = nil -- what the main room last said, in a server that only watches
local function callsPayload(): any
	return shownCalls or Calls.payload(draft.current)
end

local payloads: { [string]: () -> any } = {
	calls = callsPayload,
	draft = draftPayload,
	rosters = rosterPayload,
	prospects = prospectPayload,
	screen = screenPayload,
}

-- ---------------------------------------------------------------- who wants to play where
local choices: { [string]: { string } } = {} -- user ID -> up to three team codes, favorite first, from the league
local choicesSent: { [Player]: string } = {}

-- Only teams in this draft, each once, three at most. Whatever the league sends, this is what comes out.
local function cleanChoices(list: any): { string }
	local out = {}
	if type(list) == "table" then
		for _, code in list do
			if #out < 3 and type(code) == "string" and teams[code] and not table.find(out, code) and table.find(draft.order, code) then
				table.insert(out, code)
			end
		end
	end
	return out
end

local function choicesPayload(): any
	local out, real = {}, false
	for id, list in choices do
		local good = cleanChoices(list)
		if #good > 0 then
			out[id], real = good, true
		end
	end
	if real or not practice or not Config.Draft.SampleChoices or #draft.order < 3 then
		return { list = out, sample = false }
	end
	for _, p in draft.prospects do
		-- The same made-up answer every time for the same player. One in four hasn't answered.
		local roll = 7
		for i = 1, #p.id do
			roll = (roll * 31 + string.byte(p.id, i)) % 1000003
		end
		if roll % 4 > 0 then
			local left = table.clone(draft.order)
			table.sort(left)
			local picked = {}
			for _ = 1, 3 do
				roll = (roll * 7919 + 101) % 1000003
				table.insert(picked, table.remove(left, roll % #left + 1))
			end
			out[p.id] = cleanChoices(picked)
		end
	end
	return { list = out, sample = true }
end

-- Owners and coaches of the teams in the draft, and admins.
local function mayScoutChoices(player: Player): boolean
	for _, code in draft.order do
		if runsTeam(player, code) then
			return true
		end
	end
	return Access.role(player, Config) == "admin"
end

-- Sent one by one, so nobody else's game ever has it. Someone who stops being an owner or coach gets an empty list.
local function sendChoices(only: Player?)
	local payload = choicesPayload()
	local lines = {}
	for id, list in payload.list do
		table.insert(lines, `{id}:{table.concat(list, ",")}`)
	end
	table.sort(lines)
	local key = `{payload.sample}{table.concat(lines, "|")}`
	for _, player in if only then { only } else Players:GetPlayers() do
		local may = mayScoutChoices(player)
		local mine = if may then key else ""
		if player.Parent and (only or (choicesSent[player] or "") ~= mine) then
			choicesSent[player] = mine
			StateEvent:FireClient(player, "choices", if may then payload else { list = {}, sample = false })
		end
	end
end

-- Admins and hosts get their controls as soon as this server knows who they are, even if that's a while after they join.
local rolesSent: { [Player]: string } = {}
local doorsSent: { [Player]: string } = {}
local function sendControls(player: Player, again: boolean?)
	local role = Access.role(player, Config)
	if player.Parent and (again or (rolesSent[player] or "viewer") ~= role) then
		rolesSent[player] = role
		StateEvent:FireClient(player, "role", role)
	end
	if role == "admin" and player.Parent then
		local payload = Doors.payload()
		local key = `{payload.on}{payload.status}`
		for _, list in { payload.outside, payload.guests } do
			key ..= "|"
			for _, p in list do
				key ..= `{p.id},`
			end
		end
		if again or doorsSent[player] ~= key then
			doorsSent[player] = key
			StateEvent:FireClient(player, "doors", payload)
		end
	end
end

-- Puts everyone in this server on their team in the player list.
local function sortPlayers()
	local all = {}
	for code in teams do
		all[code] = entryOf(code)
	end
	Roles.update(all, function(id: string)
		return draft:findProspect(id) ~= nil
	end)
end

local function send(...: string)
	dirty = true
	Mirror.touch()
	if Sections.assign(draft.order) then
		task.spawn(Sections.dress)
	end
	for _, channel in { ... } do
		StateEvent:FireAllClients(channel, payloads[channel]())
	end
	if table.find({ ... }, "rosters") or table.find({ ... }, "prospects") then
		sortPlayers()
	end
	if Mirror.hosting() and (table.find({ ... }, "rosters") or table.find({ ... }, "prospects")) then
		task.spawn(sendChoices)
	end
end

local function moment(name: string, data: any?)
	if Mirror.hosting() then
		Mirror.moment(name, data)
	end
	StateEvent:FireAllClients("moment", { name = name, data = data })
end

-- A line of text for one player only.
local function tell(player: Player, text: string)
	StateEvent:FireClient(player, "moment", { name = "tell", data = { text = text } })
end

Backend.onChange = function()
	if not Mirror.hosting() then
		return
	end
	send("draft")
end

local function scene(name: string)
	if screen.autoScenes then
		screen.main = name
		send("screen")
	end
end

-- ---------------------------------------------------------------- picks
local revealToken = 0

local function markSync(overall: number, id: string, status: string, message: string?)
	local pick = draft.picks[overall]
	if pick and pick.id == id then
		pick.sync, pick.syncMessage = status, message
		send("draft")
	end
end

local function syncPick(pick: any, user: string, staff: boolean)
	if not Backend.writes() then
		return
	end
	pick.sync, pick.syncMessage = "waiting", nil
	pick.season = pick.season or (season and season.number)
	Backend.savePick(pick, user, staff, function(ok, message)
		markSync(pick.overall, pick.id, if ok then "saved" else "failed", message)
	end)
end

local function showOnStage(code: string, id: string)
	task.spawn(Stage.toScreen, "Pick", id, teams[code], Config.Reveal)
	if Config.Reveal.StageAvatar and screen.effects then
		local hall = workspace:FindFirstChild("DraftHall")
		local pad = hall and hall:FindFirstChild("AvatarPad", true)
		if pad and pad:IsA("BasePart") then
			task.spawn(Stage.show, pad, id, teams[code], Config.Reveal)
		end
	end
end

local function reveal()
	revealToken += 1
	local mine = revealToken
	local pending = draft.pending
	if not pending then
		return
	end
	local profile = profileOf(pending.id, pending.name) -- may wait on the league server
	if draft.pending ~= pending then -- taken back in the meantime
		return
	end
	local wasBest = pending.stars ~= nil -- nobody left had a higher rating
	for _, p in draft.prospects do
		if (p.stars or 0) > (pending.stars or 0) then
			wasBest = false
		end
	end
	local pick = draft:reveal(now()) :: any
	pick.stat = Util.headline(profile.career)
	pick.position = Util.position({ position = positions[pick.id], plays = profile.plays })
	syncPick(pick, pick.by, pick.staff == true)
	lastPick = { overall = pick.overall, round = pick.round, team = pick.team, id = pick.id, name = pick.name, stars = pick.stars, byName = pick.byName, auto = pick.auto, best = wasBest, position = pick.position, profile = profile }
	local callers, calledBy = Calls.settle(pick.overall, pick.id)
	if screen.autoScenes then
		screen.main = "pick"
	end
	-- The draft goes last: it's what lifts "the pick is in" off the screen, and everything under it is ready by then.
	send("screen", "rosters", "prospects", "draft")
	moment("reveal", { team = pick.team, id = pick.id })
	if #callers > 0 then
		task.delay(2, function()
			for _, c in callers do
				local player = Players:GetPlayerByUserId(tonumber(c.id) or 0)
				if player then
					tell(player, if calledBy > 1 then `You called it! {#callers} of {calledBy} did. You have {c.right} right.` else `You called it! You have {c.right} right.`)
				end
			end
		end)
	end
	showOnStage(pick.team, pick.id)
	if screen.ownerOnStage then
		task.spawn(Podium.celebrate, pick.team, Players:GetPlayerByUserId(tonumber(pick.id) or 0), Config.Reveal.PhotoSeconds, function(at: CFrame): (() -> ())?
			local hall = workspace:FindFirstChild("DraftHall")
			return if hall then Stage.standIn(hall, pick.id, teams[pick.team], at) else nil
		end)
	end
	Podium.downAfter(Config.Reveal.ShowPickSeconds)
	task.delay(Config.Reveal.ShowPickSeconds, function()
		-- Only if nobody has made another pick or changed the scene by hand.
		if revealToken == mine and screen.main == "pick" and not draft.pending then
			local nextSlot = draft:slot()
			if draft.phase == "done" then
				scene("recap")
			elseif nextSlot and nextSlot.round > pick.round and Config.Reveal.ShowRoundSeconds > 0 then
				scene("round")
				task.delay(Config.Reveal.ShowRoundSeconds, function()
					if revealToken == mine and screen.main == "round" and not draft.pending then
						scene("clock")
					end
				end)
			else
				scene("clock")
			end
		end
	end)
end

-- Takes whoever runs the team to the podium for their pick. With nobody from the team here, the podium stays empty.
local function callUp(code: string, by: string)
	local player = if screen.ownerOnStage
		then Podium.choose(Players:GetPlayerByUserId(tonumber(by) or 0), function(p: Player, coachesToo: boolean): boolean
			return Who.runs(entryOf(code), p.UserId, coachesToo)
		end)
		else nil
	if player and Podium.up(player) then
		tell(player, `You're going on stage for the {teams[code].Nick} pick.`)
	else
		Podium.down()
	end
end

local function pickIsIn()
	revealToken += 1
	local mine = revealToken
	send("draft")
	Stage.clear()
	moment("pickIn", { team = (draft.pending :: any).team })
	task.spawn(Stage.prepare, (draft.pending :: any).id, teams[(draft.pending :: any).team], Config.Reveal)
	task.spawn(callUp, (draft.pending :: any).team, (draft.pending :: any).by) -- on its own, so nothing on stage can hold up the draft
	if not screen.waitForHost then
		task.delay(Config.Reveal.SuspenseSeconds, function()
			if revealToken == mine then
				reveal()
			end
		end)
	end
end

local function submit(id: string, player: Player?, staff: boolean, override: boolean?): (boolean, string?)
	local by = if player then tostring(player.UserId) else tostring(game.CreatorId)
	local ok, message = draft:submit(id, by, now(), override)
	if ok then
		local pending = draft.pending :: any
		pending.staff = staff
		pending.auto = player == nil or nil
		-- Credit the owner or coach who made the pick. When an admin or the clock picks, credit the team's owner.
		local owner = Who.owner(entryOf(pending.team))
		pending.byName = if player and runsTeam(player, pending.team) then player.Name elseif owner then owner.name elseif player then player.Name else nil
		pickIsIn()
	end
	return ok, message
end

-- ---------------------------------------------------------------- actions from the panel
-- Text typed on the panel is shown to everyone, so Roblox requires it to go through the chat filter.
local function filter(text: any, player: Player, limit: number): string?
	local s = string.sub(tostring(text or ""), 1, limit)
	if string.match(s, "^%s*$") then
		return ""
	end
	local ok, result = pcall(function()
		return TextService:FilterStringAsync(s, player.UserId):GetNonChatStringForBroadcastAsync()
	end)
	return if ok then result else nil
end

local function whole(v: any): number?
	return if type(v) == "number" and v == v and math.abs(v) < 1e6 then math.floor(v) else nil
end

type Action = { role: string, run: (Player, any) -> (boolean, string?) }
local actions: { [string]: Action } = {}

local function admin(name: string, run: (Player, any) -> (boolean, string?))
	actions[name] = { role = "admin", run = run }
end
local function host(name: string, run: (Player, any) -> (boolean, string?))
	actions[name] = { role = "host", run = run }
end

local onLeagueData: (any) -> ()

admin("start", function()
	if Lottery.running() then
		return false, "Finish the lottery first, or put the bowl away."
	end
	local ok, message = draft:start(now())
	if ok then
		Lottery.stop()
		send("draft")
		moment("start")
		if not draft.pending then
			scene("clock")
		elseif not screen.waitForHost then
			pickIsIn() -- a restart caught this pick between "in" and the name
		end
	end
	return ok, message
end)
admin("pause", function()
	local ok, message = draft:pause(now())
	send("draft")
	return ok, message
end)
admin("setTime", function(_, seconds)
	local s = whole(seconds)
	if not s then
		return false, "Give a number of seconds."
	end
	local ok, message = draft:setTime(s, now())
	send("draft")
	return ok, message
end)
admin("addTime", function(_, seconds)
	local s = whole(seconds)
	if not s then
		return false, "Give a number of seconds."
	end
	local ok, message = draft:setTime(math.ceil(draft:timeLeft(now())) + s, now())
	send("draft")
	return ok, message
end)
admin("setSecondsPerPick", function(_, seconds)
	local s = whole(seconds)
	if not s then
		return false, "Give a number of seconds."
	end
	local ok, message = draft:setSecondsPerPick(s, now())
	send("draft")
	return ok, message
end)
admin("skip", function()
	local ok, message = draft:skip(now())
	send("draft")
	return ok, message
end)
admin("goTo", function(_, overall)
	local n = whole(overall)
	if not n then
		return false, "Give a pick number."
	end
	local ok, message = draft:goTo(n, now())
	send("draft")
	return ok, message
end)
admin("takeBack", function()
	local ok, message = draft:takeBackPending(now())
	if ok then
		revealToken += 1
		Podium.down()
		send("draft")
		moment("takeBack")
	end
	return ok, message
end)
admin("undo", function(player, overall)
	local ok, message, pick = draft:undo(whole(overall), now())
	if ok and pick then
		revealToken += 1
		Stage.clear()
		if not draft.pending then
			Podium.down()
		end
		Calls.undo(pick.overall)
		if lastPick and lastPick.overall == pick.overall then
			lastPick = nil
		end
		if screen.main == "pick" then
			screen.main = "clock"
		end
		if Backend.writes() then
			Backend.undoPick(pick.overall, tostring(player.UserId), function(saved, why)
				if not saved then
					warn(`[DraftHall] the league server kept pick {pick.overall}: {why}`)
				end
			end)
		end
		send("draft", "rosters", "prospects", "screen")
		return true, `{pick.name} is back on the board and {pick.team} is on the clock.`
	end
	return ok, message
end)
admin("retrySync", function(player)
	if Backend.enabled() and practice then
		return false, "This is a practice draft, so nothing is sent to the league."
	end
	local n = 0
	for _, pick in draft.picks do
		if pick.sync == "failed" or (pick.sync == nil and Backend.enabled()) then
			n += 1
			syncPick(pick, tostring(player.UserId), true)
		end
	end
	send("draft")
	return true, if Backend.enabled() then `Sending {n} picks to the league server.` else "The league server isn't turned on in Config."
end)
admin("reset", function(_, confirm)
	if confirm ~= "RESET" then
		return false, "Type RESET to confirm."
	end
	for _, pick in draft.picks do
		if pick.sync == "saved" or pick.sync == "waiting" then
			return false, "These picks are in the league database. Undo them one by one instead."
		end
	end
	revealToken += 1
	Stage.clear()
	Podium.down()
	local timeUp = draft.whenTimeRunsOut
	local rounds, snake, order, seconds = draft.rounds, draft.snake, draft.order, draft.secondsPerPick
	draft = Engine.new(Config.Draft)
	draft.rounds, draft.snake, draft.order, draft.secondsPerPick = rounds, snake, order, seconds
	draft.whenTimeRunsOut = timeUp
	draft.remaining = seconds
	draft:_buildSlots()
	fillFromLeagueData()
	if latest then
		onLeagueData(latest)
	end
	lastPick, spotlight = nil, nil
	Calls.reset()
	Lottery.stop()
	screen.main = Config.Screen.Main
	screen.player = nil
	send("draft", "rosters", "prospects", "screen")
	return true, "The draft is back to the start."
end)

admin("moveTeam", function(_, arg)
	if type(arg) ~= "table" or type(arg.team) ~= "string" then
		return false, "Pick a team."
	end
	local ok, message = draft:moveTeam(arg.team, if arg.by == -1 then -1 else 1, now())
	send("draft")
	return ok, message
end)
admin("toggleTeam", function(_, code)
	if type(code) ~= "string" or not teams[code] then
		return false, "Pick a team."
	end
	if #activeTeams > 0 and not table.find(activeTeams, code) and not table.find(draft.order, code) then
		return false, `{teams[code].Name} isn't an active team in the league.`
	end
	local ok, message = draft:toggleTeam(code, now())
	send("draft")
	return ok, message
end)
admin("shuffle", function()
	local random = Random.new()
	local ok, message = draft:shuffle(function(a, b)
		return random:NextInteger(a, b)
	end, now())
	send("draft")
	return ok, message
end)
admin("worstFirst", function()
	local best = latest and latest.standings or {}
	if #best == 0 then
		return false, "This needs the standings from the league server."
	end
	local order = {}
	for i = #best, 1, -1 do
		table.insert(order, best[i])
	end
	local ok, message = draft:setOrder(order, now())
	send("draft")
	return ok, message or "Last place picks first."
end)
admin("lotteryStart", function()
	if draft.phase ~= "setup" then
		return false, "The lottery is for before the draft starts."
	end
	if Lottery.running() then
		return false, "The lottery is already on."
	end
	if #draft.order < 2 then
		return false, "Add at least two teams to the order first."
	end
	local ok, message = Lottery.start(draft.order, lotteryBalls, lotteryLast)
	if ok then
		screen.main = "lottery"
		send("screen", "draft")
	end
	return ok, message or "The bowl is out. Choose who draws."
end)
admin("lotteryStop", function()
	if not Lottery.state then
		return false, "The lottery isn't on."
	end
	Lottery.stop()
	if screen.main == "lottery" then
		screen.main = if draft.phase == "setup" then "order" else "clock"
	end
	send("screen", "draft")
	return true, "The bowl is put away."
end)
admin("lotteryChoose", function(_, id)
	local player = if type(id) == "number" then Players:GetPlayerByUserId(id) else nil
	if not player then
		return false, "They aren't in this room."
	end
	Doors.guest(tostring(player.UserId), player.Name) -- whoever draws is let in
	dirty = true
	Mirror.touch()
	return Lottery.choose(player)
end)
admin("lotteryAuto", function()
	return Lottery.byItself()
end)
admin("lotteryBalls", function(_, arg)
	if Lottery.running() then
		return false, "The balls are already in the bowl. Put it away to change the odds."
	end
	local n = if type(arg) == "table" then whole(arg.balls) else nil
	if not n or type(arg.team) ~= "string" or not teams[arg.team] then
		return false, "Pick a team."
	end
	lotteryBalls[arg.team] = math.clamp(n, 1, 10)
	send("draft")
	return true
end)
admin("lotteryEven", function()
	if Lottery.running() then
		return false, "The balls are already in the bowl. Put it away to change the odds."
	end
	lotteryBalls = {}
	send("draft")
	return true, "One ball each."
end)
admin("lotteryFirst", function(_, last)
	if Lottery.running() then
		return false, "Put the bowl away to change that."
	end
	lotteryLast = last == true
	send("draft")
	return true
end)
admin("setRounds", function(_, n)
	local ok, message = draft:setRounds(whole(n) or draft.rounds, now())
	send("draft")
	return ok, message
end)
admin("setSnake", function(_, on)
	local ok, message = draft:setSnake(on == true, now())
	send("draft")
	return ok, message
end)
admin("tradeSlot", function(_, arg)
	if type(arg) ~= "table" or type(arg.team) ~= "string" or not teams[arg.team] then
		return false, "Pick a team."
	end
	local overall = whole(arg.overall) or draft.current
	local slot = draft.slots[overall]
	local from = slot and slot.team
	local ok, message = draft:tradeSlot(overall, arg.team)
	send("draft")
	if not ok then
		return false, message
	end
	moment("trade", { from = from, to = arg.team, overall = overall })
	return true, `Pick {overall} now belongs to the {teams[arg.team].Nick}.`
end)
admin("setTimeUp", function(_, what)
	if what ~= "wait" and what ~= "skip" and what ~= "auto" then
		return false, "That isn't a choice."
	end
	draft.whenTimeRunsOut = what
	if what ~= "wait" then
		draft.expired = false -- a clock already sitting at 0:00 does it now
	end
	send("draft")
	return true
end)

admin("addProspect", function(_, name)
	if type(name) ~= "string" or not string.match(name, "^[%w_]+$") or #name < 3 or #name > 20 then
		return false, "Type a Roblox username."
	end
	local ok, id = Util.load(Players, "GetUserIdFromName", name)
	if not ok or not id then
		return false, `Roblox doesn't know anyone called {name}.`
	end
	local okName, current = Util.load(Players, "GetNameFromUserId", id)
	local real = if okName and current then current else name
	local added, message = draft:addProspect({ id = tostring(id), name = real, added = true } :: any)
	send("prospects")
	return added, message or `{real} is on the board.`
end)
-- ---------------------------------------------------------------- the door
local function doorChanged(ok: boolean, message: string?): (boolean, string?)
	dirty = true
	Mirror.touch()
	for _, player in Players:GetPlayers() do
		task.spawn(sendControls, player)
	end
	return ok, message
end
admin("doors", function(_, on)
	return doorChanged(Doors.set(on == true))
end)
admin("letIn", function(_, who)
	if type(who) ~= "string" then
		return false, "Type a Roblox username."
	end
	-- Someone in this server, by user ID, or anyone by name.
	for _, player in Players:GetPlayers() do
		if tostring(player.UserId) == who or string.lower(player.Name) == string.lower(who) then
			return doorChanged(Doors.guest(tostring(player.UserId), player.Name))
		end
	end
	if not string.match(who, "^[%w_]+$") or #who < 3 or #who > 20 then
		return false, "Type a Roblox username."
	end
	local ok, id = Util.load(Players, "GetUserIdFromName", who)
	if not ok or not id then
		return false, `Roblox doesn't know anyone called {who}.`
	end
	local okName, current = Util.load(Players, "GetNameFromUserId", id)
	return doorChanged(Doors.guest(tostring(id), if okName and current then current else who))
end)
admin("removeGuest", function(_, id)
	local drawing = Lottery.state and Lottery.running() and Lottery.state.picker
	if drawing and drawing.id == id then
		return false, "They're drawing in the lottery right now."
	end
	return doorChanged(Doors.removeGuest(tostring(id)))
end)

admin("addServer", function()
	local n = 0
	for _, p in Players:GetPlayers() do
		if draft:addProspect({ id = tostring(p.UserId), name = p.Name, added = true } :: any) then
			n += 1
		end
	end
	send("prospects")
	return true, `Added {n} from this server.`
end)
admin("removeProspect", function(_, id)
	local ok, message = draft:removeProspect(tostring(id))
	send("prospects")
	return ok, message
end)
admin("setStars", function(_, arg)
	if type(arg) ~= "table" then
		return false, "Pick a player."
	end
	local stars = if type(arg.stars) == "number" and arg.stars == arg.stars then arg.stars else nil
	local ok, message = draft:setStars(tostring(arg.id), stars)
	send("prospects")
	return ok, message
end)

host("reveal", function()
	if not draft.pending then
		return false, "There's no pick to reveal."
	end
	reveal()
	return true
end)
host("spotlight", function(_, id)
	local wanted = tostring(id)
	local found: any = draft:findProspect(wanted)
	if not found then
		for _, list in draft.rosters do
			for _, p in list do
				if p.id == wanted then
					found = p
				end
			end
		end
	end
	if not found then
		return false, "Pick a player."
	end
	spotlight = { id = found.id, name = found.name, position = positions[found.id], stars = found.stars, team = draft:onTeam(found.id), profile = profileOf(found.id, found.name) }
	task.spawn(Stage.toScreen, "Player", found.id, if spotlight.team then teams[spotlight.team] else nil, Config.Reveal)
	screen.player = found.id
	screen.main = "player"
	send("screen")
	return true
end)

-- Everything about the screen that can be changed live: what kind of value each setting takes.
local settings: { [string]: any } = {
	main = "scene", left = "scene", right = "scene", farleft = "scene", farright = "scene",
	showTopBar = "boolean", showTicker = "boolean", autoScenes = "boolean",
	effects = "boolean", sounds = "boolean", waitForHost = "boolean", ownerOnStage = "boolean",
	title = 40, subtitle = 60, ticker = 160, headline = 60, body = 240,
	image = "image", accent = "color", team = "team", brightness = "brightness",
}
host("set", function(player, arg)
	if type(arg) ~= "table" or type(arg.key) ~= "string" then
		return false, "Nothing to change."
	end
	local kind, value = settings[arg.key], arg.value
	if type(kind) == "number" then
		local clean = filter(value, player, kind)
		if not clean then
			return false, "Roblox's text filter didn't answer. Try again."
		end
		value = clean
	elseif kind == "boolean" then
		value = value == true
	elseif kind == "scene" then
		if type(value) ~= "string" or not Shared.Scenes:FindFirstChild(value) then
			return false, "There's no scene with that name."
		end
		if value == "pick" and not lastPick then
			return false, "No picks have been revealed yet."
		end
		if value == "player" and not spotlight then
			return false, "Choose a player to spotlight first."
		end
		if arg.key == "main" then
			revealToken += if draft.pending then 0 else 1 -- a choice by hand cancels the automatic scene change
		end
	elseif kind == "color" then
		if type(value) ~= "string" or not string.match(value, "^#%x%x%x%x%x%x$") then
			return false, "Colors look like #FBE30C."
		end
	elseif kind == "team" then
		if not teams[value] then
			return false, "Pick a team."
		end
	elseif kind == "image" then
		value = string.match(tostring(value), "%d+") or ""
	elseif kind == "brightness" then
		value = math.clamp(if type(value) == "number" and value == value then value else 1, 0.2, 5)
	else
		return false, "That can't be changed here."
	end
	screen[arg.key] = value
	send("screen")
	return true
end)
host("resetScreen", function()
	local main = screen.main
	screen = defaultScreen()
	screen.main = main
	send("screen")
	return true, "The screen is back to what's in Config."
end)

-- Picking is the one action owners share with admins.
local function ownsTeamOnClock(player: Player): boolean
	local slot = draft:slot()
	return slot ~= nil and Config.Access.OwnersCanPick and runsTeam(player, slot.team)
end

-- Everyone's scouting list. Private: it's only ever sent back to the person who made it.
local lists: { [Player]: any } = {}
local unsaved: { [Player]: boolean } = {}
local function listKey(player: Player): string
	return `{Config.SaveName}/list/{player.UserId}`
end
local function storeList(player: Player)
	if store and unsaved[player] then
		unsaved[player] = nil
		local ok = pcall(function()
			(store :: DataStore):SetAsync(listKey(player), lists[player])
		end)
		if not ok and player.Parent then
			unsaved[player] = true
		end
	end
end

-- When the clock picks: the highest player still there on the owner's own list (or a coach's), then the best rating.
local function fromTheirList(code: string): any?
	local entry = entryOf(code)
	local ids: { number } = {}
	local function add(id: any)
		local n = tonumber(id)
		if n and not table.find(ids, n) then
			table.insert(ids, n)
		end
	end
	local owner = Who.owner(entry)
	add(owner and owner.id)
	for _, id in entry.team.Owners or {} do
		add(id)
	end
	if Config.Access.CoachesCanPick then
		for _, role in { "HC", "AHC" } do
			for _, p in entry.players do
				if p.role == role then
					add(p.id)
				end
			end
		end
	end
	local room = draft.cap - draft:capUsed(code)
	for _, id in ids do
		local player = Players:GetPlayerByUserId(id)
		local list = player and lists[player]
		if not list and store then
			local ok, kept = pcall(function()
				return (store :: DataStore):GetAsync(`{Config.SaveName}/list/{id}`)
			end)
			list = ok and kept or nil
		end
		for _, s in list or {} do
			local p = draft:findProspect(s.id)
			if p and (not draft.enforceCap or (p.stars or 0) <= room) then
				return p
			end
		end
	end
	return nil
end

-- What anyone in the hall may do for themselves.
local personal: { [string]: (Player, any) -> (boolean, any) } = {
	door = function(player)
		return Doors.again(player)
	end,
	crowd = function(player)
		if not Doors.allows(player) then
			Doors.explain(player)
			return false, nil
		end
		Podium.free(player)
		return Sections.crowd(player)
	end,
	section = function(player)
		Podium.free(player)
		return Sections.seat(player)
	end,
	stage = function(player)
		if not lastPick or lastPick.id ~= tostring(player.UserId) then
			return false, "The stage is for the player who was just picked."
		end
		if Podium.onStage(player) then
			return true, "You're on stage already."
		end
		return Sections.stage(player)
	end,
	list = function(player)
		if not lists[player] and store then
			local ok, kept = pcall(function()
				return (store :: DataStore):GetAsync(listKey(player))
			end)
			lists[player] = lists[player] or (ok and kept) or {}
		end
		return true, lists[player] or {}
	end,
	saveList = function(player, wanted)
		if type(wanted) ~= "table" then
			return false, "That isn't a list."
		end
		local clean = {}
		for i = 1, math.min(#wanted, 60) do
			local id = type(wanted[i]) == "table" and wanted[i].id
			-- Only real players, with the name from the board or the draft, never text the client made up.
			local p: any = if type(id) == "string" then draft:findProspect(id) else nil
			if not p then
				for _, pick in draft.picks do
					if pick.id == id then
						p = pick
					end
				end
			end
			if p then
				table.insert(clean, { id = p.id, name = p.name })
			end
		end
		lists[player] = clean
		unsaved[player] = true
		return true
	end,
	lotteryEyes = function(player)
		return Lottery.closeEyes(player)
	end,
	lotteryGrab = function(player, ball)
		return Lottery.grab(player, ball)
	end,
	lotteryPass = function(player)
		return Lottery.pass(player)
	end,
	call = function(player, id)
		local slot = draft:slot()
		if not slot or draft.phase ~= "live" or draft.pending then
			return false, "Calls open when the next team is on the clock."
		elseif runsTeam(player, slot.team) then
			return false, "This one is your pick to make."
		end
		local p = if type(id) == "string" then draft:findProspect(id) else nil
		if not p then
			return false, "That player isn't on the board."
		end
		Calls.make(tostring(player.UserId), player.Name, slot.overall, p.id, p.name)
		return true, `You called {p.name} for pick {slot.overall}.`
	end,
	position = function(player, position)
		if not table.find(Config.Draft.Positions, position) then
			return false, "Choose one of the positions."
		end
		local id = tostring(player.UserId)
		positions[id] = position
		Backend.savePosition(id, position)
		send("prospects", "rosters")
		return true, `Teams will see that you prefer {position}.`
	end,
}

-- A few quick clicks are fine; a flood is not. Everyone has up to 8 actions saved up, and gets 8 more each second.
local allowance: { [Player]: { left: number, at: number } } = {}

ActionFunction.OnServerInvoke = function(player: Player, name: any, arg: any): (boolean, string?)
	if name == "profile" then
		-- All-time stats and awards, the same public history the website shows. From the league database when connected.
		local p: any = if type(arg) == "string" then draft:findProspect(arg) else nil
		if not p then
			return false, "That player isn't on the board."
		end
		return true, profileOf(p.id, p.name)
	end
	local t = os.clock()
	if name ~= "list" then
		local a = allowance[player] or { left = 8, at = t }
		a.left = math.min(8, a.left + (t - a.at) * 8)
		a.at = t
		allowance[player] = a
		if a.left < 1 then
			return false, "Too fast. Try again."
		end
		a.left -= 1
	end
	if type(name) ~= "string" then
		return false, "Unknown action."
	end
	local role = Access.role(player, Config)

	-- Another server is running the draft: this one only shows it.
	if not Mirror.hosting() and name ~= "hello" and name ~= "list" and name ~= "saveList" and name ~= "section" and name ~= "crowd" and name ~= "door" then
		if name == "call" then
			return false, "Calls are only open in the main room."
		end
		if (role == "viewer" and name ~= "pick" and not personal[name]) then
			return false, "You don't have access to that."
		end
		return false, if Mirror.bring(player) then "Taking you to the main room." else "The draft is running in the main room. It may be full, so try again in a moment."
	end

	if name == "hello" then
		for channel, payload in payloads do
			StateEvent:FireClient(player, channel, payload())
		end
		if Mirror.hosting() then
			task.spawn(sendChoices, player)
		end
		task.spawn(sendControls, player, true)
		return true, role
	end
	if personal[name] then
		return personal[name](player, arg)
	end
	if name == "pick" then
		if type(arg) ~= "table" then
			return false, "Pick a player."
		end
		if role == "admin" then
			return submit(tostring(arg.id), player, true, arg.override == true)
		elseif ownsTeamOnClock(player) then
			return submit(tostring(arg.id), player, false, false)
		end
		return false, "Your team isn't on the clock."
	end

	local action = actions[name]
	if not action then
		return false, "Unknown action."
	end
	if Lottery.running() and (name == "moveTeam" or name == "toggleTeam" or name == "shuffle" or name == "worstFirst") then
		return false, "Wait for the lottery to finish."
	end
	if role ~= "admin" and not (role == "host" and action.role == "host") then
		return false, "You don't have access to that."
	end
	return action.run(player, arg)
end

-- Anyone with a part in the draft belongs in the server that runs it. Everyone else can watch from any of them.
local function bringIfNeeded(player: Player)
	if Mirror.hosting() then
		return
	end
	local id = tostring(player.UserId)
	if Access.role(player, Config) ~= "viewer" or teamOf(player) or draft:findProspect(id) then
		Mirror.bring(player)
	end
end

local function joined(player: Player)
	Sections.watch(player)
	sortPlayers()
	task.spawn(bringIfNeeded, player)
	Backend.refresh() -- so someone made an owner minutes ago is known as soon as they walk in
end
Players.PlayerAdded:Connect(joined)
for _, player in Players:GetPlayers() do
	joined(player)
end
Players.PlayerRemoving:Connect(function(player)
	Sections.forget(player)
	Lottery.forget(player)
	Podium.forget(player)
	storeList(player)
	lists[player], unsaved[player] = nil, nil
	Access.forget(player)
	Doors.forget(player)
	choicesSent[player], rolesSent[player], doorsSent[player] = nil, nil, nil
	allowance[player] = nil
end)

-- ---------------------------------------------------------------- live league data
function onLeagueData(data: any)
	Doors.league(data) -- in every server, whatever the draft is doing
	if not Mirror.hosting() then
		return -- the main room passes it on
	end
	latest = data
	if draft.pending or Lottery.running() then
		return -- don't move rosters under a pick that's about to be revealed
	end
	local drafted = {} -- user ID -> pick number
	local mine = {} -- picks this game knows about; the server may not have them yet
	for _, p in draft.picks do
		mine[p.id] = true
		drafted[p.id] = p.overall
	end
	season = data.season or season
	activeTeams = {}
	for _, t in data.teams or {} do
		table.insert(activeTeams, t.id)
		local known = teams[t.id]
		if not known then
			known = { Code = t.id, Name = t.name, City = t.city or "", Nick = t.nick or t.name, Primary = t.color or "#3A4256", Secondary = t.color2 or "#FFFFFF", Logo = "", Owners = {} }
			teams[t.id] = known
		else
			known.Name = t.name or known.Name
			known.Primary = t.color or known.Primary
			known.Secondary = t.color2 or known.Secondary
		end
		local owner = tonumber(t.ownerId)
		if owner ~= known.LeagueOwner then
			-- The league changed the owner: the old one can't pick any more. Anyone listed in Teams still can.
			local old = if known.LeagueOwner then table.find(known.Owners, known.LeagueOwner) else nil
			if old then
				table.remove(known.Owners, old)
			end
			known.LeagueOwner = nil
			if owner and not table.find(known.Owners, owner) then
				table.insert(known.Owners, owner)
				known.LeagueOwner = owner
			end
		end
		known.Logo = if t.logo then tostring(t.logo) else known.Logo -- one an owner set in the league wins over Teams
		known.OwnerName = t.ownerName
		local list = {}
		local seen = {}
		for _, p in t.players or {} do
			-- Players who never linked have no ID; their name keeps them apart.
			local id = p.id or ("name:" .. p.name)
			seen[id] = true
			positions[id] = p.position or positions[id]
			table.insert(list, { id = id, name = p.name, role = p.role, stars = p.stars, drafted = drafted[id] })
		end
		for _, p in draft.picks do
			if p.team == t.id and not seen[p.id] then
				table.insert(list, { id = p.id, name = p.name, role = "P", stars = p.stars, drafted = p.overall })
			end
		end
		draft.rosters[t.id] = list
	end
	if #activeTeams > 0 then
		-- Teams that folded have no roster any more, so their players can be drafted.
		for code in draft.rosters do
			if not table.find(activeTeams, code) then
				draft.rosters[code] = nil
			end
		end
		draft:setTeams(activeTeams, now())
		if not table.find(draft.order, screen.team) then
			screen.team = draft.order[1]
		end
	end
	if Backend.writes() then
		for _, p in data.picks or {} do
			local found = teams[p.teamId]
			if found and p.playerId and not mine[p.playerId] then
				local owner = Who.owner(entryOf(p.teamId))
				local profile = profileOf(p.playerId, p.name)
				draft:adopt({ overall = p.overall, round = p.round, team = p.teamId, id = p.playerId, name = p.name, stars = p.stars, by = "0",
					byName = owner and owner.name, stat = Util.headline(profile.career), sync = "saved" }, now())
			end
		end
	end
	if data.season and data.season.cap then
		draft.cap = data.season.cap
	end
	-- Anyone who signed elsewhere leaves the board; new free agents join it. When the server sends the whole pool, it
	-- decides who is on the board, apart from players an admin added here.
	local registeredOnly = Config.Draft.Eligible == "registered"
	local pool = {}
	for _, p in data.prospects or {} do
		if not registeredOnly or p.registered then
			pool[p.id] = true
		end
	end
	for i = #draft.prospects, 1, -1 do
		local p = draft.prospects[i] :: any
		if draft:onTeam(p.id) or (data.fullPool and not pool[p.id] and not p.added) then
			table.remove(draft.prospects, i)
		end
	end
	choices = {}
	for _, p in data.prospects or {} do
		positions[p.id] = p.position or positions[p.id]
		if type(p.wants) == "table" then
			choices[p.id] = p.wants
		end
		local known = draft:findProspect(p.id)
		if known then
			if not (known :: any).rated then
				known.stars = p.stars or known.stars
			end
			known.name = p.name
		elseif not mine[p.id] and pool[p.id] and not draft.removed[p.id] then
			draft:addProspect({ id = p.id, name = p.name, stars = p.stars })
		end
	end
	draft:sortProspects()
	send("draft", "rosters", "prospects")
	task.spawn(Sections.dress) -- colors or names may have changed
end

-- ---------------------------------------------------------------- team sections
local function dressHall()
	local hall = workspace:WaitForChild("DraftHall", 30)
	if not hall then
		warn("[DraftHall] there's no DraftHall model in Workspace, so only the panels will work.")
		return
	end
	Sections.start(hall, {
		team = function(code: string)
			return teams[code]
		end,
		teamOf = teamOf,
		runs = runsTeam,
		isAdmin = function(player: Player)
			return Access.role(player, Config) == "admin"
		end,
		announce = moment,
		tell = tell,
	})
	Sections.assign(draft.order)
	send("draft")
	task.spawn(Sections.dress)
	Doors.start(Config.Doors, hall:FindFirstChild("HallDoor", true), {
		connected = Backend.enabled,
		refresh = Backend.refresh,
		letGo = Sections.letGo,
		show = function(player: Player, data: any)
			StateEvent:FireClient(player, "moment", { name = "door", data = data })
		end,
		-- Anyone with a part in this draft, besides the league's own list.
		hasPart = function(player: Player): boolean
			local id = tostring(player.UserId)
			if Access.role(player, Config) ~= "viewer" or teamOf(player) or draft:findProspect(id) then
				return true
			elseif draft.pending and draft.pending.id == id then
				return true
			end
			for _, pick in draft.picks do
				if pick.id == id then
					return true
				end
			end
			return Access.staff(player, Config)
		end,
	})
end

-- ---------------------------------------------------------------- more than one server
local function snapshot(): any
	local shown = {}
	for code, team in teams do
		if draft.rosters[code] or table.find(draft.order, code) then
			shown[code] = team
		end
	end
	return {
		draft = draft:save(now()), phase = draft.phase, deadline = draft.deadline, cap = draft.cap,
		teams = shown, active = activeTeams, season = season, positions = positions,
		lottery = Lottery.state, lotteryBalls = lotteryBalls, lotteryLast = lotteryLast, screen = screen, lastPick = lastPick, spotlight = spotlight,
		calls = Calls.payload(draft.current), callBook = Calls.save(), doors = Doors.save(),
	}
end

local function showSnapshot(data: any)
	draft:load(data.draft)
	draft.phase, draft.deadline, draft.cap = data.phase, data.deadline, data.cap
	for code, team in data.teams do
		teams[code] = team
	end
	activeTeams, season, positions = data.active, data.season, data.positions
	Lottery.mirror(data.lottery)
	lotteryBalls, lotteryLast = data.lotteryBalls or {}, data.lotteryLast == true
	screen, lastPick, spotlight = data.screen, data.lastPick, data.spotlight
	shownCalls = data.calls
	Calls.load(data.callBook)
	Doors.load(data.doors)
	send("screen", "rosters", "prospects", "draft", "calls")
end

local function resendWaiting()
	for _, pick in draft.picks do
		if pick.sync == "waiting" then
			syncPick(pick, pick.by, (pick :: any).staff == true)
		end
	end
end

-- ---------------------------------------------------------------- go
Lottery.setup({
	changed = function()
		send("draft")
	end,
	finished = function(order: { string })
		draft:setOrder(order, now())
	end,
	moment = function(data: any)
		moment("lottery", data)
	end,
})
Mirror.start(saveName, {
	snapshot = snapshot,
	apply = showSnapshot,
	moment = function(name: string, data: any)
		if name == "pickIn" then
			Stage.clear()
		elseif name == "reveal" and data then
			showOnStage(data.team, data.id)
		end
		StateEvent:FireAllClients("moment", { name = name, data = data })
	end,
	lead = function()
		-- The main room closed. Carry on from what it last showed.
		canSave = store ~= nil
		shownCalls = nil
		if Lottery.running() then
			Lottery.stop() -- what was in the balls went with the main room, so it starts over
		end
		resendWaiting()
		if draft.pending and draft.phase == "live" then
			pickIsIn()
		end
		send("draft", "rosters", "prospects", "screen")
		Backend.refresh()
	end,
	follow = function()
		revealToken += 1 -- drop any reveal this server still had planned
	end,
})
if Mirror.hosting() then
	loadSaved()
end
if lastPick and draft.phase == "setup" then
	lastPick = nil
end
if Mirror.hosting() and ((screen.main == "pick" and not lastPick) or screen.main == "player") then
	screen.main = if draft.phase == "setup" then "title" else "clock"
end
-- Picks that were still on their way when the last server closed.
Backend.start(Config.Backend, onLeagueData)
if Mirror.hosting() then
	resendWaiting()
end
send("draft", "rosters", "prospects", "screen")
task.spawn(Stage.shareFigure :: any)
task.spawn(dressHall)
task.spawn(function()
	task.wait(3) -- the stage and the sections come first
	Fame.start(workspace:WaitForChild("DraftHall"), teams, Config.Reveal.AvatarBody)
end)

local callsSent = 0
task.spawn(function()
	while true do
		task.wait(0.25)
		if Calls.changed and Mirror.hosting() and os.clock() - callsSent > 1 then
			Calls.changed, callsSent = false, os.clock()
			Mirror.touch()
			StateEvent:FireAllClients("calls", callsPayload())
		end
		if Mirror.hosting() and draft:tick(now()) == "expired" then
			moment("timeUp")
			if draft.whenTimeRunsOut == "skip" then
				draft:skip(now())
			elseif draft.whenTimeRunsOut == "auto" then
				local slot = draft:slot() :: any
				task.spawn(function()
					local best = fromTheirList(slot.team) or draft:bestFor(slot.team) -- may wait on the saved lists
					if best and draft:slot() == slot and draft.phase == "live" and not draft.pending and draft.expired then
						submit(best.id, nil, true, false)
					elseif not best then
						for _, player in Players:GetPlayers() do
							if Access.role(player, Config) == "admin" then
								tell(player, `Nobody left fits the {teams[slot.team].Nick}' star cap. Pick for them or skip them.`)
							end
						end
					end
				end)
			end
			send("draft")
		end
	end
end)
task.spawn(function()
	while true do
		task.wait(2)
		for _, player in Players:GetPlayers() do
			task.spawn(sendControls, player)
		end
	end
end)
task.spawn(function()
	while true do
		task.wait(8)
		saveNow()
		for player in table.clone(unsaved) do
			storeList(player)
		end
	end
end)
game:BindToClose(function()
	dirty = true
	if not RunService:IsStudio() then
		for player in table.clone(unsaved) do
			task.spawn(storeList, player)
		end
		saveNow()
		Mirror.release()
	end
end)
