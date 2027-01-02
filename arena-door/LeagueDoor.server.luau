-- LeagueDoor: who may be in the League Server. OFF until ON is set to true. Replaces the old rank script (Workspace.Script).
-- In:  * anyone with a rank above Member in the FBL group (the old rule: rank 3 or higher)
--      * in a scheduled game's own server: both teams' rosters, as the league server has them, with their linked alts
--      * in the normal arena: the rosters of the games on the schedule, because JOIN brings players through here first
--      * the people in INVITED
-- Everyone else is sent away. If the league server doesn't answer, only the rank and INVITED count.
-- What a player brings along (TeleportData) is never used: only their UserId and the league server's lists.
local ON = false
local INVITED = {} -- spectators, by Roblox user ID: {[123456] = true}
local GROUP_ID, MIN_RANK = 1179765, 3
local KEEP, AGAIN = 120, 10 -- a list is good for 2 minutes; someone who isn't on it makes it read again after 10 seconds

if not ON then return end
local Players = game:GetService("Players")
if game:GetService("RunService"):IsStudio() or workspace:GetAttribute("TeamFacility") then return end
local Link = require(game:GetService("ServerScriptService"):WaitForChild("ArenaReport"):WaitForChild("VenueLink"))

local function ask(path, body) -- three tries; returns the answer, or nil and the code
	local data, code
	for try = 1, 3 do
		data, code = Link.post("/v1/arena/" .. path, body)
		if data or (code >= 400 and code < 500 and code ~= 429) then break end
		if try < 3 then task.wait(2) end
	end
	return data, code
end

local function add(ids, g)
	for _, side in {"home", "away"} do
		for _, person in g[side].people do
			if person.id then ids[tonumber(person.id)] = true end
			for _, alt in person.alts do ids[tonumber(alt)] = true end
		end
	end
end
local function read() -- everyone on the lists, or nil when they can't be read
	local ids = {}
	if game.PrivateServerId ~= "" then
		local data, code = ask("claim", {psid = game.PrivateServerId})
		if data then add(ids, data.game) return ids end
		if code ~= 404 then return nil end -- (404: a private server that isn't a scheduled game's)
	end
	local list = ask("games", {})
	if not list then return nil end
	local left, failed = #list.games, false
	for _, g in list.games do
		task.spawn(function()
			local ok = pcall(function()
				local data, code = ask("game", {gameId = g.id})
				if data then add(ids, data.game) elseif code ~= 404 then failed = true end
			end)
			if not ok then failed = true end
			left -= 1
		end)
	end
	while left > 0 do task.wait(0.1) end
	return ids, failed
end

local lists, partly, readAt, reading = nil, false, -math.huge, false
local function onList(p, freshFor)
	while reading do task.wait(0.1) end
	if os.clock() - readAt > freshFor then
		reading = true
		local ok, ids, failed = pcall(read)
		lists, partly, readAt = ok and ids or nil, failed == true, os.clock()
		reading = false
	end
	return lists ~= nil and lists[p.UserId] == true
end
local function rankOk(p) -- nil when Roblox doesn't say
	for try = 1, 3 do
		local ok, rank = pcall(p.GetRankInGroup, p, GROUP_ID)
		if ok then return rank >= MIN_RANK end
		if try < 3 then task.wait(1) end
	end
	return nil
end

local function check(p)
	if INVITED[p.UserId] then return end
	local rank = rankOk(p)
	if rank or onList(p, KEEP) or onList(p, AGAIN) then return end
	if not p.Parent then return end
	p:Kick((lists == nil or partly or rank == nil) and "We couldn't check the team rosters just now. Please try again in a minute."
		or "This server is for the teams on the schedule, league staff and invited guests. If you were just signed, wait a minute and try again.")
end
Players.PlayerAdded:Connect(check)
for _, p in Players:GetPlayers() do task.spawn(check, p) end
