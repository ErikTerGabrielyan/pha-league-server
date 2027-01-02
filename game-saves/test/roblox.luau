-- Just enough Roblox to run the arena's real server scripts outside Studio: virtual time, instances, signals, data stores.
-- Several servers can run at once and share one data store, like real Roblox servers do.
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local serde = require("@lune/serde")
local R = require("@lune/roblox")
local M = {now = 1000, epoch = 1798800000, servers = {}}

-- ===== virtual time =====
local heap, seq = {}, 0
local current = nil -- the server whose code is running
local function push(at, co, sv, ...)
	seq += 1
	local item = {at = at, seq = seq, co = co, sv = sv, args = table.pack(...)}
	local i = #heap + 1
	heap[i] = item
	while i > 1 do
		local p = i // 2
		if heap[p].at < at or (heap[p].at == at and heap[p].seq < item.seq) then break end
		heap[i], heap[p] = heap[p], item
		i = p
	end
	return item
end
local function less(a, b) return a.at < b.at or (a.at == b.at and a.seq < b.seq) end
local function pop()
	local top, last = heap[1], table.remove(heap)
	if #heap > 0 then
		local i = 1
		heap[1] = last
		while true do
			local c = i * 2
			if c > #heap then break end
			if c < #heap and less(heap[c + 1], heap[c]) then c += 1 end
			if not less(heap[c], heap[i]) then break end
			heap[i], heap[c] = heap[c], heap[i]
			i = c
		end
	end
	return top
end
local function resume(co, sv, ...)
	if sv and sv.dead then return end
	local was = current
	current = sv
	local ok, err = coroutine.resume(co, ...)
	current = was
	if not ok then
		local text = tostring(err) .. "\n" .. debug.traceback(co)
		table.insert((sv or M).errors, text)
		print("!! ERROR", text)
	end
end
M.errors = {}
local function spawn(f, ...)
	local co = type(f) == "thread" and f or coroutine.create(f)
	resume(co, current, ...)
	return co
end
local function wait_(n)
	local t0 = M.now
	push(M.now + math.max(n or 0, 1 / 60), coroutine.running(), current)
	coroutine.yield()
	return M.now - t0
end
M.wait, M.spawn = wait_, spawn
function M.as(sv, f, ...) -- run f as code of that server
	local was = current
	current = sv
	spawn(f, ...)
	current = was
end
function M.run(seconds, until_)
	local stop = M.now + seconds
	while heap[1] and heap[1].at <= stop do
		local item = pop()
		M.now = math.max(M.now, item.at)
		if not item.off then resume(item.co, item.sv, table.unpack(item.args, 1, item.args.n)) end
		if until_ and until_() then return true end
	end
	M.now = stop
	return until_ ~= nil and until_() or false
end
local taskLib = {
	wait = wait_, spawn = spawn,
	defer = function(f, ...) local co = type(f) == "thread" and f or coroutine.create(f) push(M.now, co, current, ...) return co end,
	delay = function(n, f, ...) local co = type(f) == "thread" and f or coroutine.create(f) push(M.now + (n or 0), co, current, ...) return co end,
	cancel = function(co) for _, i in heap do if i.co == co then i.off = true end end end,
}

-- ===== signals =====
local function signal()
	local s = {fns = {}, sv = current}
	function s.Connect(_, fn)
		local c = {fn = fn, Connected = true, sv = current}
		function c.Disconnect() c.Connected = false local i = table.find(s.fns, c) if i then table.remove(s.fns, i) end end
		table.insert(s.fns, c)
		return c
	end
	function s.Once(_, fn) local c c = s:Connect(function(...) c:Disconnect() fn(...) end) return c end
	function s.Wait() local co, sv = coroutine.running(), current local c c = s:Connect(function(...) c:Disconnect() resume(co, sv, ...) end) return coroutine.yield() end
	function s.Fire(_, ...)
		for _, c in table.clone(s.fns) do if c.Connected then resume(coroutine.create(c.fn), c.sv, ...) end end
	end
	return s
end
M.signal = signal

