--!strict
-- Talks to the FBL league server. ModuleScript named "LeagueApi" inside the FBLLink folder.
-- Server only: the game key must never reach a client.

local HttpService = game:GetService("HttpService")
local RunService = game:GetService("RunService")

local Config = require(script.Parent.Config)

local LeagueApi = {}

local cachedKey: any = nil

local function getKey(): any
	if cachedKey ~= nil then
		return cachedKey
	end
	local ok, secret = pcall(function()
		return HttpService:GetSecret(Config.SecretName)
	end)
	if ok and secret then
		cachedKey = secret
	elseif RunService:IsStudio() and Config.StudioFallbackKey ~= "" then
		cachedKey = Config.StudioFallbackKey
	else
		warn(
			`[FBLLink] No game key. Add a secret named "{Config.SecretName}" in Experience Settings > Security,`
				.. " or set StudioFallbackKey in Config for Studio testing."
		)
		return nil
	end
	return cachedKey
end

export type Response = {
	ok: boolean,
	status: number,
	data: any,
	message: string?,
}

-- Sends one request. Retries once on a network error or a 5xx.
function LeagueApi.request(method: string, path: string, body: any?): Response
	local key = getKey()
	if key == nil then
		return { ok = false, status = 0, data = nil, message = "League server key is not set up." }
	end

	local request = {
		Url = Config.BaseUrl .. path,
		Method = method,
		Headers = {
			["Content-Type"] = "application/json",
			["X-FBL-Game-Key"] = key,
		},
		Body = if body ~= nil then HttpService:JSONEncode(body) else nil,
	}

	local lastMessage = "Couldn't reach the league server."
	for attempt = 1, 2 do
		local ok, result = pcall(function()
			return HttpService:RequestAsync(request :: any)
		end)
		if ok then
			local data = nil
			pcall(function()
				data = HttpService:JSONDecode(result.Body)
			end)
			if result.Success then
				return { ok = true, status = result.StatusCode, data = data }
			end
			lastMessage = if typeof(data) == "table" and data.message then data.message else `League server error {result.StatusCode}.`
			if result.StatusCode < 500 then
				return { ok = false, status = result.StatusCode, data = data, message = lastMessage }
			end
		else
			lastMessage = "Couldn't reach the league server."
			warn("[FBLLink] request failed:", result)
		end
		if attempt == 1 then
			task.wait(1)
		end
	end
	return { ok = false, status = 0, data = nil, message = lastMessage }
end

-- Returns { status = "linked", link = {...} } or { status = "code", code, ttlSeconds }.
function LeagueApi.requestLinkCode(player: Player): Response
	return LeagueApi.request("POST", "/v1/link/code", {
		robloxUserId = tostring(player.UserId),
		robloxUsername = player.Name,
	})
end

function LeagueApi.getLinkStatus(userId: number): Response
	return LeagueApi.request("GET", "/v1/link/status/" .. tostring(userId))
end

-- Up to 100 ids per call. Returns data.statuses[idString] = { linked, discordUsername?, linkType? }
function LeagueApi.getLinkStatuses(userIds: { number }): Response
	local parts = table.create(#userIds)
	for i, id in userIds do
		parts[i] = tostring(id)
	end
	return LeagueApi.request("GET", "/v1/link/status?ids=" .. table.concat(parts, ","))
end

return LeagueApi
