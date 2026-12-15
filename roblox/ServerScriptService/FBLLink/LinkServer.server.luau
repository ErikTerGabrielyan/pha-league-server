--!strict
-- FBL account link: server side. Script named "LinkServer" inside the FBLLink folder in ServerScriptService.
--
-- What it does:
--   * When a player joins, checks if they're linked. If not, gets a code from the league server and sends it to their card.
--   * While a code is on screen, checks every few seconds (one request for everyone) whether they've run /link in Discord.
--   * When linked, sets player attributes other scripts can use:
--       player:GetAttribute("FBLLinked")    -> true/false
--       player:GetAttribute("FBLDiscord")   -> Discord username
--       player:GetAttribute("FBLLinkType")  -> "main" or "alt"

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Config = require(script.Parent.Config)
local LeagueApi = require(script.Parent.LeagueApi)

-- Remote used by the client card. Created here so there's nothing to set up by hand.
local folder = ReplicatedStorage:FindFirstChild("FBLLink") or Instance.new("Folder")
folder.Name = "FBLLink"
folder.Parent = ReplicatedStorage
local remote = folder:FindFirstChild("LinkEvent") :: RemoteEvent? or Instance.new("RemoteEvent")
remote.Name = "LinkEvent"
remote.Parent = folder

local waiting: { [number]: number } = {} -- players with a code on screen -> when it expires (os.clock)
local lastRequest: { [number]: number } = {} -- client request cooldown

local function markLinked(player: Player, discordUsername: string?, linkType: string?, announce: boolean)
	waiting[player.UserId] = nil
	player:SetAttribute("FBLLinked", true)
	player:SetAttribute("FBLDiscord", discordUsername or "")
	player:SetAttribute("FBLLinkType", linkType or "main")
	remote:FireClient(player, {
		kind = "linked",
		discordUsername = discordUsername,
		linkType = linkType,
		announce = announce,
	})
end

local function sendCode(player: Player)
	remote:FireClient(player, { kind = "loading" })
	local res = LeagueApi.requestLinkCode(player)
	if not player.Parent then
		return
	end
	if not res.ok then
		remote:FireClient(player, { kind = "error", message = res.message or "Couldn't get a link code." })
		return
	end
	local data = res.data
	if data.status == "linked" then
		markLinked(player, data.link and data.link.discordUsername, data.link and data.link.linkType, false)
	else
		waiting[player.UserId] = os.clock() + (tonumber(data.ttlSeconds) or 600)
		remote:FireClient(player, {
			kind = "code",
			code = data.code,
			ttlSeconds = data.ttlSeconds,
		})
	end
end

local function onPlayerAdded(player: Player)
	player:SetAttribute("FBLLinked", false)
	local res = LeagueApi.getLinkStatus(player.UserId)
	if not player.Parent then
		return
	end
	if res.ok and res.data and res.data.linked then
		markLinked(player, res.data.discordUsername, res.data.linkType, false)
	elseif res.ok then
		remote:FireClient(player, { kind = "unlinked" })
		if Config.ShowOnJoin then
			sendCode(player)
		end
	else
		remote:FireClient(player, { kind = "unlinked" })
		warn("[FBLLink] status check failed for", player.Name, res.message)
	end
end

remote.OnServerEvent:Connect(function(player: Player, action: any)
	if action ~= "request" then
		return
	end
	if player:GetAttribute("FBLLinked") then
		remote:FireClient(player, {
			kind = "linked",
			discordUsername = player:GetAttribute("FBLDiscord"),
			linkType = player:GetAttribute("FBLLinkType"),
			announce = false,
		})
		return
	end
	local now = os.clock()
	if lastRequest[player.UserId] and now - lastRequest[player.UserId] < 3 then
		return
	end
	lastRequest[player.UserId] = now
	sendCode(player)
end)

Players.PlayerAdded:Connect(onPlayerAdded)
for _, p in Players:GetPlayers() do
	task.spawn(onPlayerAdded, p)
end

Players.PlayerRemoving:Connect(function(player)
	waiting[player.UserId] = nil
	lastRequest[player.UserId] = nil
end)

-- One batched status check for everyone who's waiting.
task.spawn(function()
	while true do
		task.wait(Config.PollSeconds)
		local ids = {}
		local now = os.clock()
		for id, expiresAt in waiting do
			if now > expiresAt then
				waiting[id] = nil -- code ran out; the card offers a new one
				continue
			end
			table.insert(ids, id)
			if #ids >= 100 then
				break
			end
		end
		if #ids > 0 then
			local res = LeagueApi.getLinkStatuses(ids)
			if res.ok and res.data and res.data.statuses then
				for idString, st in res.data.statuses do
					if st.linked then
						local player = Players:GetPlayerByUserId(tonumber(idString) :: number)
						if player then
							markLinked(player, st.discordUsername, st.linkType, true)
						end
					end
				end
			end
		end
	end
end)
