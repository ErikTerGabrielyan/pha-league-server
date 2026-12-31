-- Runs the real server and client scripts from the built place against the stand-in in mock.luau.
local fs = require("@lune/fs")
local process = require("@lune/process")
local roblox = require("@lune/roblox")
local serde = require("@lune/serde")
local Mock = require("./mock")

local path = process.args[1] or "dist/FBL Draft Hall.rbxl"
local previews = process.args[2] -- folder for screen dumps, optional
local only = process.args[3] -- "show", "full" or "server" to run one part
local bytes = fs.readFile(path)

local passed = 0
local function check(ok: any, what: string)
	if not ok then
		error(`FAILED: {what}`, 2)
	end
	passed += 1
end

-- One server with any number of clients, joined by the two remotes.
local function world(options)
	local w: any = { clients = {} }
	local server = Mock.side(roblox.deserializePlace(bytes), options)
	w.server = server
	local shared = server.game:GetService("ReplicatedStorage"):FindFirstChild("DraftHall")
	local state, action = shared.Remotes.State, shared.Remotes.Action
	if options.config then
		options.config(server.require(shared.Config))
	end
	local function deliver(client, channel, data)
		client.game:GetService("ReplicatedStorage").DraftHall.Remotes.State.OnClientEvent:fire(channel, data)
	end
	Mock.data(state).extra.FireAllClients = function(_, channel, data)
		for _, c in w.clients do
			deliver(c, channel, Mock.remoteCopy(data, channel))
		end
		w[channel] = data
	end
	Mock.data(state).extra.FireClient = function(_, player, channel, data)
		deliver(w.clients[player], channel, Mock.remoteCopy(data, channel))
	end
	local serverScripts = server.game:GetService("ServerScriptService")
	server.run(serverScripts.DraftHall.Main)
	Mock.advance(1)
	-- Calls an action the way a client would.
	function w.act(player, name, arg)
		Mock.advance(0.2)
		local out
		Mock.task.spawn(function()
			out = table.pack(action.OnServerInvoke(player, name, arg))
		end)
		for _ = 1, 100 do
			if out then break end
			Mock.advance(0.05)
		end
		return out[1], out[2]
	end
	function w.join(id, name)
		local player = server.wrapPlayer(id, name)
		local client = Mock.side(roblox.deserializePlace(bytes), { client = id })
		w.clients[player] = client
		local cs = client.game:GetService("ReplicatedStorage").DraftHall
		-- Things the server made that Roblox would copy to the client.
		local figure = shared:FindFirstChild("Figure")
		if figure then
			figure:Clone().Parent = cs
		end
		local a = server.workspace.DraftHall:GetDescendants()
		local signs = {}
		for _, d in a do
			if d.Name == "TeamSign" then signs[d:GetAttribute("Slot")] = d:GetAttribute("Team") end
		end
		for _, d in client.workspace.DraftHall:GetDescendants() do
			if d.Name == "TeamSign" then d:SetAttribute("Team", signs[d:GetAttribute("Slot")]) end
		end
		Mock.data(cs.Remotes.Action).extra.InvokeServer = function(_, n, arg)
			Mock.task.wait(0.05)
			return action.OnServerInvoke(player, n, Mock.remoteCopy(arg, n))
		end
		client.run(cs.Client)
		Mock.advance(0.5)
		return player, client
	end
	function w.frames(n)
		for _ = 1, n or 1 do
			Mock.advance(1 / 30)
			for _, c in w.clients do
				local rs = c.game:GetService("RunService")
				rs.RenderStepped:fire(1 / 30)
				rs.PreRender:fire(1 / 30)
				rs.Heartbeat:fire(1 / 30)
			end
		end
	end
	return w
end

local function clean(what)
	if #Mock.errors > 0 or #Mock.warnings > 0 then
		error(`FAILED: {what}\n` .. table.concat(Mock.errors, "\n") .. "\nwarnings:\n" .. table.concat(Mock.warnings, "\n"), 2)
	end
end

