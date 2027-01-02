-- ScheduledGames (league server): loads a game from the league's schedule into League Game Setup, and everything around it.
--   * SCHEDULE tab: LOAD sets the teams, uniforms and season. The owner becomes Team Manager and rostered players go to
--     their own team, now and whenever they join. Everything can still be changed by hand, and a change by hand sticks.
--   * Every scheduled game has its own server. This place sends people to it (TeleportData.fblGame, or GO on the tab), and
--     a server that was made for a game loads that game by itself.
--   * The headline at the top of the screen (StarterGui.ScheduleBannerUI) reads the Schedule... attributes set here.
--   * At game time, with both lineups in, the game starts by itself. Owners and coaches can ask for a delay.
-- The league server (docs/ARENA-API.md) knows who owns what and decides about every request. If it can't be reached, the
-- other tabs work as they always have.
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local HttpService = game:GetService("HttpService")
local TeleportService = game:GetService("TeleportService")
local RunService = game:GetService("RunService")

local SIDES = {"Home", "Away"}
local REFRESH = 20 -- seconds between looks at the league server while a game is loaded and hasn't started
local STAND_IN = 5 * 60 -- this long before game time, a team without an owner or coach here gets a player as Team Manager
local GRACE = 15 -- seconds both lineups have to stand before the game starts by itself
local RETRY = {5, 10, 20, 30, 60}

