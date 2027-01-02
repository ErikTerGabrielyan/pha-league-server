--!strict
-- Connection to the league server (see docs/DRAFT-API.md in the league server repository).
-- In practice mode it only ever reads: request() is the one way out of this game, and it refuses to send anything else.
-- Picks go out one at a time and in order. If the server can't be reached they wait and are tried again, so a dropped
-- connection never loses a pick or holds up the show.
local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")

local Backend = {}

local config: any = nil
local key: any = nil
local queue: { any } = {}
local working = false

Backend.online = false
Backend.message = "Not connected"
Backend.onChange = function() end

local function setStatus(online: boolean, message: string)
	if Backend.online ~= online or Backend.message ~= message then
		Backend.online, Backend.message = online, message
		Backend.onChange()
	end
end

function Backend.enabled(): boolean
	return config ~= nil and config.Enabled
end

-- Anything but the exact word "live" is practice, so a typo can't put test picks in the league.
function Backend.practice(): boolean
	return config == nil or config.Mode ~= "live" or RunService:IsStudio()
end

-- Do picks go to the league database?
function Backend.writes(): boolean
	return Backend.enabled() and not Backend.practice()
end

-- Roblox's own words for what went wrong, without the script name and line in front.
local function robloxSays(err: any): string
	return (string.gsub(tostring(err), "^[%w_%.]+:%d+: ", ""))
end

-- { ok, retry, data, message }. retry = the server never decided, so asking again is right.
function Backend.request(method: string, path: string, body: any?): any
	if method ~= "GET" and not Backend.writes() then
		return { ok = false, retry = false, message = "This is a practice draft, so nothing is sent to the league." }
	end
	if not key then
		local ok, secret = pcall(function()
			return HttpService:GetSecret(config.SecretName)
		end)
		if not ok or not secret then
			local why = if ok then "it's empty" else robloxSays(secret)
			return {
				ok = false,
				retry = true,
				message = if RunService:IsStudio()
					then `No secret "{config.SecretName}" in Studio. Add it in File > Experience Settings > Security > Local Secrets. ({why})`
					else `No secret "{config.SecretName}" in this experience. Add it under Secrets on the Creator Dashboard. ({why})`,
			}
		end
		key = secret
	end
	local ok, res = pcall(function()
		return HttpService:RequestAsync({
			Url = config.BaseUrl .. path,
			Method = method,
			Headers = { ["Content-Type"] = "application/json", ["X-FBL-Game-Key"] = key },
			Body = if body then HttpService:JSONEncode(body) else nil,
		})
	end)
	if not ok then
		return { ok = false, retry = true, message = `Can't reach the league server: {robloxSays(res)}` }
	end
	local parsed, data = pcall(function()
		return HttpService:JSONDecode(res.Body)
	end)
	if not parsed then
		data = nil
	end
	if res.Success and data then
		return { ok = true, data = data }
	end
	if res.StatusCode == 401 then
		key = nil -- read it again next time, in case it was just corrected
		return { ok = false, retry = true, message = `Wrong key: the secret "{config.SecretName}" isn't the league server's GAME_API_KEY.` }
	end
	return {
		ok = false,
		retry = res.StatusCode >= 500 or res.StatusCode == 429,
		message = if data and data.message then data.message else `League server error {res.StatusCode}`,
	}
end

local function work()
	if working then
		return
	end
	working = true
	task.spawn(function()
		local wait = 2
		while #queue > 0 do
			local job = queue[1]
			local res = Backend.request("POST", job.path, job.body)
			if res.ok or not res.retry then
				table.remove(queue, 1)
				wait = 2
				setStatus(true, "Connected")
				job.done(res.ok, res.message)
			else
				setStatus(false, res.message)
				task.wait(wait)
				wait = math.min(wait * 2, 60)
			end
		end
		working = false
	end)
end

function Backend.savePick(pick: any, user: string, staff: boolean, done: (boolean, string?) -> ())
	table.insert(queue, {
		path = "/v1/draft/pick",
		body = {
			user = user,
			staff = staff,
			overall = pick.overall,
			round = pick.round,
			teamId = pick.team,
			playerId = pick.id,
			name = pick.name,
			stars = pick.stars,
			override = pick.override,
			season = pick.season,
		},
		done = done,
	})
	work()
end

function Backend.undoPick(overall: number, user: string, done: (boolean, string?) -> ())
	table.insert(queue, { path = "/v1/draft/undo", body = { user = user, staff = true, overall = overall }, done = done })
	work()
end

function Backend.waiting(): number
	return #queue
end

-- A player's preferred position. Small enough to skip if the server is away; they can set it again.
function Backend.savePosition(id: string, position: string)
	if Backend.writes() then
		task.spawn(Backend.request, "POST", "/v1/draft/position", { playerId = id, position = position })
	end
end

local fetch: (() -> ())? = nil
local lastFetch = -math.huge

-- Gets the newest league data now instead of waiting for the next round. At most every five seconds.
function Backend.refresh()
	if fetch and os.clock() - lastFetch > 5 then
		task.spawn(fetch)
	end
end

-- Asks for teams, rosters and free agents every RefreshSeconds and hands them to onData.
function Backend.start(settings: any, onData: (any) -> ())
	config = settings
	if not config.Enabled then
		setStatus(false, "Not connected")
		return
	end
	local function get()
		-- With picks still on their way the server's rosters are behind this game's, so skip that round.
		if #queue > 0 then
			return
		end
		lastFetch = os.clock()
		local res = Backend.request("GET", "/v1/draft")
		if res.ok then
			setStatus(true, "Connected")
			if #queue == 0 then
				task.spawn(onData, res.data) -- on its own, so one bad answer can't stop the asking
			end
		else
			setStatus(false, res.message)
		end
	end
	fetch = get
	task.spawn(function()
		while true do
			get()
			task.wait(config.RefreshSeconds)
		end
	end)
end

-- The league server's profile is newer than the one shipped with the hall. nil if it has none.
function Backend.profile(id: string, name: string): any?
	if not Backend.online then
		return nil
	end
	local res = Backend.request("GET", `/v1/draft/profile?id={HttpService:UrlEncode(id)}&name={HttpService:UrlEncode(name)}`)
	return if res.ok then res.data else nil
end

return Backend