-- ===== instances =====
local Node, meta = {}, {}
local CLASSES = {Part = {"BasePart", "PVInstance"}, MeshPart = {"BasePart", "PVInstance"}, Model = {"PVInstance"}, Script = {"BaseScript", "LuaSourceContainer"}}
local DEFAULT = {IntValue = 0, NumberValue = 0, StringValue = "", BoolValue = false, ObjectValue = nil}
local EVENTS = {Changed = 1, ChildAdded = 1, ChildRemoved = 1, AncestryChanged = 1, DescendantAdded = 1, Touched = 1, OnServerEvent = 1, Event = 1, Chatted = 1, CharacterAdded = 1,
	CharacterRemoving = 1, CharacterAppearanceLoaded = 1, TeleportInitFailed = 1, OnClientEvent = 1, Activated = 1, PlayerAdded = 1, PlayerRemoving = 1, Heartbeat = 1, Stepped = 1, Triggered = 1, Died = 1, StateChanged = 1, FreeFalling = 1, Jumping = 1}
local function new(class, name, parent, props)
	local n = setmetatable({_c = class, _p = {Name = name or class}, _k = {}, _a = {}, _e = {}, _open = false, _sent = false}, meta)
	if class:find("Value$") then n._p.Value = DEFAULT[class] end
	for k, v in props or {} do n._p[k] = v end
	if parent then n.Parent = parent end
	return n
end
M.new = new
local function event(n, key)
	if not n._e[key] then n._e[key] = signal() end
	return n._e[key]
