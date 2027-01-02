-- A small stand-in for Roblox, so the real scripts can run outside Studio. Every property that gets set is checked
-- against Roblox's own class list (through Lune's reflection data), so a misspelled or mistyped property fails the test.
-- It has no physics, no rendering and no network. Time is simulated: advance(seconds) runs everything that was due.
local roblox = require("@lune/roblox")
local luau = require("@lune/luau")
local serde = require("@lune/serde")

local Mock = {}
Mock.time = 1_000_000.0
Mock.warnings = {} :: { string }
Mock.errors = {} :: { string }

-- ---------------------------------------------------------------- scheduler
local queue, seq = {}, 0
local function schedule(at: number, thread: any, ...: any)
	seq += 1
	table.insert(queue, { at = at, seq = seq, thread = thread, args = table.pack(...) })
end
local function run(thread: thread, ...: any)
	local ok, err = coroutine.resume(thread, ...)
	if not ok then
		table.insert(Mock.errors, `{err}\n{debug.traceback(thread)}`)
	end
end
local function asThread(f: any): thread
	return if type(f) == "thread" then f else coroutine.create(f)
end
local task = {
	spawn = function(f, ...)
		local t = asThread(f)
		run(t, ...)
		return t
	end,
	defer = function(f, ...)
		local t = asThread(f)
		schedule(Mock.time, t, ...)
		return t
	end,
	delay = function(s, f, ...)
		local t = asThread(f)
		schedule(Mock.time + s, t, ...)
		return t
	end,
	wait = function(s)
		local from = Mock.time
		schedule(Mock.time + math.max(s or 0, 1 / 60), coroutine.running())
		coroutine.yield()
		return Mock.time - from
	end,
	cancel = function(t)
		for i = #queue, 1, -1 do
			if queue[i].thread == t then
				table.remove(queue, i)
			end
		end
	end,
}
Mock.task = task

function Mock.advance(seconds: number)
	local stop = Mock.time + seconds
	while true do
		local best
		for i, q in queue do
			if q.at <= stop and (not best or q.at < queue[best].at or (q.at == queue[best].at and q.seq < queue[best].seq)) then
				best = i
			end
		end
		if not best then
			break
		end
		local q = table.remove(queue, best)
		Mock.time = math.max(Mock.time, q.at)
		run(q.thread, table.unpack(q.args, 1, q.args.n))
	end
	Mock.time = stop
end

local function signal()
	local handlers = {}
	local s = {}
	function s:Connect(f)
		handlers[f] = true
		return { Disconnect = function() handlers[f] = nil end, Connected = true }
	end
	s.Once = s.Connect
	function s:Wait()
		local t = coroutine.running()
		local c
		c = s:Connect(function(...)
			c.Disconnect()
			schedule(Mock.time, t, ...)
		end)
		return coroutine.yield()
	end
	function s:fire(...)
		for f in table.clone(handlers) do
			task.spawn(f, ...)
		end
	end
	return s
end
Mock.signal = signal

-- What a RemoteEvent does to a table: no functions, no mixed keys, lists stop at the first gap.
local function remoteCopy(v: any, path: string): any
	if type(v) ~= "table" or getmetatable(v) then
		assert(type(v) ~= "function" and type(v) ~= "thread", `{path}: can't be sent through a remote`)
		return v
	end
	local out = {}
	local n, strings, numbers = #v, 0, 0
	for k in v do
		if type(k) == "string" then strings += 1 else numbers += 1 end
	end
	assert(strings == 0 or numbers == 0, `{path}: a table with both list and named keys loses data in a remote`)
	assert(numbers == 0 or numbers == n, `{path}: a list with gaps loses data in a remote`)
	for k, x in v do
		out[k] = remoteCopy(x, `{path}.{k}`)
	end
	return out
end
Mock.remoteCopy = remoteCopy

