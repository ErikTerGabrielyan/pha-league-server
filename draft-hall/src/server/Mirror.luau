--!strict
-- One draft, however many servers Roblox opens. The first server runs it; any others show the same draft a second or two
-- behind, and take over if the first one closes. Uses a memory store, so it works between servers and forgets itself.
local HttpService = game:GetService("HttpService")
local MemoryStoreService = game:GetService("MemoryStoreService")
local RunService = game:GetService("RunService")
local TeleportService = game:GetService("TeleportService")

local Mirror = {}

local LEASE = 25 -- seconds without a sign of life before another server takes over
local PIECE = 28_000 -- a memory store value holds 32 KB, so the state goes in pieces
local EXPIRES = 3600

local map: any = nil
local name = ""
local hosting = true -- alone until proven otherwise, so a memory store outage never stops a draft
local hostJob: string? = nil
local version = 0
local seen = 0
local changed = false
local moments: { any } = {}
local momentCount = 0
local lastMoment: number? = nil
local closing = false

function Mirror.hosting(): boolean
	return hosting
end

local function try(method: string, ...: any): (boolean, any)
	local args = table.pack(...)
	return pcall(function()
		return map[method](map, table.unpack(args, 1, args.n))
	end)
end

-- Take or keep the lead. Returns whether this server runs the draft.
local function claim(): boolean
	local holder: string? = nil
	local ok = try("UpdateAsync", name .. "/host", function(old: any)
		if old and old.job ~= game.JobId and os.time() - old.at < LEASE then
			holder = old.job
			return nil
		end
		holder = game.JobId
		return { job = game.JobId, at = os.time() }
	end, EXPIRES)
	if ok and holder then
		hosting = holder == game.JobId
		hostJob = holder
	end
	return hosting
end

-- Something the other servers should show. Cheap to call often.
function Mirror.touch()
	changed = true
end

function Mirror.moment(what: string, data: any?)
	momentCount += 1
	table.insert(moments, { n = momentCount, name = what, data = data })
	if #moments > 8 then
		table.remove(moments, 1)
	end
	changed = true
end

local function publish(snapshot: () -> any)
	changed = false
	version += 1
	local text = HttpService:JSONEncode(snapshot())
	local pieces = math.ceil(#text / PIECE)
	for i = 1, pieces do
		if not try("SetAsync", `{name}/state/{i}`, { v = version, text = string.sub(text, (i - 1) * PIECE + 1, i * PIECE) }, EXPIRES) then
			changed = true
			return
		end
	end
	if not try("SetAsync", name .. "/state", { v = version, pieces = pieces, moments = moments, count = momentCount }, EXPIRES) then
		changed = true
	end
end

local function fetch(apply: (any) -> (), onMoment: (string, any) -> ())
	local ok, head = try("GetAsync", name .. "/state")
	if not ok or not head or head.v == seen then
		return
	end
	local parts = {}
	for i = 1, head.pieces do
		local okPiece, piece = try("GetAsync", `{name}/state/{i}`)
		if not okPiece or not piece or piece.v ~= head.v then
			return -- caught it halfway through an update; the next look gets it whole
		end
		parts[i] = piece.text
	end
	seen = head.v
	version = math.max(version, head.v) -- so the count goes on from here if this server takes over
	apply(HttpService:JSONDecode(table.concat(parts)))
	for _, m in head.moments do
		if lastMoment and m.n > lastMoment then
			onMoment(m.name, m.data)
		end
	end
	lastMoment, momentCount = head.count, head.count
end

-- hooks: snapshot() -> state, apply(state), moment(name, data), lead() when this server takes over, follow() when it stops
-- leading. Returns once it knows which it is.
function Mirror.start(saveName: string, hooks: any)
	name = saveName
	if RunService:IsStudio() then
		return
	end
	local ok, result = pcall(function()
		return MemoryStoreService:GetHashMap("FBLDraftHall")
	end)
	if not ok then
		return
	end
	map = result
	claim()
	if hosting then
		local okHead, head = try("GetAsync", name .. "/state")
		version = if okHead and head then head.v else 0
		momentCount = if okHead and head then head.count else 0
	else
		fetch(hooks.apply, hooks.moment)
	end
	task.spawn(function()
		local renewed = os.clock()
		while true do
			task.wait(1.5)
			if closing then
				return
			end
			if os.clock() - renewed > 8 then
				renewed = os.clock()
				local before = hosting
				claim()
				if hosting and not before then
					changed = true
					hooks.lead()
				elseif before and not hosting then
					hooks.follow()
				end
			end
			if hosting then
				if changed then
					publish(hooks.snapshot)
				end
			else
				fetch(hooks.apply, hooks.moment)
			end
		end
	end)
end

-- Let another server take over right away.
function Mirror.release()
	closing = true
	if map and hosting then
		try("RemoveAsync", name .. "/host")
	end
end

-- Bring someone with a part in the draft to the server that runs it.
function Mirror.bring(player: Player): boolean
	if hosting or not hostJob then
		return false
	end
	return (pcall(function()
		local options = Instance.new("TeleportOptions")
		options.ServerInstanceId = hostJob :: string
		TeleportService:TeleportAsync(game.PlaceId, { player }, options)
	end))
end

return Mirror