end
function meta.__index(n, k)
	if Node[k] then return Node[k] end
	if k == "ClassName" then return rawget(n, "_c") end
	if k == "Parent" or k == "_parent" then return rawget(n, "_parent") end
	if EVENTS[k] then return event(n, k) end
	local v = n._p[k]
	if v ~= nil then return v end
	for _, c in n._k do if c._p.Name == k then return c end end
	if n._open then -- (the arena's map: anything asked for is there)
		if k == "Position" or k == "AssemblyLinearVelocity" then return R.Vector3.new(-262, 824, 114) end
		if k == "Size" then return R.Vector3.new(4, 4, 4) end
		if k == "CFrame" then return R.CFrame.new(-262, 824, 114) end
		if k:match("^%a") then local c = new("Part", k) c._open = true c.Parent = n return c end
	end
	if k == "Character" or k == "Team" or k == "Value" or k == "Adornee" or k == "PrimaryPart" or k == "OnServerInvoke" or k == "OnInvoke" or k == "Text" or k == "Playing" or k == "Transparency" then return nil end
	if rawget(n, "_loose") then return nil end -- (screens: a property nobody set)
	error(k .. " is not a valid member of " .. n._c .. " \"" .. n._p.Name .. "\"", 2)
end
function meta.__newindex(n, k, v)
	if k:sub(1, 1) == "_" then rawset(n, k, v) return end
	if k == "Parent" then
		local old = n._parent
		if old == v then return end
		if old then
			local i = table.find(old._k, n) if i then table.remove(old._k, i) end
			rawset(n, "_parent", nil)
			if old._e.ChildRemoved then old._e.ChildRemoved:Fire(n) end
		end
		rawset(n, "_parent", v)
		if v then table.insert(v._k, n) if v._e.ChildAdded then v._e.ChildAdded:Fire(n) end end
		return
	end
	if n._c == "IntValue" and k == "Value" then v = math.round(v) end
	if n._p[k] == v then return end
	n._p[k] = v
	if n._e["p:" .. k] then n._e["p:" .. k]:Fire() end
	if n._e.Changed then n._e.Changed:Fire(k == "Value" and v or k) end
end
meta.__tostring = function(n) return n._p.Name end
function Node:FindFirstChild(name, deep)
	for _, c in self._k do if c._p.Name == name then return c end end
	if deep then for _, c in self._k do local d = c:FindFirstChild(name, true) if d then return d end end end
	return nil
end
function Node:WaitForChild(name, limit)
	local t0 = M.now
	while true do
		local c = self:FindFirstChild(name)
		if c then return c end
		if self._open then return self[name] end
		if M.now - t0 > (limit or 60) then assert(limit, "infinite yield on " .. name) return nil end
		wait_(0.1)
	end
end
function Node:GetChildren() return table.clone(self._k) end
function Node:GetDescendants() local out = {} for _, c in self._k do table.insert(out, c) for _, d in c:GetDescendants() do table.insert(out, d) end end return out end
function Node:IsA(c) return c == self._c or c == "Instance" or (CLASSES[self._c] ~= nil and table.find(CLASSES[self._c], c) ~= nil) end
function Node:FindFirstChildOfClass(c) for _, k in self._k do if k._c == c then return k end end return nil end
function Node:FindFirstChildWhichIsA(c) for _, k in self._k do if k:IsA(c) then return k end end return nil end
function Node:FindFirstAncestorOfClass(c) local p = self._parent while p do if p._c == c then return p end p = p._parent end return nil end
Node.FindFirstAncestorWhichIsA = Node.FindFirstAncestorOfClass
function Node:IsDescendantOf(x) local p = self._parent while p do if p == x then return true end p = p._parent end return false end
function Node:GetAttribute(k) return self._a[k] end
function Node:GetAttributes() return table.clone(self._a) end
function Node:SetAttribute(k, v)
	if self._a[k] == v then return end
	self._a[k] = v
	if self._e["a:" .. k] then self._e["a:" .. k]:Fire() end
end
function Node:GetAttributeChangedSignal(k) return event(self, "a:" .. k) end
function Node:GetPropertyChangedSignal(k) return event(self, "p:" .. k) end
function Node:Clone()
	local c = new(self._c, self._p.Name)
	for k, v in self._p do c._p[k] = v end
	for k, v in self._a do c._a[k] = v end
	c._open = self._open
	for _, k in self._k do k:Clone().Parent = c end
	return c
end
function Node:Destroy() self.Parent = nil for _, c in self:GetChildren() do c:Destroy() end for _, e in self._e do table.clear(e.fns) end end
function Node:ClearAllChildren() for _, c in self:GetChildren() do c:Destroy() end end
function Node:PivotTo(cf) local r = self:FindFirstChild("HumanoidRootPart") if r then r.Position = cf.Position r.CFrame = cf end end
function Node:GetPivot() local r = self:FindFirstChild("HumanoidRootPart") return r and r.CFrame or R.CFrame.new() end
function Node:Play() end
function Node:Stop() end
function Node:InvokeServer(...) return self.OnServerInvoke(...) end -- (ui.luau puts the player in)
function Node:FireClient(p, ...) if self._sent then self._sent(p, ...) end end
function Node:FireAllClients() end
function Node:Fire(...) event(self, "Event"):Fire(...) end
function Node:Invoke(...) return self.OnInvoke(...) end
function Node:GetRankInGroup() if self._p.NoRank then error("HTTP 500") end return self._p.Rank or 0 end
function Node:LoadCharacter() end
function Node:GetNetworkPing() return 0.05 end
function Node:Kick(text) self._p.Kicked = text or "" end
function Node:GetJoinData() return self._p.JoinData or {} end

-- ===== the shared data store =====
M.disk, M.writes = {}, 0
M.down = nil -- function(method, key): "error" (nothing happens) | "lost" (it happens, but the answer never arrives)
M.raw = {encode = function(v) return serde.encode("json", v) end, decode = function(s) return serde.decode("json", s) end}
local function dataStore(name)
	local function go(method, key, act)
		assert(type(key) == "string" and #key > 0 and #key <= 50, "bad key " .. tostring(key))
		wait_(0.15)
		local mode = M.down and M.down(method, key, current)
		if mode == "error" then error("502: API Services rejected request", 0) end
		local r = act(name .. "/" .. key)
		wait_(0.05)
		if mode == "lost" then error("502: no answer", 0) end
		return r
	end
	local function check(v, path)
		if type(v) == "table" then
			local n, s = 0, 0
			for k, x in v do if type(k) == "number" then n += 1 else s += 1 end check(x, path .. "." .. tostring(k)) end
			assert(n == 0 or s == 0, "mixed table at " .. path)
			assert(n == #v, "array with holes at " .. path)
		else assert(type(v) == "string" or type(v) == "boolean" or (type(v) == "number" and v == v and math.abs(v) ~= math.huge), "can't store " .. typeof(v) .. " at " .. path) end
	end
	local function put(k, v)
		check(v, k)
		local s = serde.encode("json", v)
		assert(#s < 4000000, "too big")
		M.disk[k] = s
		M.writes += 1
		M.biggest = math.max(M.biggest or 0, #s)
	end
	local function get(k) return M.disk[k] and serde.decode("json", M.disk[k]) or nil end
	return {
		GetAsync = function(_, key) return go("GetAsync", key, get) end,
		SetAsync = function(_, key, v) return go("SetAsync", key, function(k) put(k, v) end) end,
		RemoveAsync = function(_, key) return go("RemoveAsync", key, function(k) M.disk[k] = nil end) end,
		UpdateAsync = function(_, key, fn)
			return go("UpdateAsync", key, function(k)
				local v = fn(get(k))
				if v == nil then return nil end
				put(k, v)
				return get(k)
			end)
		end,
	}
end

-- ===== a server =====
-- opts: {jobId, studio, sources = {name = source}, place = function(server) that builds the place}
function M.server(opts)
	local sv = {dead = false, errors = {}, lines = {}, chat = {}, opts = opts, closing = {}}
	local was = current
	current = sv
	local game_ = new("DataModel", "game", nil, {JobId = opts.jobId, PlaceId = opts.placeId or 1, PrivateServerId = opts.psid or "", PrivateServerOwnerId = 0})
	sv.game = game_
	local services = {}
	local function service(name) if not services[name] then services[name] = new(name, name, game_) end return services[name] end
	sv.service = service
	game_._p.GetService = function(_, n) return service(n) end
	game_._p.BindToClose = function(_, fn) table.insert(sv.closing, fn) end
	for _, n in {"ReplicatedStorage", "ServerStorage", "ServerScriptService", "Players", "Teams", "StarterPlayer", "RunService"} do service(n) end
	service("StarterPlayer")._p.CharacterWalkSpeed = 16
	local ws = new("Workspace", "Workspace", game_)
	services.Workspace = ws
	ws._open = true
	ws._p.GetServerTimeNow = function() return M.epoch + M.now end
	ws._p.Raycast = function() return nil end
	ws._p.GetPartBoundsInRadius = function() return {} end
	local run = service("RunService")
	run._p.IsStudio = function() return opts.studio == true end
	run._p.IsServer = function() return true end
	service("HttpService")._p.JSONEncode = function(_, v) return serde.encode("json", v) end
	services.HttpService._p.JSONDecode = function(_, v) return serde.decode("json", v) end
	services.HttpService._p.GenerateGUID = function() seq += 1 return string.format("%08x-guid", seq * 7919) end
	services.HttpService._p.GetSecret = function() if opts.league then return "key" end error("no secret", 0) end
	services.HttpService._p.RequestAsync = function(_, req) -- opts.league(path, body, server) answers as the league server: status, table
		wait_(0.2)
		local status, body = opts.league(req.Url:match("^https://[^/]+(.*)$"), serde.decode("json", req.Body), sv)
		if not status then error("HttpError: ConnectFail", 0) end
		return {Success = status < 300, StatusCode = status, Body = serde.encode("json", body)}
	end
	sv.trips = {}
	service("TeleportService")._p.TeleportAsync = function(_, place, who, o)
		if opts.teleport then opts.teleport(sv, who[1], o) end
		table.insert(sv.trips, {place = place, name = who[1].Name, to = o.ReservedServerId})
	end
	service("DataStoreService")._p.GetDataStore = function(_, name)
		if opts.noApi then error("Studio access to APIs is not allowed. Enable Studio Access to API Services", 0) end
		return dataStore(name)
	end
	services.DataStoreService._p.GetRequestBudgetForRequestType = function() return 100 end
	service("TweenService")._p.Create = function() return {Play = function() end, Cancel = function() end} end
	service("TextChatService")
	local players = service("Players")
	local list = {}
	players._p.MaxPlayers = 40
	players._p.GetPlayers = function() return table.clone(list) end
	players._p.GetPlayerByUserId = function(_, id) for _, p in list do if p.UserId == id then return p end end return nil end
	players._p.GetPlayerFromCharacter = function(_, c) for _, p in list do if p.Character == c then return p end end return nil end
	sv.said = {} -- [player name] = private chat lines they were shown
	function sv.join(name, id, team, props) -- props: Rank, JoinData
		local p
		M.as(sv, function()
			p = new("Player", name, nil, {UserId = id, DisplayName = name})
			for k, v in props or {} do p._p[k] = v end
			new("Backpack", "Backpack", p)
			local ch = new("Model", name, ws)
			new("Part", "HumanoidRootPart", ch, {Position = R.Vector3.new(-262, 824, 114), CFrame = R.CFrame.new(-262, 824, 114), Anchored = false, AssemblyLinearVelocity = R.Vector3.zero})
			new("Humanoid", "Humanoid", ch, {WalkSpeed = 16, Health = 100, JumpPower = 50, JumpHeight = 7, MoveDirection = R.Vector3.new(1, 0, 0), FloorMaterial = "Grass"})
			p._p.Character = ch
			p._p.Team = service("Teams")[team or "Fans"]
			table.insert(list, p)
			p.Parent = players
			players.PlayerAdded:Fire(p)
		end)
		return p
	end
	function sv.leave(p)
		M.as(sv, function()
			players.PlayerRemoving:Fire(p)
			table.remove(list, table.find(list, p))
			p.Parent = nil
			p._p.Character:Destroy()
		end)
	end
	function sv.say(p, text) M.as(sv, function() p.Chatted:Fire(text) end) end
	function sv.crash() sv.dead = true end
	function sv.close() -- a normal shutdown: BindToClose runs, then the server is gone
		for _, fn in sv.closing do M.as(sv, fn) end
		M.run(5)
		sv.dead = true
	end
	local loaded = {}
	local function noise(kind, ...)
		local t = table.pack(...)
		for i = 1, t.n do t[i] = tostring(t[i]) end
		local line = table.concat(t, " ")
		table.insert(sv.lines, kind .. line)
		if M.loud or (kind ~= "" and not (opts.quiet and line:find(opts.quiet))) then print(string.format("   %s %7.1f %s%s", string.sub(opts.jobId, 1, 4), M.now, kind, line)) end
	end
	local function env(script)
		local G = sv.G or {}
		sv.G = G
		local e = {game = game_, workspace = ws, script = script, _G = G, task = taskLib, wait = wait_, spawn = spawn, tick = function() return M.epoch + M.now end,
			print = function(...) noise("", ...) end, warn = function(...) noise("WARN ", ...) end,
			typeof = function(v) return (type(v) == "table" and getmetatable(v) == meta) and "Instance" or typeof(v) end,
			os = {clock = function() return M.now end, time = function(t) if t then return os.time(t) end return math.floor(M.epoch + M.now) end, date = function(f, t) return os.date(f, t or math.floor(M.epoch + M.now)) end},
			Instance = {new = function(class, parent) return new(class, class, parent) end},
			TweenInfo = {new = function(...) return {...} end}, RaycastParams = {new = function() return {} end}, OverlapParams = {new = function() return {} end},
			shared = {}}
		for _, k in {"Vector3", "Vector2", "CFrame", "Color3", "UDim2", "UDim", "Enum", "BrickColor"} do e[k] = (R :: any)[k] end
		e.require = function(m)
			assert(m, "require(nil)")
			if loaded[m] == nil then
				if m._p.Result ~= nil then loaded[m] = m._p.Result
				else
					local fn = luau.load(luau.compile(m._p.Source, {debugLevel = 1}), {debugName = m._p.Name, environment = env(m)})
					loaded[m] = fn()
				end
			end
			return loaded[m]
		end
		return e
	end
	sv.env = env
	function sv.exec(script) M.as(sv, luau.load(luau.compile(script._p.Source, {debugLevel = 1}), {debugName = script._p.Name, environment = env(script)})) end
	function sv.require(m) local r M.as(sv, function() r = env(m).require(m) end) return r end
	M.as(sv, function()
		while true do local dt = wait_(0.1) run.Heartbeat:Fire(dt) end
	end)
	table.insert(M.servers, sv)
	current = was
	return sv
end
function M.read(path) return (fs.readFile(path):gsub("\r\n", "\n")) end
return M