-- ---------------------------------------------------------------- instances
local db = roblox.getReflectionDatabase()
local proxies = setmetatable({}, { __mode = "k" })
local Methods = {}
local Special = {} -- class name -> { method = function }
local SIGNALS = { InputChanged = true, Touched = true, PreSimulation = true, Activated = true, FocusLost = true, DescendantAdded = true, ChildAdded = true, InputBegan = true, OnClientEvent = true, OnServerEvent = true, PlayerRemoving = true, PlayerAdded = true, RenderStepped = true, Heartbeat = true, PreRender = true, Completed = true, Triggered = true, CharacterAppearanceLoaded = true, CharacterAdded = true }

local known = {}
local function lookUp(class: string, prop: string): any
	local c = db:GetClass(class)
	while c do
		if c.Properties[prop] then
			return c.Properties[prop]
		end
		c = if c.Superclass then db:GetClass(c.Superclass) else nil
	end
	return nil
end

local function classHas(class: string, prop: string): any
	known[class] = known[class] or {}
	local v = known[class][prop]
	if v == nil then
		v = lookUp(class, prop) or false
		known[class][prop] = v
	end
	return v
end

local mt = {}
local function wrap(real: any, side: any): any
	local p = setmetatable({}, mt)
	proxies[p] = { real = real, children = {}, parent = nil, signals = {}, changed = {}, refs = {}, attributes = {}, side = side, extra = {} }
	return p
end
local function D(p) return proxies[p] end
Mock.data = D

local function raw(p, k) return D(p).real[k] end