-- ---------------------------------------------------------------- dumping screens for the previews
local function dump(client, root)
	local function node(p)
		local d = Mock.data(p)
		local r = d.real
		local o: any = { class = r.ClassName, name = r.Name, children = {} }
		local function c3(c) return { math.round(c.R * 255), math.round(c.G * 255), math.round(c.B * 255) } end
		if p:IsA("GuiObject") then
			local a, b, an = p.Position, p.Size, p.AnchorPoint
			o.pos = { a.X.Scale, a.X.Offset, a.Y.Scale, a.Y.Offset }
			o.size = { b.X.Scale, b.X.Offset, b.Y.Scale, b.Y.Offset }
			o.anchor = { an.X, an.Y }
			o.bg, o.bgT, o.z, o.clip, o.visible = c3(p.BackgroundColor3), p.BackgroundTransparency, p.ZIndex, p.ClipsDescendants, p.Visible
		end
		if p:IsA("TextLabel") or p:IsA("TextButton") or p:IsA("TextBox") then
			o.text, o.textSize, o.color, o.textT = p.Text, p.TextSize, c3(p.TextColor3), p.TextTransparency
			o.ax, o.ay = p.TextXAlignment.Name, p.TextYAlignment.Name
			o.wrap, o.fit, o.weight = p.TextWrapped, p.TextScaled, p.FontFace.Weight.Name
			o.trunc = p.TextTruncate.Name
			if p:IsA("TextBox") then o.placeholder = p.PlaceholderText end
		elseif p:IsA("ImageLabel") then
			o.image, o.scaleType, o.imageT = p.Image, p.ScaleType.Name, p.ImageTransparency
		elseif p:IsA("UIGradient") then
			o.rotation = p.Rotation
			local k, t = p.Color.Keypoints, p.Transparency.Keypoints
			o.from, o.to, o.fromT, o.toT = c3(k[1].Value), c3(k[#k].Value), t[1].Value, t[#t].Value
		elseif p:IsA("UICorner") then
			o.radius = p.CornerRadius.Offset
		elseif p:IsA("UIScale") then
			o.scale = p.Scale
		elseif p:IsA("ScrollingFrame") then
			o.scroll = true
		elseif p:IsA("ViewportFrame") then
			local fig = p:FindFirstChildOfClass("WorldModel")
			o.kit = r.Name
			o.team = p:GetAttribute("Team")
			o.has = fig ~= nil
		elseif p:IsA("SurfaceGui") then
			o.canvas = { p.CanvasSize.X, p.CanvasSize.Y }
			o.adornee = if p.Adornee then p.Adornee.Name else nil
			o.slot = if p.Adornee then p.Adornee:GetAttribute("Slot") else nil
		end
		for _, c in d.children do
			table.insert(o.children, node(c))
		end
		return o
	end
	return node(root)
end
local function snap(client, name)
	if previews then
		fs.writeFile(`{previews}/{name}.json`, serde.encode("json", dump(client, client.gui)))
	end
end
local function texts(root)
	local out = {}
	for _, d in root:GetDescendants() do
		if d:IsA("TextLabel") or d:IsA("TextButton") then table.insert(out, d.Text) end
	end
	return table.concat(out, "\n")
end
local function press(root, text)
	for _, d in root:GetDescendants() do
		if d:IsA("TextButton") and d.Text == text then
			d.Activated:fire()
			return true
		end
	end
	error(`no button "{text}"`, 2)
end

-- ================================================================ the show, start to finish
local ERIK, OWNER, FAN = 26400141, 207975668, 5
if not only or only == "show" then
local store = { data = {} }
local w = world({ store = store, names = { NewGuy = 777 } })
clean("server starts")
check(#w.prospects > 20, "the board has players")
local erik, ec = w.join(ERIK, "GoatedErik")
local owner, oc = w.join(OWNER, "Voccid")
local fan, fc = w.join(FAN, "Fan")
w.frames(3)
clean("clients start")
local main = ec.gui.DraftScreenMain
check(texts(main):find("FBL DRAFT"), "title screen")
check(ec.gui.DraftHud:FindFirstChild("Panel"), "the admin has a panel")
check(not fc.gui.DraftHud.Panel.Visible, "a fan sees no panel")
snap(ec, "title")

check(not w.act(fan, "start"), "a fan can't start the draft")
check(not w.act(owner, "start"), "an owner can't start the draft")
check(not w.act(fan, "set", { key = "title", value = "HACKED" }), "a fan can't change the screen")
check(w.act(erik, "addProspect", "NewGuy"), "add a player by name")
check(not w.act(erik, "addProspect", "NoSuchPerson"), "unknown names are refused")
check(w.act(erik, "setStars", { id = "777", stars = 3 }), "rate a player")
check(w.act(erik, "set", { key = "title", value = "badword DRAFT" }) and w.screen.title == "####### DRAFT", "typed text is filtered")
check(w.act(erik, "set", { key = "title", value = "FBL DRAFT" }), "set the title")
check(not w.act(erik, "set", { key = "main", value = "nonsense" }), "unknown scenes are refused")
check(not w.act(erik, "set", { key = "brightness2", value = 1 }), "unknown settings are refused")

check(w.act(erik, "start"), "start")
w.frames(40)
clean("clock scene")
check(w.screen.main == "clock" and texts(main):find("WINNIPEG"), "Winnipeg is on the clock")
snap(ec, "clock")
check(oc.gui.DraftHud.Panel.Visible, "the owner on the clock gets the pick panel")
check(not w.act(fan, "pick", { id = w.prospects[1].id }), "a fan can't pick")
local first = w.prospects[1]
check(w.act(owner, "pick", { id = first.id }), "the owner picks")
w.frames(10)
check(w.draft.pickIn and #w.draft.picks == 0, "the pick is in but not out")
for k, v in w.draft do
	check(v ~= first.name and v ~= first.id, `nothing leaks the name ({k})`)
end
check(texts(main):find("THE PICK IS IN"), "suspense screen")
snap(ec, "pickin")
for _ = 1, 6 do w.frames(30) end
clean("reveal")
check(#w.draft.picks == 1 and w.draft.picks[1].team == "WPG", "Winnipeg has the player")
check(w.screen.main == "pick" and texts(main):find(string.upper(first.name), 1, true) or texts(main):find(first.name, 1, true), "the pick card shows the name")
check((Mock.emitted or 0) > 0, "confetti went off")
check(w.server.workspace.DraftHall:FindFirstChild("DraftedPlayer", true), "the avatar is on stage")
snap(ec, "pick")
for _ = 1, 14 do w.frames(30) end
check(w.screen.main == "clock" and w.draft.current == 2, "back to the clock for pick 2")
check(not w.act(owner, "pick", { id = w.prospects[1].id }), "the same owner can't pick for the next team")

-- Everything on the panel's buttons.
for _, s in { "order", "board", "available", "team", "message", "image", "off", "title", "clock" } do
	check(w.act(erik, "set", { key = "main", value = s }), `scene {s}`)
	w.frames(30)
	clean(`scene {s}`)
	snap(ec, "scene-" .. s)
end
for _, s in { "queue", "recent", "best", "roster", "off" } do
	check(w.act(erik, "set", { key = "left", value = s }) and w.act(erik, "set", { key = "right", value = s }), `side {s}`)
	w.frames(30)
	clean(`side {s}`)
	snap(ec, "side-" .. s)
end
w.act(erik, "set", { key = "left", value = "queue" })
w.act(erik, "set", { key = "right", value = "best" })
-- A named veteran on the spotlight scene.
local vet
for _, p in w.prospects do
	if (p.awards or 0) > 0 and (not vet or p.pts > vet.pts) then vet = p end
end
check(vet, "someone on the board has awards")
check(w.act(erik, "spotlight", vet.id), "spotlight")
w.frames(60)
clean("spotlight")
snap(ec, "player")
local panel = ec.gui.DraftHud.Panel
for _, tab in { "Players", "Screen", "Order", "Draft" } do
	press(panel, tab)
	w.frames(2)
	panel.Visible = true
	snap(ec, "panel-" .. string.lower(tab))
end
clean("panel tabs")

check(w.act(erik, "pause") and w.draft.phase == "paused", "pause")
check(w.act(erik, "start") and w.draft.phase == "live", "resume")
check(w.act(erik, "undo") and #w.draft.picks == 0 and w.draft.current == 1, "undo puts Winnipeg back up")
check(w.act(erik, "pick", { id = first.id }), "the player can be picked again")
check(w.act(erik, "takeBack") and not w.draft.pickIn, "a hidden pick can be taken back")
Mock.advance(8)
check(#w.draft.picks == 0, "a taken back pick never comes out")

end

if not only or only == "full" then
local store = { data = {} }
local w = world({ store = store })
local erik, ec = w.join(ERIK, "GoatedErik")
check(w.act(erik, "start"), "start")
w.frames(2)
-- The clock running out, then the whole draft, over the cap and all.
Mock.advance(100)
check(w.draft.current == 1 and #w.draft.picks == 0, "with \"wait\" the team stays up at 0:00")
check(w.act(erik, "tradeSlot", { overall = 2, team = "TOR" }) and w.draft.slots[2].team == "TOR", "trade a pick")
check(w.act(erik, "skip") and w.draft.current == 2, "skip")
check(w.act(erik, "goTo", 1) and w.draft.current == 1, "come back to a skipped pick")

local total = #w.draft.slots
for n = 1, total do
	local p = w.prospects[1]
	local ok, why = w.act(erik, "pick", { id = p.id, override = true })
	check(ok, `pick {n}: {why}`)
	Mock.advance(6.5)
	if n == 12 then
		w.frames(20)
		w.act(erik, "set", { key = "main", value = "board" })
		w.frames(30)
		snap(ec, "board")
		w.act(erik, "set", { key = "main", value = "clock" })
	end
end
check(w.draft.phase == "done" and #w.draft.picks == total, "the draft finishes")
w.frames(5)
for _ = 1, 15 do w.frames(30) end
clean("full draft")
check(w.screen.main == "board", "it ends on the board")
snap(ec, "done")
local seen = {}
for _, p in w.draft.picks do
	check(not seen[p.id], "nobody is drafted twice")
	seen[p.id] = true
end

-- A server restart mid-draft.
check(w.act(erik, "undo"), "undo the last pick")
Mock.advance(10)
local before = #w.draft.picks
local w2 = world({ store = store })
local erik2 = w2.join(ERIK, "GoatedErik")
check(#w2.draft.picks == before and w2.draft.phase == "paused", "a new server picks up where the last one stopped, paused")
check(not w2.act(erik2, "reset", "nope") and w2.act(erik2, "reset", "RESET") and #w2.draft.picks == 0, "reset")
clean("restart")

end

if not only or only == "server" then
-- Connected to a league server that drops out for a while.
local calls, down, taken = {}, false, false
local w3 = world({
	store = { data = {} },
	config = function(c)
		c.Backend.Enabled = true
		c.Backend.RefreshSeconds = 1000
	end,
	http = function(r)
		check(tostring(r.Headers["X-FBL-Game-Key"]) == "secret", "the key goes in the header")
		if down then
			error("ConnectFail")
		end
		table.insert(calls, r)
		if r.Url:find("/v1/draft/profile") then
			return { Success = false, StatusCode = 404, Body = "{}" }
		elseif r.Method == "GET" then
			return { Success = true, StatusCode = 200, Body = serde.encode("json", {
				season = { cap = 25 }, prospects = { { id = "9001", name = "Rookie", stars = 4 } },
				teams = { { id = "WPG", name = "Winnipeg Snowpiercers", color = "#0C3D7D", color2 = "#00A6FF", ownerId = "42", players = { { id = "42", name = "NewOwner", role = "OWN" } } } },
			}) }
		elseif taken then
			return { Success = false, StatusCode = 409, Body = serde.encode("json", { message = "Already on a team." }) }
		end
		return { Success = true, StatusCode = 200, Body = "{\"ok\":true}" }
	end,
})
Mock.advance(2)
local erik3 = w3.join(ERIK, "GoatedErik")
local newOwner = w3.join(42, "NewOwner")
clean("league server")
check(w3.draft.league.online and #w3.rosters.WPG.players == 1, "rosters come from the league server")
check(w3.act(erik3, "start") and w3.act(newOwner, "pick", { id = "9001" }), "the league's owner can pick")
Mock.advance(8)
local sent = calls[#calls]
check(sent.Url:find("/v1/draft/pick$") and w3.draft.picks[1].sync == "saved", "the pick is saved to the league server")
local body = serde.decode("json", sent.Body)
check(body.playerId == "9001" and body.teamId == "WPG" and body.overall == 1 and body.user == "42", "with the right details")
down = true
check(w3.act(erik3, "pick", { id = w3.prospects[1].id }), "a pick while the server is down")
Mock.advance(8)
check(#w3.draft.picks == 2 and w3.draft.picks[2].sync == "waiting", "the show goes on, the pick waits")
down = false
Mock.advance(70)
check(w3.draft.picks[2].sync == "saved", "it's sent once the server is back")
taken = true
w3.act(erik3, "pick", { id = w3.prospects[1].id })
Mock.advance(8)
check(w3.draft.picks[3].sync == "failed" and w3.draft.picks[3].syncMessage == "Already on a team.", "a refusal is shown to admins")
check(not w3.act(erik3, "reset", "RESET"), "saved picks can't be wiped by a reset")
clean("league server picks")

end

print(`{passed} checks passed`)