local S = {}
-- a server Roblox made for us (not somebody's private server): it belongs to one scheduled game
local OWN_SERVER = game.PrivateServerId ~= "" and game.PrivateServerOwnerId == 0 and not workspace:GetAttribute("TeamFacility")

function S.start(ctx)
	local folder, Link = ctx.folder, ctx.Link
	local function now() return workspace:GetServerTimeNow() end
	local cur -- {id, at, home, away, move, status, ...}: the game that is loaded here
	local manual, placed, managerPicked = {}, {}, {} -- [userId] = team picked by hand | side we put them on | [side] = true
	local settled = {} -- [player] = true once they were looked at after joining
	local joinedAt, autoStart, played, fullSince, lastLook = {}, true, false, nil, 0
	local busy = {}

	-- The answer, or nil with a sentence and the status code. offline = the league server itself is the problem, so nothing
	-- about this game: the panel then says what's wrong, for whoever can fix it, and players get the short version.
	local OFFLINE = "The league server can't be reached right now."
	local function post(path, body)
		local has = {games = "games", game = "game", claim = "game", enter = "serverId", time = "game"}
		local data, code, why = Link.post("/v1/arena/" .. path, body)
		if data and data[has[path]] then return data end
		local problem
		if data then problem = "The league server sent an answer this game can't read."
		elseif code == 0 and not Link.ready() then
			problem = RunService:IsStudio() and "Studio isn't connected to the league server, so the schedule only works in the published game."
				or "This game has no key for the league server. The game's owner adds the secret \"fbl_game_key\" on Roblox."
		elseif code == 0 then problem = "The league server didn't answer. Try again in a minute."
		elseif code == 401 then problem = "The league server didn't accept this game's key. The game's owner checks the secret \"fbl_game_key\"."
		elseif code == 429 or code >= 500 then problem = "The league server has a problem right now (" .. code .. "). Try again in a minute." end
		if problem then return nil, problem .. " You can set games up on the other tabs.", code, true end
		return nil, why or ("The league server said no (" .. code .. ")."), code
	end

	-- ===== what the screens show =====
	local EMPTY = {ScheduleGameId = "", ScheduleAt = 0, ScheduleHome = "", ScheduleAway = "", ScheduleWeek = 0, ScheduleStatus = "", ScheduleMove = "",
		ScheduleAuto = true, ScheduleHomeHere = "", ScheduleAwayHere = ""}
	local function bossOf(p) -- an owner or coach of one of the two teams: side, and their main account's ID
		if not cur then return nil end
		for _, side in SIDES do
			local person = cur.who[side][tostring(p.UserId)] or cur.named[side][string.lower(p.Name)]
			if person and person.rank <= 3 then return side, person.id or tostring(p.UserId) end
		end
		return nil
	end
	local function personOn(p, side) return cur.who[side][tostring(p.UserId)] or cur.named[side][string.lower(p.Name)] end
	local function sideFor(p)
		if not cur then return nil end
		local best, rank
		for _, side in SIDES do
			local person = personOn(p, side)
			if person and (not rank or person.rank < rank) then best, rank = side, person.rank end
		end
		return best, rank
	end
	local function publish()
		if not cur then
			for k, v in EMPTY do folder:SetAttribute(k, v) end
		else
			local m = cur.move
			folder:SetAttribute("ScheduleHome", cur.home.name)
			folder:SetAttribute("ScheduleAway", cur.away.name)
			folder:SetAttribute("ScheduleWeek", cur.week or 0)
			folder:SetAttribute("ScheduleAt", cur.at / 1000)
			folder:SetAttribute("ScheduleStatus", cur.status)
			folder:SetAttribute("ScheduleAuto", autoStart)
			folder:SetAttribute("ScheduleMove", m and HttpService:JSONEncode({id = m.id, by = m.by == cur.home.code and "Home" or "Away", at = m.at and m.at / 1000 or nil, postpone = m.postpone}) or "")
			for _, side in SIDES do
				local here, all = 0, 0
				for _, person in cur[string.lower(side)].people do
					all += 1
					for _, p in Players:GetPlayers() do if personOn(p, side) == person then here += 1 break end end
				end
				folder:SetAttribute("Schedule" .. side .. "Here", here .. "/" .. all)
			end
			folder:SetAttribute("ScheduleGameId", cur.id) -- (last: the screens wait for it)
		end
		for _, p in Players:GetPlayers() do
			p:SetAttribute("ScheduleSide", (bossOf(p)))
			p:SetAttribute("ScheduleStaff", Link.isStaff(p) or nil)
		end
	end
	local function notice(p, text) -- one sentence on that player's screen
		p:SetAttribute("ScheduleNotice", HttpService:JSONEncode({text = text, n = os.clock()}))
	end
	S.notice = notice

	-- ===== teams =====
	local function plain(s) return (string.gsub(string.lower(s), "[^%w]", "")) end
	-- The arena and the league can spell a team differently, so after the name its key counts: "Edmonton" is the Edmonton team.
	local function franchise(team)
		local list = ctx.teamList()
		for _, t in list do if plain(t.name) == plain(team.name) then return t end end
		local best
		for _, t in list do
			local key = plain(t.key)
			if string.sub(plain(team.name), 1, #key) == key and (not best or #key > #plain(best.key)) then best = t end
		end
		if best then return best end
		for _, n in team.names do for _, t in list do if plain(t.name) == plain(n) then return t end end end
		return nil
	end

	local function read(data) -- an answer of the league server, ready to use
		local g = data.game
		g.season = data.season
		g.who, g.named = {Home = {}, Away = {}}, {Home = {}, Away = {}}
		for _, side in SIDES do
			for _, person in g[string.lower(side)].people do
				if person.id then
					g.who[side][person.id] = person
					for _, alt in person.alts do g.who[side][alt] = person end
				else
					g.named[side][string.lower(person.name)] = person
				end
			end
		end
		return g
	end

	-- ===== players and Team Managers =====
	local function place(p, side, why)
		placed[p.UserId] = side
		ctx.move(p, side)
		ctx.addLog(p.Name .. ": " .. why)
	end
	local function sortPlayers()
		local live = folder:GetAttribute("LeagueState") == "live"
		for _, p in Players:GetPlayers() do
			local team, side = ctx.teamOf(p), sideFor(p)
			-- (4 s in a running game: GameDirector first puts somebody who dropped out back on their team)
			local ready = os.clock() - (joinedAt[p] or 0) >= (live and 4 or 2)
			if not ready or team == "Refs" or team == "Media" then continue end
			local hand = manual[p.UserId]
			if hand then
				if not settled[p] and team ~= hand and (hand == "Home" or hand == "Away") then place(p, hand, "came back -> " .. hand) end -- somebody put them there before they dropped out
				settled[p] = true
				continue
			end
			settled[p] = true
			if side and team ~= side and not (live and team ~= "Fans" and team ~= "") then
				place(p, side, "on the roster of " .. cur[string.lower(side)].name .. " -> " .. side)
			elseif not side and placed[p.UserId] and team == placed[p.UserId] and not live then
				placed[p.UserId] = nil
				ctx.move(p, "Fans")
				ctx.addLog(p.Name .. ": no longer on that team's roster -> Fans")
			end
		end
	end
	local function pickManagers()
		for _, side in SIDES do
			local id = folder:GetAttribute(side .. "Manager") or 0
			if managerPicked[side] and id ~= 0 then continue end
			local best, bestRank
			for _, p in Players:GetPlayers() do
				if ctx.teamOf(p) ~= side then continue end
				local person = personOn(p, side)
				local rank = person and person.rank
				if rank == 4 and cur.at / 1000 - now() > STAND_IN then rank = nil end
				-- between equals, whoever has it keeps it, then whoever came first
				if rank and (not bestRank or rank < bestRank or (rank == bestRank and best.UserId ~= id and (p.UserId == id or joinedAt[p] < joinedAt[best]))) then best, bestRank = p, rank end
			end
			if best and best.UserId ~= id then
				ctx.setManager(side, best, nil)
				ctx.addLog(side .. " Team Manager: " .. best.Name .. " (" .. ({"owner", "head coach", "assistant coach", "stands in until an owner or coach is here"})[bestRank] .. ")")
			end
		end
	end

	-- ===== load and unload =====
	local function unload(why)
		if not cur then return end
		if why then ctx.addLog(why) end
		cur, played, fullSince, autoStart = nil, false, nil, true
		manual, placed, managerPicked = {}, {}, {}
		publish()
	end
	local function load(g, by)
		local d = ctx.director()
		if folder:GetAttribute("LeagueState") ~= "setup" or folder:GetAttribute("Scrimmage") or not d or d.leagueStart then return nil, "A game is already starting or being played" end
		if g.over then return nil, "That game has already been played" end
		unload()
		cur = g
		local missing = {}
		for _, side in SIDES do
			local team = g[string.lower(side)]
			local t = franchise(team)
			if t and ctx.hasFranchise(t.key) and #(t.kits or {}) > 0 then
				folder:SetAttribute(side .. "Team", t.key)
				folder:SetAttribute(side .. "Kit", math.max(1, t.default and t.default[side] or 1))
			else
				folder:SetAttribute(side .. "Team", "")
				folder:SetAttribute(side .. "Kit", 0)
				table.insert(missing, team.name)
			end
		end
		ctx.setSeason(g.season.label)
		ctx.clearReady("a scheduled game was loaded")
		if d.applyLeagueTeams then task.spawn(d.applyLeagueTeams) end
		ctx.addLog(by .. " loaded the scheduled game " .. g.away.name .. " at " .. g.home.name .. " (" .. g.season.label .. ")")
		-- whoever is still on a team from before and doesn't play for it
		for _, p in Players:GetPlayers() do
			local team = ctx.teamOf(p)
			if (team == "Home" or team == "Away") and not sideFor(p) then ctx.move(p, "Fans") end
		end
		sortPlayers()
		for _, side in SIDES do -- a manager from before who isn't one of this team's people
			local m = Players:GetPlayerByUserId(folder:GetAttribute(side .. "Manager") or 0)
			if m and (ctx.teamOf(m) ~= side or not personOn(m, side)) then ctx.setManager(side, nil, nil) end
		end
		pickManagers()
		lastLook = os.clock()
		publish()
		if #missing > 0 then return true, "Now pick " .. table.concat(missing, " and ") .. " on TEAMS" end
		return true, "Loaded"
	end
	local function refresh(data)
		if not cur or not data or data.game.id ~= cur.id then return end
		local g = read(data)
		cur = g
		if g.over and not played and folder:GetAttribute("LeagueState") == "setup" then return unload("That game has a result now, so it was unloaded") end
		publish()
	end

	-- ===== every second =====
	local function startByItself()
		local clip = RS:FindFirstChild("LeagueClipboard")
		local full = clip and clip:GetAttribute("HomeLineupFull") and clip:GetAttribute("AwayLineupFull")
		if not full then fullSince = nil return end
		fullSince = fullSince or os.clock()
		if not autoStart or cur.status ~= "scheduled" or cur.move or now() < cur.at / 1000 or os.clock() - fullSince < GRACE then return end
		if ctx.canStart() then ctx.beginCountdown("the schedule (game time, and both lineups are in)") end
	end
	local function tick()
		if not cur then return end
		local st = folder:GetAttribute("LeagueState")
		if folder:GetAttribute("Scrimmage") then return end
		if st == "live" then
			if (ctx.director().period or 0) >= 1 then played = true end -- (not when a ref only takes over before the game)
			autoStart = false -- if it's called off before tip-off, somebody starts it again
		end
		if st == "setup" and played then return unload("The scheduled game is over") end
		if st == "countdown" then return end
		sortPlayers()
		pickManagers()
		if st ~= "setup" then return end
		startByItself()
		if os.clock() - lastLook >= REFRESH and not busy.look then
			lastLook, busy.look = os.clock(), true
			task.spawn(function()
				local id = cur.id
				local data = post("game", {gameId = id})
				busy.look = nil
				if cur and cur.id == id and folder:GetAttribute("LeagueState") == "setup" then refresh(data) end
			end)
		end
	end
	task.spawn(function()
		while true do
			task.wait(1)
			local ok, err = pcall(tick)
			if not ok then warn("[ScheduledGames] " .. tostring(err)) end
		end
	end)

	-- ===== to a game's own server =====
	local trips = {} -- [player] = {opts, tries}
	local function hop(p)
		local trip = trips[p]
		trip.tries += 1
		local ok, err = pcall(function() TeleportService:TeleportAsync(game.PlaceId, {p}, trip.opts) end)
		if not ok then trip.failed("Error", err) end
	end
	local function go(p, id)
		if trips[p] then return nil, "You're already on your way" end
		if RunService:IsStudio() then return nil, "Studio can't change servers. This works in the published arena." end
		trips[p] = {tries = 0}
		local data, why, _, offline = post("enter", {gameId = id, place = tostring(game.PlaceId), staff = Link.isStaff(p) or ctx.teamOf(p) == "Refs"})
		if not p.Parent then trips[p] = nil return nil end
		if not data then trips[p] = nil return nil, why, offline end
		if data.serverId == game.PrivateServerId then trips[p] = nil return nil, "You're already in that game's server" end
		local opts = Instance.new("TeleportOptions")
		opts.ReservedServerId = data.serverId
		trips[p].opts = opts
		trips[p].failed = function(result, err)
			local trip = trips[p]
			if not trip or not p.Parent then return end
			warn("[ScheduledGames] teleport: " .. tostring(result) .. " " .. tostring(err))
			if trip.tries >= 4 then
				trips[p] = nil
				notice(p, "Roblox couldn't take you to the game's server. Try again in a minute.")
				return
			end
			task.delay(result == "Flooded" and 15 or 3, function() if trips[p] == trip and p.Parent then hop(p) end end)
		end
		hop(p)
		task.delay(60, function() trips[p] = nil end) -- (still here after a minute: they may press it again)
		return true, "Taking you to the game's server..."
	end
	TeleportService.TeleportInitFailed:Connect(function(p, result, err)
		if trips[p] and trips[p].failed then trips[p].failed(typeof(result) == "EnumItem" and result.Name or tostring(result), err) end
	end)

	-- ===== somebody joins =====
	local function joined(p)
		joinedAt[p] = os.clock()
		if cur then publish() end
		if OWN_SERVER then return end
		-- JOIN in the league menu brings people here with the game they want. A player can fake this, so it's only a wish.
		local ok, join = pcall(function() return p:GetJoinData() end)
		local id = ok and type(join) == "table" and type(join.TeleportData) == "table" and join.TeleportData.fblGame
		if type(id) ~= "string" or #id > 32 or not string.match(id, "^[%w%-]+$") then return end
		notice(p, "Taking you to your game's server...")
		local _, why, offline = go(p, id)
		if offline then why = OFFLINE end
		if p.Parent and why and trips[p] == nil then notice(p, why .. " You can wait here.") end
	end
	Players.PlayerAdded:Connect(joined)
	for _, p in Players:GetPlayers() do task.spawn(joined, p) end
	Players.PlayerRemoving:Connect(function(p)
		joinedAt[p], settled[p], trips[p], busy[p] = nil, nil, nil, nil
		if cur then task.defer(publish) end
	end)

	-- ===== changes by hand (League Game Setup calls these): they stick =====
	function S.movedByHand(p, to)
		if cur and folder:GetAttribute("LeagueState") ~= "countdown" and not folder:GetAttribute("Scrimmage") then manual[p.UserId] = to end
	end
	function S.movedByCommand(p, from, to) -- an admin command, not the panel
		local function side(t) return t == "Home" or t == "Away" end
		if settled[p] and to ~= "Refs" and (side(from) or side(to)) then S.movedByHand(p, to) end
	end
	function S.managerByHand(side, target) managerPicked[side] = target ~= nil or nil end
	function S.cancelled()
		if not cur or not autoStart then return end
		autoStart = false -- somebody stopped it, so it waits for them
		publish()
	end

	-- ===== requests from the panel and the headline =====
	local list, listAt = nil, -math.huge
	local ACTIONS = {}
	S.actions = ACTIONS
	function ACTIONS.schedList(p, acc)
		if not acc then return {ok = false, err = "You don't have access to League Game Setup"} end
		if not list or os.clock() - listAt > 10 then
			local data, why, _, offline = post("games", {})
			if not data then return {ok = false, err = why, offline = offline} end
			list, listAt = data, os.clock()
		end
		return {ok = true, games = list.games, season = list.season.name, own = OWN_SERVER}
	end
	function ACTIONS.schedLoad(p, acc, id)
		if acc ~= "admin" then return {ok = false, err = "Only Team Owners and Refs can load a game"} end
		if type(id) ~= "string" or #id > 32 then return {ok = false, err = "Pick a game"} end
		local data, why = post("game", {gameId = id})
		if not data then return {ok = false, err = why} end
		local ok, msg = load(read(data), p.Name)
		return ok and {ok = true, msg = msg} or {ok = false, err = msg}
	end
	function ACTIONS.schedUnload(p, acc)
		if acc ~= "admin" then return {ok = false, err = "Only Team Owners and Refs can do that"} end
		if folder:GetAttribute("LeagueState") ~= "setup" then return {ok = false, err = "The game has started"} end
		unload(p.Name .. " unloaded the scheduled game")
		return {ok = true, msg = "Unloaded. The teams stay as they are"}
	end
	function ACTIONS.schedAuto(p, acc, on)
		if acc ~= "admin" then return {ok = false, err = "Only Team Owners and Refs can do that"} end
		if not cur then return {ok = false, err = "No scheduled game is loaded"} end
		autoStart = on == true
		ctx.addLog(p.Name .. " turned starting at game time " .. (autoStart and "on" or "off"))
		publish()
		return {ok = true, msg = autoStart and "Starts at game time, once both lineups are in" or "Waits for START GAME"}
	end
	function ACTIONS.schedGo(p, acc, id)
		if not acc then return {ok = false, err = "You don't have access to League Game Setup"} end
		if type(id) ~= "string" or #id > 32 then return {ok = false, err = "Pick a game"} end
		local ok, msg = go(p, id)
		return ok and {ok = true, msg = msg} or {ok = false, err = msg or "You left"}
	end
	function ACTIONS.schedTime(p, _, what) -- what = {action, minutes, offerId}
		if not cur or type(what) ~= "table" then return {ok = false, err = "No scheduled game is loaded"} end
		if folder:GetAttribute("LeagueState") ~= "setup" then return {ok = false, err = "The game has started"} end
		local side, user = bossOf(p)
		local staff = Link.isStaff(p)
		if not side and not staff then return {ok = false, err = "Only the two teams' owners and coaches, or league staff, can change the time"} end
		if busy[p] then return {ok = false, err = "One moment"} end
		busy[p] = true
		local id = cur.id
		local data, why = post("time", {user = user or tostring(p.UserId), gameId = id, staff = staff, action = tostring(what.action), minutes = tonumber(what.minutes), offerId = tostring(what.offerId or "")})
		busy[p] = nil
		if not data then return {ok = false, err = why} end
		ctx.addLog(p.Name .. ": " .. data.message)
		listAt = -math.huge
		refresh(data)
		return {ok = true, msg = data.message}
	end

	publish()
	folder:SetAttribute("ScheduleOwnServer", OWN_SERVER)
	folder:SetAttribute("ScheduleOn", true)

	-- ===== a game's own server loads its game =====
	if OWN_SERVER then
		task.spawn(function()
			local try = 0
			while not cur do
				local data, why, code = post("claim", {psid = game.PrivateServerId})
				if data then
					local ready = 0
					while ready < 60 and (#ctx.teamList() == 0 or not ctx.director() or folder:GetAttribute("LeagueState") == nil) do ready += task.wait(0.5) end
					if cur then return end
					local ok, msg = load(read(data), "The schedule")
					if not ok then ctx.addLog("The scheduled game wasn't loaded: " .. msg) end
					return
				end
				if code == 404 then return end
				try += 1
				if try == 1 then ctx.addLog(why) end
				task.wait(RETRY[math.min(try, #RETRY)])
			end
		end)
	end
end

return S