mt.__tostring = function(p) return D(p).real.Name end
mt.__index = function(p, k)
	local d = D(p)
	if k == "Parent" then return d.parent end
	if d.extra[k] ~= nil then return d.extra[k] end
	local class = d.real.ClassName
	if Special[class] and Special[class][k] then return Special[class][k] end
	if Methods[k] then return Methods[k] end
	if SIGNALS[k] then
		d.signals[k] = d.signals[k] or signal()
		return d.signals[k]
	end
	if d.refs[k] ~= nil then return d.refs[k] end
	if k == "AbsoluteSize" then
		return roblox.Vector2.new(0, 0) -- never laid out here, like the first frame in Roblox
	elseif k == "TextBounds" then
		return roblox.Vector2.new(#d.real.Text * d.real.TextSize * 0.4, d.real.TextSize)
	elseif k == "IsPlaying" then
		return d.playing == true
	end
	if k == "Position" and d.real:IsA("BasePart") then return d.real.CFrame.Position end
	if classHas(class, k) then
		local ok, v = pcall(raw, p, k)
		return if ok then v else nil
	end
	for _, c in d.children do
		if D(c).real.Name == k then return c end
	end
	error(`{k} is not a valid member of {class} "{d.real.Name}"`, 2)
end

local function setParent(p, parent)
	local d = D(p)
	if d.destroyed and parent then error(`{d.real.Name} was destroyed; its parent is locked`, 3) end
	if d.parent then
		local list = D(d.parent).children
		table.remove(list, table.find(list, p) :: number)
	end
	d.parent = parent
	if parent then
		table.insert(D(parent).children, p)
		local up = parent
		while up do
			local s = D(up).signals.DescendantAdded
			if s then
				s:fire(p)
				for _, x in p:GetDescendants() do s:fire(x) end
			end
			up = D(up).parent
		end
	end
end
mt.__newindex = function(p, k, v)
	local d = D(p)
	if k == "Parent" then return setParent(p, v) end
	if k == "OnServerInvoke" or k == "Transform" then d.extra[k] = v return end
	local class = d.real.ClassName
	local info = classHas(class, k)
	if not info then error(`{k} is not a valid member of {class}`, 2) end
	if type(v) == "table" and proxies[v] or (v == nil and d.refs[k] ~= nil) then
		d.refs[k] = v
		if d.changed[k] then d.changed[k]:fire() end
		return
	end
	if k == "CFrame" and d.real:IsA("BasePart") then
		d.real.CFrame = v
	else
		-- Roblox accepts a number where the property is a sequence; Lune wants the exact type.
		local ok, err = pcall(function() d.real[k] = v end)
		if not ok then error(`{class}.{k} = {typeof(v)}: {err}`, 2) end
	end
	if k == "Sit" and v == false and d.seat then -- standing up empties the seat
		local s = d.seat
		d.seat = nil
		d.extra.SeatPart = nil
		s.Occupant = nil
	end
	if d.changed[k] then d.changed[k]:fire() end
end

function Methods:FindFirstChild(name, deep)
	for _, c in D(self).children do
		if D(c).real.Name == name then return c end
	end
	if deep then
		for _, c in D(self).children do
			local f = c:FindFirstChild(name, true)
			if f then return f end
		end
	end
	return nil
end
function Methods:WaitForChild(name)
	return self:FindFirstChild(name) or error(`WaitForChild: {D(self).real.Name} has no {name}, this would wait forever`, 2)
end
function Methods:FindFirstChildOfClass(class)
	for _, c in D(self).children do
		if D(c).real.ClassName == class then return c end
	end
	return nil
end
function Methods:GetChildren() return table.clone(D(self).children) end
function Methods:GetDescendants()
	local out = {}
	local function walk(p)
		for _, c in D(p).children do
			table.insert(out, c)
			walk(c)
		end
	end
	walk(self)
	return out
end
function Methods:UnequipTools() end
function Methods:IsDescendantOf(other)
	local up = D(self).parent
	while up do
		if up == other then return true end
		up = D(up).parent
	end
	return false
end
function Methods:IsA(class) return D(self).real:IsA(class) end
function Methods:Destroy()
	self:ClearAllChildren()
	setParent(self, nil)
	D(self).destroyed = true
end
function Methods:ClearAllChildren()
	for _, c in table.clone(D(self).children) do c:Destroy() end
end
function Methods:Clone()
	local d = D(self)
	local copy = wrap(d.real:Clone(), d.side)
	local c = D(copy)
	c.refs, c.attributes = table.clone(d.refs), table.clone(d.attributes)
	for _, child in d.children do child:Clone().Parent = copy end
	return copy
end
function Methods:GetAttribute(k) return D(self).attributes[k] end
function Methods:SetAttribute(k, v)
	local d = D(self)
	d.attributes[k] = v
	if d.changed["@" .. k] then d.changed["@" .. k]:fire() end
end
function Methods:GetAttributeChangedSignal(k)
	local c = D(self).changed
	c["@" .. k] = c["@" .. k] or signal()
	return c["@" .. k]
end
function Methods:HasTag(t) return D(self).real:HasTag(t) end
function Methods:GetPropertyChangedSignal(k)
	assert(classHas(D(self).real.ClassName, k), `no property {k}`)
	local c = D(self).changed
	c[k] = c[k] or signal()
	return c[k]
end
function Methods:GetFullName() return D(self).real.Name end

local V3, CF = roblox.Vector3, roblox.CFrame
local modelMethods = {}
local function pivot(m)
	local root = m:FindFirstChild("HumanoidRootPart") or m:FindFirstChildOfClass("Part")
	return if root then root.CFrame else CF.new()
end
function modelMethods:GetPivot() return pivot(self) end
function modelMethods:PivotTo(cf)
	local from = pivot(self):Inverse()
	for _, d in self:GetDescendants() do
		if d:IsA("BasePart") then d.CFrame = cf * (from * d.CFrame) end
	end
end
-- Moves the limbs to where the joints put them, the way Roblox does every frame.
function Mock.solve(m)
	for _, name in { "RootJoint", "Right Shoulder", "Left Shoulder" } do
		local j = m:FindFirstChild(name, true)
		j.Part1.CFrame = j.Part0.CFrame * j.C0 * j.Transform * j.C1:Inverse()
	end
end
-- The same for a whole body of either kind, from the root part out.
function Mock.pose(m)
	local placed, left = { [m.HumanoidRootPart] = true }, {}
	for _, d in m:GetDescendants() do
		if d:IsA("Motor6D") then table.insert(left, d) end
	end
	for _ = 1, 12 do
		for i = #left, 1, -1 do
			local j = left[i]
			if placed[j.Part0] then
				j.Part1.CFrame = j.Part0.CFrame * j.C0 * (j.Transform or roblox.CFrame.new()) * j.C1:Inverse()
				placed[j.Part1] = true
				table.remove(left, i)
			end
		end
	end
end
function modelMethods:ScaleTo(s)
	local at = pivot(self)
	for _, d in self:GetDescendants() do
		if d:IsA("BasePart") then
			local rel = at:Inverse() * d.CFrame
			d.Size = d.Size * s
			d.CFrame = at * (rel - rel.Position + rel.Position * s)
		end
	end
end
Special.Model = modelMethods
Special.WorldModel = modelMethods
Special.TextBox = { IsFocused = function() return false end }
Special.ParticleEmitter = { Emit = function(self, n) Mock.emitted = (Mock.emitted or 0) + n end }
Special.Sound = {
	Play = function(self) D(self).playing = true; Mock.played = Mock.played or {}; table.insert(Mock.played, self.Name) end,
	Stop = function(self) D(self).playing = false end,
}
Special.AudioTextToSpeech = { LoadAsync = function() task.wait(0.1) end, Play = function() Mock.spoke = true end }
-- Walks in a straight line, 16 studs a second. Mock.stuck holds everyone in place.
Special.Humanoid = { MoveTo = function(self, goal)
	local d = D(self)
	d.goal = goal
	task.spawn(function()
		local root = d.parent:FindFirstChild("HumanoidRootPart")
		while d.goal == goal do
			task.wait(1 / 30)
			local to = (goal - root.Position) * V3.new(1, 0, 1)
			if d.goal ~= goal or Mock.stuck or to.Magnitude < 0.3 then return end
			root.CFrame = root.CFrame + to.Unit * math.min(16 / 30, to.Magnitude)
		end
	end)
end }
Special.Seat = { Sit = function(self, humanoid)
	humanoid.Sit = true
	D(humanoid).seat = self
	D(humanoid).extra.SeatPart = self
	self.Occupant = humanoid
end }
Special.Animator = { LoadAnimation = function(_, a) assert(a.AnimationId ~= ""); return { Play = function() end, Looped = false } end }

local function lerp(a, b, t)
	return if type(a) == "number" then a + (b - a) * t else a:Lerp(b, t)
end

-- A blocky R6 figure, standing in for the avatars Roblox would load.
local function character(side)
	local function new(class, props, parent)
		local p = side.new(class)
		for k, v in props do p[k] = v end
		p.Parent = parent
		return p
	end
	local m = new("Model", { Name = "Character" })
	for _, x in {
		{ "HumanoidRootPart", V3.new(2, 2, 1), V3.new() }, { "Torso", V3.new(2, 2, 1), V3.new() }, { "Head", V3.new(1.2, 1.2, 1.2), V3.new(0, 1.6, 0) },
		{ "Left Arm", V3.new(1, 2, 1), V3.new(-1.5, 0, 0) }, { "Right Arm", V3.new(1, 2, 1), V3.new(1.5, 0, 0) },
		{ "Left Leg", V3.new(1, 2, 1), V3.new(-0.5, -2, 0) }, { "Right Leg", V3.new(1, 2, 1), V3.new(0.5, -2, 0) },
	} do
		new("Part", { Name = x[1], Size = x[2], CFrame = CF.new(x[3]), Transparency = if x[1] == "HumanoidRootPart" then 1 else 0 }, m)
	end
	D(new("Humanoid", {}, m)).extra.Health = 100
	-- The joints a real R6 character has, with Roblox's usual offsets.
	for _, x in {
		{ "RootJoint", "HumanoidRootPart", "HumanoidRootPart", "Torso", CF.new(0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0), CF.new(0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0) },
		{ "Right Shoulder", "Torso", "Torso", "Right Arm", CF.new(1, 0.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0), CF.new(-0.5, 0.5, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0) },
		{ "Left Shoulder", "Torso", "Torso", "Left Arm", CF.new(-1, 0.5, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0), CF.new(0.5, 0.5, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0) },
		{ "Right Hip", "Torso", "Torso", "Right Leg", CF.new(1, -1, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0), CF.new(0.5, 1, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0) },
		{ "Left Hip", "Torso", "Torso", "Left Leg", CF.new(-1, -1, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0), CF.new(-0.5, 1, 0, 0, 0, -1, 0, 1, 0, 1, 0, 0) },
		{ "Neck", "Torso", "Torso", "Head", CF.new(0, 1, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0), CF.new(0, -0.6, 0, -1, 0, 0, 0, 0, 1, 0, 1, 0) },
	} do
		local j = new("Motor6D", { Name = x[1], C0 = x[5], C1 = x[6] }, m:FindFirstChild(x[2]))
		j.Part0, j.Part1, j.Transform = m:FindFirstChild(x[3]), m:FindFirstChild(x[4]), CF.new()
	end
	return m
end

-- The same with elbows and knees, at the usual R15 sizes, wearing a hat.
local function r15(side)
	local m = side.new("Model")
	m.Name = "Character"
	local function part(name, size, at)
		local p = side.new("Part")
		p.Name, p.Size, p.CFrame = name, size, CF.new(at)
		p.Transparency = if name == "HumanoidRootPart" then 1 else 0
		p.Parent = m
		return p
	end
	part("HumanoidRootPart", V3.new(2, 2, 1), V3.new())
	part("LowerTorso", V3.new(2, 0.4, 1), V3.new(0, -0.8, 0))
	part("UpperTorso", V3.new(2, 1.6, 1), V3.new(0, 0.2, 0))
	part("Head", V3.new(1.2, 1.2, 1.2), V3.new(0, 1.6, 0))
	for s, x in { Left = -1, Right = 1 } do
		part(s .. "UpperArm", V3.new(1, 1.17, 1), V3.new(x * 1.5, 0.39, 0))
		part(s .. "LowerArm", V3.new(1, 1.05, 1), V3.new(x * 1.5, -0.3, 0))
		part(s .. "Hand", V3.new(1, 0.3, 1), V3.new(x * 1.5, -0.95, 0))
		part(s .. "UpperLeg", V3.new(1, 1.2, 1), V3.new(x * 0.5, -1.6, 0))
		part(s .. "LowerLeg", V3.new(1, 1.2, 1), V3.new(x * 0.5, -2.4, 0))
		part(s .. "Foot", V3.new(1, 0.3, 1), V3.new(x * 0.5, -2.95, 0))
	end
	D((function() local h = side.new("Humanoid") h.Parent = m return h end)()).extra.Health = 100
	local function joint(name, a, b, at)
		local j = side.new("Motor6D")
		j.Name, j.C0, j.C1 = name, CF.new(at - m[a].Position), CF.new(at - m[b].Position)
		j.Parent = m[b]
		j.Part0, j.Part1 = m[a], m[b]
	end
	joint("Root", "HumanoidRootPart", "LowerTorso", V3.new(0, -1, 0))
	joint("Waist", "LowerTorso", "UpperTorso", V3.new(0, -0.6, 0))
	joint("Neck", "UpperTorso", "Head", V3.new(0, 1, 0))
	for s, x in { Left = -1, Right = 1 } do
		joint(s .. "Shoulder", "UpperTorso", s .. "UpperArm", V3.new(x, 0.76, 0))
		joint(s .. "Elbow", s .. "UpperArm", s .. "LowerArm", V3.new(x * 1.5, 0.05, 0))
		joint(s .. "Wrist", s .. "LowerArm", s .. "Hand", V3.new(x * 1.5, -0.8, 0))
		joint(s .. "Hip", "LowerTorso", s .. "UpperLeg", V3.new(x * 0.5, -1, 0))
		joint(s .. "Knee", s .. "UpperLeg", s .. "LowerLeg", V3.new(x * 0.5, -2, 0))
		joint(s .. "Ankle", s .. "LowerLeg", s .. "Foot", V3.new(x * 0.5, -2.85, 0))
	end
	local jacket = side.new("Accessory")
	jacket.Name, jacket.AccessoryType = "Jacket", roblox.Enum.AccessoryType.Jacket
	jacket.Parent = m
	local hat = side.new("Accessory")
	hat.Name = "Hat"
	hat.Parent = m
	local handle = side.new("Part")
	handle.Name, handle.Size = "Handle", V3.new(1.5, 0.4, 1.5)
	handle.CFrame = CF.new(40, 0, 0) -- loose, like one that was never in the world: only its weld says where it goes
	handle.Parent = hat
	side.new("Camera").Parent = hat -- like some old hats
	local w = side.new("Weld")
	w.Name, w.C0, w.C1 = "AccessoryWeld", CF.new(0, -0.1, 0), CF.new(0, 0.6, 0)
	w.Parent = handle
	w.Part0, w.Part1 = handle, m.Head
	return m
end

-- ---------------------------------------------------------------- one side of the game (the server, or one client)
export type Options = { client: any?, studio: boolean?, http: any?, store: any? }
function Mock.side(place: any, options: any)
	local side: any = { players = {} }
	local function adopt(real, parent)
		local p = wrap(real, side)
		for k, v in real:GetAttributes() do D(p).attributes[k] = v end
		if parent then
			D(p).parent = parent
			table.insert(D(parent).children, p)
		end
		for _, c in real:GetChildren() do adopt(c, p) end
		return p
	end
	function side.new(class) return wrap(roblox.Instance.new(class), side) end

	local services = {}
	local game: any = { JobId = options.job or "solo", PlaceId = 1, CreatorId = options.creator or 1, CreatorType = roblox.Enum.CreatorType.User }
	function game:BindToClose(f) side.close = f end
	local function service(name, methods)
		local s = adopt(roblox.Instance.new(name), nil)
		for k, v in methods or {} do D(s).extra[k] = v end
		services[name] = s
		return s
	end
	function game:GetService(name)
		if not services[name] then
			local found = place:FindFirstChildOfClass(name)
			if found then services[name] = adopt(found, nil) else service(name) end
		end
		return services[name]
	end
	service("RunService", { IsStudio = function() return options.studio == true end, IsClient = function() return options.client ~= nil end })
	service("Players", {
		GetPlayerByUserId = function(_, id)
			for _, p in side.players do if p.UserId == id then return p end end
			return nil
		end,
		GetPlayers = function() return table.clone(side.players) end,
		GetPlayerFromCharacter = function(_, c)
			for _, p in side.players do if p.Character == c then return p end end
			return nil
		end,
		GetUserIdFromNameAsync = function(_, name) return assert(options.names and options.names[name], "no such user") end,
		GetNameFromUserIdAsync = function(_, id)
			for n, i in options.names or {} do if i == id then return n end end
			error("no such user")
		end,
		GetHumanoidDescriptionFromUserIdAsync = function() task.wait(0.4) return side.new("HumanoidDescription") end,
		CreateHumanoidModelFromDescriptionAsync = function(_, _, rig) task.wait(0.1) return if rig == roblox.Enum.HumanoidRigType.R15 then r15(side) else character(side) end,
	})
	service("HttpService", {
		JSONDecode = function(_, s) return serde.decode("json", s) end,
		JSONEncode = function(_, v) return serde.encode("json", v) end,
		GetSecret = function() if options.noSecret then error(options.noSecret, 0) end return "secret" end,
		UrlEncode = function(_, s) return (string.gsub(s, "[^%w%-_%.~]", function(c) return string.format("%%%02X", string.byte(c)) end)) end,
		RequestAsync = function(_, r)
			task.wait(0.05)
			return assert(options.http, "no network")(r)
		end,
	})
	service("PhysicsService", { -- which pairs of collision groups pass through each other
		RegisterCollisionGroup = function(_, name) side.groups = side.groups or {} side.groups[name] = {} end,
		CollisionGroupSetCollidable = function(_, a, b, yes) side.groups[a][b], side.groups[b][a] = yes, yes end,
	})
	service("TextService", { FilterStringAsync = function(_, s, id)
		assert(id, "needs a user")
		return { GetNonChatStringForBroadcastAsync = function() return (string.gsub(s, "badword", "#######")) end }
	end })
	service("DataStoreService", { GetDataStore = function()
		return {
			GetAsync = function(_, k) return if options.store.data[k] then serde.decode("json", options.store.data[k]) else nil end,
			SetAsync = function(_, k, v)
				remoteCopy(v, "save") -- data stores have the same rules about tables
				options.store.data[k] = serde.encode("json", v)
			end,
		}
	end })
	service("MemoryStoreService", { GetHashMap = function()
		local data = assert(options.memory, "no memory store")
		local function up() assert(not data.down, "memory store is down") task.wait(0.05) end
		return {
			GetAsync = function(_, k) up() return if data[k] then serde.decode("json", data[k]) else nil end,
			SetAsync = function(_, k, v)
				remoteCopy(v, "memory store")
				up()
				local text = serde.encode("json", v)
				assert(#text <= 32768, "over 32 KB")
				data[k] = text
			end,
			UpdateAsync = function(_, k, f)
				up()
				local new = f(if data[k] then serde.decode("json", data[k]) else nil)
				if new ~= nil then data[k] = serde.encode("json", new) end
				return new
			end,
			RemoveAsync = function(_, k) up() data[k] = nil end,
		}
	end })
	service("TeleportService", { TeleportAsync = function(_, _, players, how)
		side.teleports = side.teleports or {}
		for _, p in players do table.insert(side.teleports, { player = p, job = how.ServerInstanceId }) end
	end })
	service("ContentProvider", { PreloadAsync = function(_, list, done)
		assert(#list > 0)
		task.wait(0.3)
		for _, id in if done then list else {} do
			done(id, if id == "rbxassetid://404" then roblox.Enum.AssetFetchStatus.Failure else roblox.Enum.AssetFetchStatus.Success)
		end
	end })
	service("Debris", { AddItem = function(_, i, s) task.delay(s, function() if D(i).parent then i:Destroy() end end) end })
	service("TweenService", { Create = function(_, o, info, goal)
		for k in goal do assert(classHas(D(o).real.ClassName, k), `can't tween {k}`) end
		local t = {}
		function t:Play()
			local from, start = {}, Mock.time
			for k in goal do from[k] = o[k] end
			task.spawn(function()
				-- Halfway, then the end: enough to catch a bad value without simulating every frame.
				for _ = 1, 2 do
					task.wait(info.Time / 2)
					if D(o).destroyed then return end
					local a = math.min((Mock.time - start) / info.Time, 1)
					for k, v in goal do o[k] = lerp(from[k], v, a) end
				end
				for k, v in goal do o[k] = v end
			end)
		end
		return t
	end })
	local userInput = service("UserInputService")
	service("GuiService", { GetGuiInset = function() return roblox.Vector2.new(0, 58), roblox.Vector2.new() end })
	side.input = userInput
	local workspace = game:GetService("Workspace")
	D(workspace).extra.GetServerTimeNow = function() return Mock.time end
	local camera = side.new("Camera")
	D(camera).extra.ViewportSize = roblox.Vector2.new(1920, 1080)
	D(camera).extra.ScreenPointToRay = function(_, x, y)
		local v = camera.ViewportSize
		local tall = math.tan(math.rad(camera.FieldOfView) / 2)
		local at = camera.CFrame
		return { Origin = at.Position, Direction = at:VectorToWorldSpace(roblox.Vector3.new((x / v.X * 2 - 1) * tall * v.X / v.Y, (1 - y / v.Y * 2) * tall, -1).Unit) }
	end
	local resized = signal()
	D(camera).extra.GetPropertyChangedSignal = function() return resized end
	side.view = { 1920, 1080 }
	side.resize = function(x, y) -- someone on a phone, or a window being dragged
		side.view = { x, y }
		D(camera).extra.ViewportSize = roblox.Vector2.new(x, y)
		resized:fire()
	end
	D(workspace).extra.CurrentCamera = camera
	camera.Parent = workspace

	if options.client then
		local me = side.new("Player")
		D(me).extra.UserId = options.client
		local gui = side.new("PlayerGui")
		gui.Parent = me
		D(services.Players).extra.LocalPlayer = me
		side.gui = gui
		side.me = me
	end

	local loaded = {}
	local env
	local function load(script)
		local chunk = luau.load(script.Source, {
			debugName = script.Name,
			injectGlobals = true,
			environment = env(script),
		})
		return chunk
	end
	local Enum = roblox.Enum
	function env(script)
		return {
			game = game, workspace = workspace, script = script, task = task, Enum = Enum,
			Instance = { new = function(class, parent)
				local p = side.new(class)
				if parent then p.Parent = parent end
				return p
			end },
			Color3 = roblox.Color3, BrickColor = roblox.BrickColor, Vector2 = roblox.Vector2, Vector3 = V3, CFrame = CF, UDim = roblox.UDim, UDim2 = roblox.UDim2,
			Font = roblox.Font, ColorSequence = roblox.ColorSequence, NumberSequence = roblox.NumberSequence, NumberRange = roblox.NumberRange,
			NumberSequenceKeypoint = roblox.NumberSequenceKeypoint, ColorSequenceKeypoint = roblox.ColorSequenceKeypoint, Rect = roblox.Rect,
			TweenInfo = { new = function(t, style, dir) assert(type(t) == "number"); return { Time = t, Style = style, Dir = dir } end },
			Random = { new = function()
				local s = 7
				local r = {}
				function r:NextInteger(a, b) s = (s * 1103515245 + 12345) % 2147483648; return a + s % (b - a + 1) end
				function r:Shuffle(list)
					for i = #list, 2, -1 do
						local j = r:NextInteger(1, i)
						list[i], list[j] = list[j], list[i]
					end
				end
				return r
			end },
			os = { clock = function() return Mock.time end, time = function() return math.floor(Mock.time) end },
			warn = function(...)
				local t = {}
				for _, v in { ... } do table.insert(t, tostring(v)) end
				table.insert(Mock.warnings, table.concat(t, " "))
			end,
			require = function(m)
				if loaded[m] == nil then loaded[m] = { load(m)() } end
				return loaded[m][1]
			end,
		}
	end
	side.game, side.workspace = game, workspace
	side.require = function(m) return env(m).require(m) end
	side.run = function(script) task.spawn(load(script)) end
	side.wrapPlayer = function(id, name)
		local p = side.new("Player")
		D(p).extra.UserId = id
		D(p).extra.GetRankInGroupAsync = function() return options.ranks and options.ranks[id] or 0 end
		p.Name = name
		side.new("Backpack").Parent = p
		p.Character = character(side)
		p.Character.Parent = workspace
		p.Parent = services.Players
		table.insert(side.players, p)
		services.Players.PlayerAdded:fire(p)
		return p
	end
	-- Someone else's character, as this client sees it.
	side.seePlayer = function(id, name)
		local p = side.new("Player")
		D(p).extra.UserId = id
		p.Name = name
		p.Character = character(side)
		p.Character.Parent = workspace
		table.insert(side.players, p)
		return p
	end
	return side
end

return Mock
