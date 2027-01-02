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
	local w: any = { clients = {}, sent = {} }
	local server = Mock.side(roblox.deserializePlace(bytes), options)
	w.server = server
	local shared = server.game:GetService("ReplicatedStorage"):FindFirstChild("DraftHall")
	local state, action = shared.Remotes.State, shared.Remotes.Action
	server.require(shared.Config).Doors.Enabled = options.doors == true -- its own part below; everywhere else anyone may be inside
	if options.config then
		options.config(server.require(shared.Config))
	end
	for _, t in server.require(shared.Teams) do
		if t.Code == "TOR" then t.Home, t.Away = nil, nil end -- every team in the league has a jersey picture, so one goes without here
		if t.Code == "PHX" and not process.env.REAL_LOGOS then t.Logo = "404" end -- a picture Roblox won't show
		if t.Code == "KYO" and not process.env.REAL_LOGOS then t.Logo = "900002" end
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
		local copy = Mock.remoteCopy(data, channel)
		w.sent[player] = w.sent[player] or {}
		w.sent[player][channel] = copy
		if w.clients[player] then deliver(w.clients[player], channel, copy) end
	end
	local hand = shared.Remotes.Hand
	w.hands = 0
	Mock.data(hand).extra.FireAllClients = function(_, x, y)
		w.hands += 1
		for _, c in w.clients do
			c.game:GetService("ReplicatedStorage").DraftHall.Remotes.Hand.OnClientEvent:fire(x, y)
		end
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
		for _ = 1, 200 do
			if out then break end
			Mock.advance(0.05)
		end
		if not out then error(`{name} never answered: {table.concat(Mock.errors, " | ")}`, 2) end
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
		Mock.data(cs.Remotes.Action).extra.InvokeServer = function(_, n, arg)
			Mock.task.wait(0.05)
			if n == "hello" and w.loseHello then w.loseHello = nil error("lost") end
			return action.OnServerInvoke(player, n, Mock.remoteCopy(arg, n))
		end
		Mock.data(cs.Remotes.Hand).extra.FireServer = function(_, x, y)
			hand.OnServerEvent:fire(player, x, y)
		end
		client.run(cs.Client)
		Mock.advance(0.5)
		return player, client
	end
	function w.frames(n)
		for _ = 1, n or 1 do
			Mock.advance(1 / 30)
			for _, c in w.clients do
				-- The posed avatars the server leaves for the screens.
				local cs = c.game:GetService("ReplicatedStorage").DraftHall
				for _, slot in { "HeroPick", "HeroPlayer" } do
					local now, seen = shared:FindFirstChild(slot), cs:FindFirstChild(slot)
					if seen and (not now or now:GetAttribute("Hero") ~= seen:GetAttribute("Hero")) then seen:Destroy() seen = nil end
					if now and not seen then
						local copy = now:Clone()
						for _, d in copy:GetDescendants() do if d:IsA("Camera") then d:Destroy() end end -- Roblox doesn't send these
						copy.Parent = cs
					end
				end
				local rs = c.game:GetService("RunService")
				rs.PreSimulation:fire(1 / 30)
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
			o.turn = p.Rotation
		end
		if p:IsA("TextLabel") or p:IsA("TextButton") or p:IsA("TextBox") then
			o.text, o.textSize, o.color, o.textT = p.Text, p.TextSize, c3(p.TextColor3), p.TextTransparency
			o.ax, o.ay = p.TextXAlignment.Name, p.TextYAlignment.Name
			o.wrap, o.fit, o.weight = p.TextWrapped, p.TextScaled, p.FontFace.Weight.Name
			o.trunc = p.TextTruncate.Name
			o.body = p.FontFace.Family:find("RobotoCondensed") ~= nil
			o.italic = p.FontFace.Style.Name == "Italic"
			if p:IsA("TextBox") then o.placeholder = p.PlaceholderText end
		elseif p:IsA("ImageLabel") then
			o.image, o.scaleType, o.imageT = p.Image, p.ScaleType.Name, p.ImageTransparency
			if p.ImageRectSize.X > 0 then o.rect = { p.ImageRectOffset.X, p.ImageRectOffset.Y, p.ImageRectSize.X, p.ImageRectSize.Y } end
		elseif p:IsA("UIGradient") then
			o.rotation = p.Rotation
			local k, t = p.Color.Keypoints, p.Transparency.Keypoints
			o.from, o.to, o.fromT, o.toT = c3(k[1].Value), c3(k[#k].Value), t[1].Value, t[#t].Value
			if #t == 4 then -- cut off at the middle
				o.cut = true
			end
		elseif p:IsA("UICorner") then
			o.radius = p.CornerRadius.Offset + p.CornerRadius.Scale * 4000 -- half a side or more is a circle
		elseif p:IsA("UIStroke") then
			o.stroke, o.thick = c3(p.Color), p.Thickness
			o.strokeT = p.Transparency
		elseif p:IsA("UIScale") then
			o.scale = p.Scale
		elseif p:IsA("ScrollingFrame") then
			o.scroll = true
		elseif p:IsA("ViewportFrame") then
			local fig = p:FindFirstChildOfClass("WorldModel")
			o.kit = r.Name
			o.team = p:GetAttribute("Team")
			o.has = fig ~= nil
			if r.Name == "Hero" and fig and p.CurrentCamera then
				local at = fig:FindFirstChildOfClass("Model").HumanoidRootPart.CFrame
				o.camera, o.fov, o.parts = { at:ToObjectSpace(p.CurrentCamera.CFrame):GetComponents() }, p.CurrentCamera.FieldOfView, {}
				for _, d in fig:GetDescendants() do
					if d:IsA("BasePart") and d.Transparency < 1 then table.insert(o.parts, { n = d.Name, s = { d.Size.X, d.Size.Y, d.Size.Z }, m = { at:ToObjectSpace(d.CFrame):GetComponents() } }) end
				end
			end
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
		local out = dump(client, client.gui)
		out.view = client.view
		fs.writeFile(`{previews}/{name}.json`, serde.encode("json", out))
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
local ERIK, OWNER, FAN = 26400141, 314982376, 5
local function listed(p) -- "team / role" in the player list
	return `{p.Team and p.Team.Name} / {p.leaderstats.Role.Value}`
end

if not only or only == "show" then
local store = { data = {} }
local function order(c)
	c.Draft.Order = { "NOR", "EDM", "PHX", "PHI", "KYO", "TOR" }
end
local w = world({ store = store, names = { NewGuy = 777 }, config = order })
clean("server starts")
do -- each award once, oldest season first, with the league server's own names for seasons
	local won = w.server.require(w.server.game:GetService("ReplicatedStorage").DraftHall.Trophies).won({
		awards = { { s = 31, award = "Most Valuable Player" }, { s = 4, award = "Most Valuable Player" }, { s = 9, award = "Golden Boot" } },
		titles = { { s = 23 } }, finalsMvp = { 23 }, allStar = 3, hof = "6", rows = { { s = 31, label = "S1" } },
	})
	local says = {}
	for _, t in won do table.insert(says, `{t.n} {t.short} {t.note or table.concat(t.seasons, " ")}`) end
	check(table.concat(says, "/") == "1 Champion S23/2 MVP S4 S1/1 Finals MVP S23/1 Hall of Fame Class 6/3 All-Star /1 Golden Boot S9", "trophies: " .. table.concat(says, "/"))
end
check(#w.prospects > 20, "the board has players")
do -- every team's text can be read
	local shared = w.server.game:GetService("ReplicatedStorage").DraftHall
	local Util = w.server.require(shared.Util)
	for _, t in w.server.require(shared.Teams) do
		check(Util.luma(Util.bright(t)) >= 0.32, `{t.Code} reads on the dark panels`)
		check(math.abs(Util.luma(Util.onTeam(t)) - Util.luma(Util.block(t))) >= 0.2, `{t.Code} reads on its own color`)
	end
end
local erik, ec = w.join(ERIK, "GoatedErik")
local owner, oc = w.join(OWNER, "JT2416")
local fan, fc = w.join(FAN, "Fan")
w.frames(3)
clean("clients start")
local main = ec.gui.DraftScreenMain
check(texts(main):find("FBL DRAFT"), "title screen")
check(ec.gui.DraftHud:FindFirstChild("Panel"), "the admin has a panel")
check(not fc.gui.DraftHud:FindFirstChild("Panel"), "a fan has no panel")
check(not fc.gui.DraftHud.DraftRoom.Visible and not oc.gui.DraftHud.DraftRoom.Visible, "nobody's draft room is open yet")
local room = oc.gui.DraftHud.DraftRoom

snap(ec, "title")

check(not w.act(fan, "start"), "a fan can't start the draft")
check(not w.act(owner, "start"), "an owner can't start the draft")
do -- quick clicks all count, a flood doesn't
	local invoke = w.server.game:GetService("ReplicatedStorage").DraftHall.Remotes.Action.OnServerInvoke
	local good, slow = 0, 0
	for i = 1, 30 do
		local ok, why = invoke(erik, "set", { key = "effects", value = i % 2 == 0 })
		if ok then good += 1 elseif why == "Too fast. Try again." then slow += 1 end
	end
	check(good >= 6 and slow >= 15, `quick clicks ({good}, {slow})`)
	Mock.advance(1.5)
	check(w.act(erik, "set", { key = "effects", value = true }), "and it passes")
end
check(not w.act(fan, "set", { key = "title", value = "HACKED" }), "a fan can't change the screen")
check(w.act(erik, "addProspect", "NewGuy"), "add a player by name")
check(not w.act(erik, "addProspect", "NoSuchPerson"), "unknown names are refused")
check(w.act(erik, "setStars", { id = "777", stars = 3 }), "rate a player")
check(w.act(erik, "set", { key = "title", value = "badword DRAFT" }) and w.screen.title == "####### DRAFT", "typed text is filtered")
check(w.act(erik, "set", { key = "title", value = "FBL DRAFT" }), "set the title")
check(not w.act(erik, "set", { key = "main", value = "nonsense" }), "unknown scenes are refused")
check(not w.act(erik, "set", { key = "brightness2", value = 1 }), "unknown settings are refused")

-- The lottery: six teams, six balls.
do
	local hall, theirs = w.server.workspace.DraftHall, fc.workspace.DraftHall
	local function lot() return w.draft.lottery end
	-- What Roblox would copy to each client.
	local function bowls()
		for _, c in w.clients do
			local h = c.workspace.DraftHall
			if hall:FindFirstChild("LotterySet") and not h:FindFirstChild("LotterySet") then
				c.game:GetService("ReplicatedStorage").DraftHall.LotterySet:Clone().Parent = h
			elseif not hall:FindFirstChild("LotterySet") and h:FindFirstChild("LotterySet") then
				h.LotterySet:Destroy()
			end
		end
	end
	local function untilStep(name)
		for _ = 1, 4000 do
			if lot().step == name then return end
			w.frames(1)
		end
		error(`the lottery never got to {name}`, 2)
	end
	local panel = ec.gui.DraftHud.Panel
	-- What the crowd's client has on the stage, for the 3D preview.
	local function stage(name, who)
		if not previews then return end
		local out = {}
		for _, root in { ec.workspace.LotteryShow, ec.workspace.DraftHall.LotterySet, who } do
			for _, d in root:GetDescendants() do
				if d:IsA("BasePart") then
					local c, z = d.Color, d.Size
					table.insert(out, { n = d.Name, s = { z.X, z.Y, z.Z }, m = { d.CFrame:GetComponents() }, c = { c.R, c.G, c.B }, neon = d.Material.Name == "Neon",
						t = d.Transparency, cyl = d.Shape.Name == "Cylinder", ball = d.Shape.Name == "Ball", mat = d.Material.Name, slot = d:GetAttribute("Slot"), live = true })
				end
			end
		end
		fs.writeFile(`{previews}/{name}-stage.json`, serde.encode("json", out))
	end
	press(panel, "Lottery")
	w.frames(2)
	check(texts(panel):find("16.7%%"), "six teams, equal odds")
	panel.Visible = true
	snap(ec, "lottery-odds")
	local images, letters = {}, {}
	for _, d in panel:GetDescendants() do
		if d:IsA("ImageLabel") then images[d.Image] = true end
		if d:IsA("TextLabel") then letters[d.Text] = true end
	end
	if not process.env.REAL_LOGOS then
		check(images["rbxassetid://900002"] and not letters.KYO, "a team with a logo shows it")
		check(letters.PHX and not images["rbxassetid://404"], "a logo that won't load leaves the letters")
	end
	check(not w.act(owner, "lotteryBalls", { team = "NOR", balls = 5 }), "an owner can't touch the odds")
	check(w.act(erik, "lotteryBalls", { team = "NOR", balls = 3 }) and w.draft.lotteryBalls.NOR == 3, "more balls for a team")
	w.frames(2)
	check(texts(panel):find("37.5%%"), "the panel shows the new odds")
	check(w.act(erik, "lotteryBalls", { team = "NOR", balls = 99 }) and w.draft.lotteryBalls.NOR == 10, "ten balls at most")
	check(not w.act(erik, "lotteryBalls", { team = "NOPE", balls = 2 }) and not w.act(erik, "lotteryBalls", { team = "NOR", balls = "x" }), "only real teams and numbers")
	check(w.act(erik, "lotteryBalls", { team = "NOR", balls = 3 }), "three balls for Northern")
	check(not w.act(erik, "lotteryChoose", FAN), "nobody draws before the bowl is out")
	check(not w.act(owner, "lotteryStart") and w.act(erik, "lotteryStart"), "the bowl comes out")
	bowls()
	w.frames(3)
	local seals = 0
	for _, g in fc.gui:GetChildren() do
		if g.Name == "DraftSign" and g.Adornee.Name == "LeagueSeal" then seals += 1 end
	end
	check(hall:FindFirstChild("LotterySet") and lot().step == "wait" and #lot().balls == 8 and w.screen.main == "lottery", "eight balls and nobody chosen")
	check(not hall:FindFirstChild("PodiumBase", true), "the podium makes way for the bowl")
	check(not w.act(erik, "start") and not w.act(erik, "shuffle") and not w.act(erik, "lotteryEven"), "nothing moves while it runs")
	check(not w.act(owner, "lotteryChoose", FAN) and not w.act(erik, "lotteryChoose", 123), "admins choose, from who's here")
	local show = fc.workspace.LotteryShow
	check(#show:GetChildren() == 8, "the crowd sees eight balls")

	-- The fan is picked out of the crowd.
	fc.me.Character = nil
	local seen = ec.seePlayer(FAN, "Fan")
	ec.seePlayer(OWNER, "JT2416")
	local before = fan.Character:GetPivot().Position
	check(w.act(erik, "lotteryChoose", FAN), "the fan is chosen")
	Mock.advance(0.5)
	seen.Character:PivotTo(fan.Character:GetPivot())
	w.frames(3)
	local stand, root = hall.LotterySet.Stand, fan.Character.HumanoidRootPart
	check(root.Anchored and math.abs(root.Position.Y - 3 - stand.Position.Y - stand.Size.Y / 2) < 0.01 and root.CFrame.LookVector.Z > 0.99, "they stand at the bowl, facing the crowd")
	local mine = fc.gui.DraftHud:FindFirstChild("LotteryHands")
	check(mine and not ec.gui.DraftHud:FindFirstChild("LotteryHands") and not oc.gui.DraftHud:FindFirstChild("LotteryHands"), "only the fan gets the minigame")
	check(fc.workspace.CurrentCamera.CameraType.Name == "Scriptable" and ec.workspace.CurrentCamera.CameraType.Name ~= "Scriptable", "only the fan's camera moves")
	snap(fc, "lottery-ready")
	check(not w.act(owner, "lotteryEyes") and not w.act(erik, "lotteryGrab", 1) and not w.act(fan, "lotteryGrab", 1), "nobody else can draw, and not before their eyes close")
	Mock.advance(0.3)
	press(mine, "Close your eyes")
	w.frames(40)
	check(lot().step == "reach" and mine.Dark.Visible, "eyes closed")
	check(texts(main):find("FAN IS REACHING IN"), "the big screen says who's reaching")

	-- They feel around until they touch a ball; the crowd sees the hand.
	local dark = mine.Dark
	local Vector2 = require("@lune/roblox").Vector2
	local function onTheBall() return texts(mine):find("got hold of one") end
	local found = false
	for k = 1, 400 do
		local dish = dark:FindFirstChildOfClass("Frame"):FindFirstChildOfClass("Frame")
		local a, r = k * 0.35, 40 + (k * 3) % 170
		Mock.data(dish).extra.AbsoluteSize, Mock.data(dish).extra.AbsolutePosition = Vector2.new(440, 440), Vector2.new(740, 320)
		dark.InputChanged:fire({ UserInputType = roblox.Enum.UserInputType.MouseMovement, Position = roblox.Vector3.new(960 + math.cos(a) * r, 540 + math.sin(a) * r, 0) })
		w.frames(1)
		if k > 12 and onTheBall() then
			found = true
			break
		end
	end
	check(found and w.hands > 3, "the hand finds a ball, and the crowd sees it move")
	Mock.solve(seen.Character)
	w.frames(1)
	Mock.solve(seen.Character)
	local arm = seen.Character["Right Arm"].CFrame
	local tip = (arm * roblox.CFrame.new(0, -1, 0)).Position
	local bowl = theirs.LotterySet.Bowl
	local flat = math.sqrt((tip.X - bowl.Position.X) ^ 2 + (tip.Z - bowl.Position.Z) ^ 2)
	check(flat < 2.4 and tip.Y < bowl.Position.Y + 2, `their hand is inside the glass ({flat}, {tip.Y - bowl.Position.Y})`)
	check(ec.workspace.LotteryShow:FindFirstChild("Blindfold"), "the crowd sees that they can't look")
	snap(fc, "lottery-reach")
	snap(ec, "crowd-reach")
	stage("crowd-reach", seen.Character)
	for _, c in w.clients do -- nobody can read a ball early
		check(not texts(c.gui.DraftScreenMain):find("GOES TO"), "no team on the screen yet")
	end
	check(lot().team == nil and #lot().shown == 0, "the server hasn't told anyone")
	dark.Activated:fire()
	untilStep("lift")
	check(lot().ball and #lot().balls == 7 and lot().team == nil, "a ball comes out, still closed")
	w.frames(6)
	untilStep("open")
	w.frames(76)
	local roll = ec.workspace.LotteryShow:FindFirstChild("Roll")
	check(roll and roll.Size.X > 1.5 and lot().team == nil, "it opens, and a long roll of paper comes out")
	Mock.solve(seen.Character)
	w.frames(1)
	Mock.solve(seen.Character)
	snap(ec, "crowd-open")
	stage("crowd-open", seen.Character)
	untilStep("unroll")
	w.frames(39)
	do
		local sheet = ec.workspace.LotteryShow:FindFirstChild("Banner")
		local gui = ec.gui:FindFirstChild("LotteryBanner")
		check(sheet and sheet.Size.X > 2 and sheet.Size.X < 9 and math.abs(gui.CanvasSize.X / 120 - sheet.Size.X) < 0.02, "it's stretched out bit by bit, and the picture isn't squeezed")
		check(#lot().shown == 0 and not texts(main):find(string.upper(w.rosters[lot().team].team.Nick) .. ".*GOES TO") and texts(main):find("PICK 1 GOES TO..."), "the screens keep the secret until it's up")
		Mock.solve(seen.Character) w.frames(1) Mock.solve(seen.Character)
		snap(ec, "crowd-unroll")
		stage("crowd-unroll", seen.Character)
	end
	untilStep("show")
	w.frames(50)
	local first = lot().shown[1]
	check(first and first.place == 1 and lot().team == first.team and ec.workspace.LotteryShow:FindFirstChild("Banner"), "the banner goes up with the first pick")
	local voice = ec.game:GetService("SoundService"):FindFirstChild("LotteryVoice")
	check(voice and voice.Speech.Text:find("With the first pick") and voice:FindFirstChild("Wire") and voice.Wire.TargetInstance and Mock.spoke, "it's read out loud")
	check(texts(main):find("THE FIRST PICK GOES TO") and texts(ec.gui:FindFirstChild("LotteryBanner")):find("PICK"), "the screen and the banner say so")
	local nick = string.upper(w.rosters[first.team].team.Nick)
	check(texts(main):find(nick, 1, true) and main:FindFirstChild("LotteryBannerArt", true) and texts(ec.gui:FindFirstChild("LotteryBanner")):find(nick, 1, true), "with the same banner on both")
	check(math.abs(ec.workspace.LotteryShow.Banner.Size.X - 10.8) < 0.01 and not ec.workspace.LotteryShow:FindFirstChild("Half"), "all the way out, and the ball is gone")
	do -- the side screen and the tablets show what's drawn, never the order from before
		local side = texts(ec.gui:FindFirstChild("DraftScreenLeft"))
		local _, waiting = side:gsub("Still to come", "")
		check(side:find("DRAFT ORDER") and waiting == 5 and side:find(string.upper(w.rosters[first.team].team.Nick), 1, true) and not side:find("Round 1"), "the left screen follows the lottery")
		local _, bowlful = texts(ec.gui):gsub("Still in the bowl", "")
		check(bowlful > 0 and texts(ec.gui):find("From the lottery"), "and so do the tablets")
	end
	do -- the person holding it, on a phone held upright
		fc.resize(390, 844)
		w.frames(60)
		local camera, sheet = fc.workspace.CurrentCamera, fc.workspace.LotteryShow.Banner
		for _, s in { -1, 1 } do
			for _, v in { -1, 1 } do
				local at = camera.CFrame:PointToObjectSpace((sheet.CFrame * roblox.CFrame.new(s * sheet.Size.X / 2, v * sheet.Size.Y / 2, 0)).Position)
				local tall = math.tan(math.rad(camera.FieldOfView) / 2) * -at.Z
				check(at.Z < 0 and math.abs(at.X) < tall * 390 / 844 and math.abs(at.Y) < tall, "every corner of the banner is on a phone's screen")
			end
		end
		fc.resize(1920, 1080)
	end
	Mock.solve(seen.Character)
	check((seen.Character["Left Arm"].CFrame * roblox.CFrame.new(0, -1, 0)).Position.Y > seen.Character.Head.Position.Y, "both hands are up")
	stage("lottery", seen.Character)
	check(#lot().balls == (if first.team == "NOR" then 5 else 7), "a drawn team's other balls come out")
	snap(ec, "lottery")
	clean("the first ball")

	-- Someone else takes the second ball.
	check(w.act(erik, "lotteryChoose", OWNER) and lot().nextPicker == "JT2416" and lot().picker.name == "Fan", "the next person waits for this ball")
	untilStep("ready")
	Mock.advance(0.3)
	w.frames(2)
	check(lot().picker.name == "JT2416" and not fan.Character.HumanoidRootPart.Anchored, "they swap")
	check((fan.Character:GetPivot().Position - before).Magnitude < 2, "the fan is back where they were")
	check(not fc.gui.DraftHud:FindFirstChild("LotteryHands") and oc.gui.DraftHud:FindFirstChild("LotteryHands"), "and so does the minigame")
	check(fc.workspace.CurrentCamera.CameraType.Name == "Custom", "the fan has their camera back")
	snap(ec, "lottery-between")
	press(panel, "Lottery")
	w.frames(35)
	check(texts(panel):find("JT2416 is drawing") and texts(panel):find("Drawing"), "the panel says who's up")
	snap(ec, "lottery-panel")
	panel.Visible = false
	check(w.act(owner, "lotteryPass") and lot().step == "wait" and lot().picker == nil, "they can pass")
	check(w.act(erik, "lotteryChoose", OWNER), "and be asked again")
	untilStep("lift") -- too slow: their eyes close and a ball is taken for them
	check(#lot().shown == 1, "nobody can stall it")
	untilStep("show")
	check(lot().shown[2].place == 2, "the second pick")

	-- They leave, and the rest is drawn by itself.
	untilStep("reach")
	w.server.game:GetService("Players").PlayerRemoving:fire(owner)
	check(lot().step == "wait" and lot().picker == nil, "leaving hands the ball back")
	check(w.act(erik, "lotteryAuto"), "draw the rest")
	untilStep("done")
	w.frames(3)
	check(#lot().shown == 6 and #lot().balls == 0 and texts(main):find("THE ORDER IS SET"), "every team has a place")
	local once = {}
	for _, s in lot().shown do
		check(w.draft.order[s.place] == s.team and not once[s.team], "the draft uses what the banners showed")
		once[s.team] = true
	end
	snap(ec, "lottery-done")
	stage("lottery-done", seen.Character)
	clean("lottery")

	-- Again, from the last pick up, then put away halfway.
	check(w.act(erik, "lotteryEven") and w.act(erik, "lotteryFirst", true) and w.act(erik, "lotteryStart"), "a second go")
	w.act(erik, "lotteryAuto")
	untilStep("unroll")
	w.frames(45)
	do -- someone who comes in halfway sees what everyone else sees
		local late = w.clients[w.join(556, "Late")]
		bowls()
		w.frames(2)
		local theirs, ours = late.workspace.LotteryShow:FindFirstChild("Banner"), ec.workspace.LotteryShow.Banner
		check(theirs and math.abs(theirs.Size.X - ours.Size.X) < 0.01 and (theirs.Position - ours.Position).Magnitude < 0.01, "joining halfway shows the same moment")
	end
	untilStep("show")
	check(lot().shown[1].place == 6, "the first ball can be the last pick")
	check(w.act(erik, "lotteryStop") and lot() == nil and w.screen.main == "order", "put away")
	bowls()
	w.frames(3)

	-- Anyone can be picked, so the paper has to clear the bowl for every kind of body.
	check(w.act(erik, "lotteryStart"), "once more")
	bowls()
	local V3, CF, Rig = roblox.Vector3, roblox.CFrame, roblox.Enum.HumanoidRigType
	press(ec.gui.DraftHud.Bar, "Watch the bowl")
	local usual, usualSeen = fan.Character, seen.Character
	for _, shape in {
		{ name = "R6", rig = Rig.R6, size = 1, head = 1 }, { name = "R15", rig = Rig.R15, size = 1, head = 1 }, { name = "small", rig = Rig.R15, size = 0.5, head = 1 },
		{ name = "tall", rig = Rig.R15, size = 1.5, head = 1 }, { name = "big head", rig = Rig.R15, size = 0.8, head = 2.2 },
	} do
		for _, x in { { fan, w.server }, { seen, ec } } do
			local m
			Mock.task.spawn(function() m = x[2].game:GetService("Players"):CreateHumanoidModelFromDescriptionAsync(nil, shape.rig) end)
			Mock.advance(0.3)
			for _, d in m:GetDescendants() do
				if d:IsA("BasePart") then
					d.Size *= if d.Name == "Head" then shape.size * shape.head else shape.size
				elseif d:IsA("Motor6D") then
					d.Transform = CF.new()
					d.C0 = CF.new(d.C0.Position * shape.size) * d.C0.Rotation
					d.C1 = CF.new(d.C1.Position * (if d.Name == "Neck" then shape.size * shape.head else shape.size)) * d.C1.Rotation
				end
			end
			local human = m:FindFirstChildOfClass("Humanoid")
			human.RigType, human.HipHeight = shape.rig, 2 * shape.size
			x[1].Character.Parent = nil
			m.Parent = x[2].workspace
			x[1].Character = m
		end
		check(w.act(erik, "lotteryChoose", FAN), `{shape.name}: chosen`)
		untilStep("ready")
		Mock.advance(0.3)
		local root, spot = fan.Character.HumanoidRootPart, hall.LotterySet.Stand
		seen.Character.HumanoidRootPart.CFrame = root.CFrame
		local box = hall.LotterySet:FindFirstChild("StandBox")
		check((box ~= nil) == (shape.size < 1), `{shape.name}: a box to stand on only if they need it`)
		local feet = root.Position.Y - (if shape.rig == Rig.R6 then 3 else 3 * shape.size)
		local top = if box then box.Position.Y + box.Size.Y / 2 else spot.Position.Y + spot.Size.Y / 2
		check(math.abs(feet - top) < 0.01, `{shape.name}: and their feet are on it ({feet - top})`)
		if box then
			local shown = box:Clone()
			shown.Parent = ec.workspace.DraftHall.LotterySet
		end
		check(w.act(fan, "lotteryEyes"), "eyes closed")
		w.frames(30)
		check(w.act(fan, "lotteryGrab", lot().balls[1]), "a ball")
		untilStep("open")
		local middle = ec.workspace.DraftHall.LotterySet.Bowl.Position
		local edge, lowest, widest, hands = middle.Y + 1.58 + 0.16, math.huge, 0, 0
		local wide, held = false, false
		for _ = 1, 400 do
			w.frames(1)
			if lot().step == "down" then break end
			if (lot().step == "unroll" or lot().step == "show") and not ec.workspace.LotteryShow:FindFirstChild("Banner") then continue end
			for _, d in ec.workspace.LotteryShow:GetChildren() do
				if not d:IsA("BasePart") then continue end
				local paper = d.Name == "Banner" and lot().step ~= "ready" and (d.Position - middle).Magnitude < 9
				local near = math.abs(d.Position.X - middle.X) < 9 and math.abs(d.Position.Z - middle.Z) < 6
				if paper or near and d.Transparency < 1 and (d.Name == "BannerCurl" or d.Name == "Roll") then
					local half = V3.new(math.abs(d.CFrame.RightVector.Y) * d.Size.X + math.abs(d.CFrame.UpVector.Y) * d.Size.Y + math.abs(d.CFrame.LookVector.Y) * d.Size.Z, 0, 0).X / 2
					lowest = math.min(lowest, d.Position.Y - half - edge)
				elseif (d.Name == "Half" or d.Name == "Ribbon") and d.Transparency < 1 and d.Position.Y < edge and d.Position.Y > middle.Y - 1.6 then
					-- What they let go of falls past the glass, not through it.
					check(math.sqrt((d.Position.X - middle.X) ^ 2 + (d.Position.Z - middle.Z) ^ 2) > 2.4, `{shape.name}: the {d.Name} falls clear of the bowl`)
				end
			end
			local p = w.server.workspace:GetServerTimeNow() - lot().at
			if lot().step == "unroll" and not wide and p > 1.9 then
				wide = true
				for _ = 1, 4 do
					Mock.pose(seen.Character)
					w.frames(1)
				end
				Mock.pose(seen.Character)
				stage(`body-{shape.name}-unroll`, seen.Character)
				snap(ec, `body-{shape.name}-unroll`)
			elseif lot().step == "show" and not held and p > 0.5 then
				held = true
				for _ = 1, 5 do -- each joint follows the one before it
					Mock.pose(seen.Character)
					w.frames(1)
				end
				Mock.pose(seen.Character)
				stage(`body-{shape.name}-show`, seen.Character)
				snap(ec, `body-{shape.name}-show`)
				local sheet
				for _, d in ec.workspace.LotteryShow:GetChildren() do -- not the ones already on their stands
					if d.Name == "Banner" and (not sheet or d.Position.Z > sheet.Position.Z) then sheet = d end
				end
				local r6 = seen.Character:FindFirstChild("Right Arm")
				local hand = if r6 then (r6.CFrame * CF.new(0, -1, 0)).Position else seen.Character.RightHand.Position
				hands = sheet.Position.Y - 1.5 - hand.Y
				w.frames(40)
				local camera = ec.workspace.CurrentCamera
				for _, x in { -0.5, 0.5 } do
					for _, y in { -0.5, 0.5 } do
						local at = camera.CFrame:PointToObjectSpace((sheet.CFrame * CF.new(x * sheet.Size.X, y * 3, 0)).Position)
						local tall = math.tan(math.rad(camera.FieldOfView) / 2) * -at.Z
						check(at.Z < 0 and math.abs(at.Y) < tall and math.abs(at.X) < tall * 16 / 9, `{shape.name}: the close-up shows the whole banner`)
					end
				end
				check(math.abs(hands) < 0.75 and sheet.Position.Z - hand.Z < 1.2 and sheet.Position.Z > hand.Z + (if r6 then r6.Size.Z else seen.Character.RightHand.Size.Z) * 0.3, `{shape.name}: the hands are at its bottom edge ({hands}, {hand.Z - sheet.Position.Z}, arm {ec.require(ec.game:GetService("ReplicatedStorage").DraftHall.Pose).build(seen.Character).arm})`)
				local head = seen.Character.Head
				check(sheet.Position.Y - 1.5 > head.Position.Y or sheet.Position.Z - head.Position.Z > head.Size.Z / 2 + 0.1, `{shape.name}: over or in front of the head, never through it`)
			end
		end
		check(wide and held and lowest > 0.25, `{shape.name}: the paper stays over the rim the whole time ({lowest})`)
		clean(shape.name)
		untilStep("ready")
		check(w.act(fan, "lotteryPass") and not hall.LotterySet:FindFirstChild("StandBox"), `{shape.name}: the box goes with them`)
		if box then
			ec.workspace.DraftHall.LotterySet.StandBox:Destroy()
		end
	end
	press(ec.gui.DraftHud.Bar, "Watch the bowl")
	fan.Character.Parent, seen.Character.Parent = nil, nil
	fan.Character, seen.Character = usual, usualSeen
	usual.Parent, usualSeen.Parent = w.server.workspace, ec.workspace

	-- The Screens button: all of them at once, or one up close, without anything in the way of the lottery or the draft.
	do
		local camera, hud = oc.workspace.CurrentCamera, oc.gui.DraftHud
		local function shows(part) -- how much of the picture is left around it, in pixels: left and right, top, bottom
			local v, tall = camera.ViewportSize, math.tan(math.rad(camera.FieldOfView) / 2)
			local side, top, bottom = math.huge, math.huge, math.huge
			for _, x in { -0.5, 0.5 } do
				for _, y in { -0.5, 0.5 } do
					local at = camera.CFrame:PointToObjectSpace((part.CFrame * CF.new(part.Size.X * x, part.Size.Y * y, 0)).Position)
					local px, py = at.X / -at.Z / (tall * v.X / v.Y), at.Y / -at.Z / tall
					side = math.min(side, (1 - math.abs(px)) * v.X / 2)
					top, bottom = math.min(top, (1 - py) * v.Y / 2), math.min(bottom, (1 + py) * v.Y / 2)
				end
			end
			return side, top, bottom
		end
		local all = oc.workspace.DraftHall.Screens
		local was = camera.FieldOfView
		press(hud.Bar, "Screens")
		for _, size in { { 1920, 1080 }, { 844, 390 }, { 1024, 768 } } do
			oc.resize(size[1], size[2])
			w.frames(20)
			check(camera.CameraType.Name == "Scriptable", "the camera is on the screens")
			check(camera.CFrame.Position.Z <= 52 + 2.5 * camera.CFrame.Position.Y + 0.1, `{size[1]}: and above the rising seats`)
			for _, name in { "FarLeft", "Left", "Main", "Right", "FarRight" } do
				local side, top, bottom = shows(all[name])
				check(side > 0 and top >= 49 and bottom >= 103, `{size[1]}: the whole {name} screen is in the picture, clear of the buttons ({side}, {top}, {bottom})`)
			end
		end
		do -- a phone that keeps the buttons further from its edge
			oc.resize(844, 390)
			local row = hud.ScreenView.Picks
			Mock.data(row).extra.AbsoluteSize, Mock.data(row).extra.AbsolutePosition = Vector2.new(820, 40), Vector2.new(12, 195)
			press(row, "Main")
			w.frames(20)
			local _, top, bottom = shows(all.Main)
			check(top >= 49 and 390 - bottom < 195 + 58, `the whole main screen still sits above them ({top}, {bottom})`)
			Mock.data(row).extra.AbsoluteSize, Mock.data(row).extra.AbsolutePosition = nil, nil
			w.act(erik, "set", { key = "title", value = "FBL DRAFT" })
			oc.require(oc.game:GetService("ReplicatedStorage").DraftHall.Effects).toast(hud, "A test", roblox.Color3.new())
			w.frames(20)
			local up = false
			for _, t in hud:GetChildren() do up = up or t.Name == "Toast" and t.Position.Y.Offset <= -94 end
			check(up, "and an announcement doesn't cover the names")
			press(row, "All screens")
			oc.resize(1024, 768)
			w.frames(20)
		end
		local still = camera.CFrame
		w.frames(30)
		check((camera.CFrame.Position - still.Position).Magnitude < 0.001, "and it holds still")
		for _, x in { { "Main", "Main" }, { "Far left", "FarLeft" }, { "Right", "Right" } } do
			press(hud.ScreenView.Picks, x[1])
			w.frames(20)
			local side, top, bottom = shows(all[x[2]])
			check(side > 0 and top >= 49 and bottom >= 103 and math.min(side, top - 50, bottom - 104) < 25 and camera.CFrame.LookVector:Dot(all[x[2]].CFrame.LookVector) > 0.999, `{x[1]} fills the picture, straight on ({side}, {top}, {bottom})`)
		end
		local tap = function(x, y) hud.ScreenView.Activated:fire({ Position = V3.new(x, y, 0) }) w.frames(20) end
		tap(500, 300)
		check(hud.ScreenView.Picks.All.BackgroundColor3 ~= hud.ScreenView.Picks.Main.BackgroundColor3 and select(1, shows(all.FarLeft)) > 0, "a tap goes back to all of them")
		tap(512, 340)
		check((camera.CFrame.Position - all.Main.Position).Magnitude < 200 and math.abs(camera.CFrame.Position.X) < 0.1, "and a tap on one zooms in")
		oc.resize(390, 844)
		press(hud.ScreenView.Picks, "All screens")
		w.frames(20)
		check(camera.CFrame.Position.Z < 201 and select(1, shows(all.Main)) > 0, "a phone held upright stays inside the building and still shows the main one")
		oc.resize(1920, 1080)
		camera.CameraType = roblox.Enum.CameraType.Custom -- what Roblox does after a respawn
		w.frames(1)
		check(camera.CameraType.Name == "Scriptable", "a respawn doesn't end it")
		press(hud.Bar, "Watch the bowl")
		w.frames(3)
		check(not hud:FindFirstChild("ScreenView") and camera.CameraType.Name == "Scriptable", "watching the bowl takes over")
		press(hud.Bar, "Screens")
		w.frames(20)
		check(hud:FindFirstChild("ScreenView") and select(1, shows(all.FarLeft)) > 0, "and the other way round")
		check(w.act(erik, "lotteryChoose", OWNER), "called up to the bowl")
		w.frames(5)
		check(not hud:FindFirstChild("ScreenView") and hud:FindFirstChild("LotteryHands"), "being picked for the lottery closes it")
		press(hud.Bar, "Screens")
		w.frames(2)
		check(not hud:FindFirstChild("ScreenView"), "and it stays shut until they're done")
		check(w.act(owner, "lotteryPass"), "pass")
		w.frames(5)
		check(camera.CameraType.Name == "Custom", "then their camera is their own again")
		press(hud.Bar, "Screens")
		w.frames(5)
		local wasBody, newBody = oc.me.Character, oc.new("Model") -- a respawn in the meantime
		local human = oc.new("Humanoid")
		human.Parent = newBody
		oc.me.Character = newBody
		press(hud.Bar, "Back to the hall")
		w.frames(2)
		check(camera.CameraSubject == human, "the camera goes back to the character they have now")
		oc.me.Character = wasBody
		check(not hud:FindFirstChild("ScreenView") and camera.CameraType.Name == "Custom" and camera.FieldOfView == was, "and the button goes back to their character")
	end
	check(w.act(erik, "lotteryStop"), "put away again")
	bowls()
	w.frames(3)
	w.act(erik, "lotteryFirst", false)
	local after = 0
	for _, g in fc.gui:GetChildren() do
		if g.Name == "DraftSign" and g.Adornee.Name == "LeagueSeal" then after += 1 end
	end
	check(after == seals - 1, "its sign goes with it")
	check(not hall:FindFirstChild("LotterySet") and not ec.workspace:FindFirstChild("LotteryShow") and not ec.gui:FindFirstChild("LotteryBanner"), "nothing is left behind")
	check(hall:FindFirstChild("PodiumBase", true), "and the podium is back")
	press(panel, "Draft")
	clean("lottery put away")
	do -- every team's banner, longest names included
		local draw = ec.require(ec.game:GetService("ReplicatedStorage").DraftHall.LotteryBanner).draw
		local gui = ec.new("ScreenGui")
		gui.Name, gui.Parent = "AllBanners", ec.gui
		for i, t in ec.require(ec.game:GetService("ReplicatedStorage").DraftHall.Teams) do
			draw(gui, 10 + (i - 1) % 4 * 475, 6 + (i - 1) // 4 * 94, 86, t, i)
		end
		snap(ec, "all-banners")
		gui:Destroy()
		clean("every banner")
	end
end
while w.draft.order[1] ~= "NOR" do w.act(erik, "moveTeam", { team = "NOR", by = -1 }) end
while w.draft.order[2] ~= "EDM" do w.act(erik, "moveTeam", { team = "EDM", by = -1 }) end

check(w.act(erik, "start"), "start")
w.frames(40)
clean("clock scene")
check(w.screen.main == "clock" and texts(main):find("NORTHERN"), "Northern is on the clock")
snap(ec, "clock")
check(room.Visible and texts(room):find("YOU'RE ON THE CLOCK"), "the draft room opens for the owner on the clock")
check(not fc.gui.DraftHud.DraftRoom.Visible, "and for nobody else")
check(not w.act(fan, "pick", { id = w.prospects[1].id }), "a fan can't pick")
local first = w.prospects[1]
w.frames(20)
check(texts(room):find("ACCOLADES") and texts(room):find("Hall of Fame"), "the owner sees the best player's history")
snap(oc, "room")
press(oc.gui.DraftHud.Bar, "Screens")
w.frames(20)
check(room.Visible and room.ZIndex > oc.gui.DraftHud.ScreenView.ZIndex and oc.workspace.CurrentCamera.CameraType.Name == "Scriptable", "the draft room stays in front of the screen view")
press(room, "DRAFT PLAYER")
w.frames(2)
snap(oc, "room-confirm")
check(#w.draft.picks == 0 and not w.draft.pickIn, "one press doesn't make a pick")
local home = owner.Character.HumanoidRootPart
check(w.act(owner, "section"), "the owner sits at their desk")
Mock.advance(0.5)
local desk = owner.Character.Humanoid.SeatPart
local before = home.Position
local base = w.server.workspace.DraftHall:FindFirstChild("PodiumBase", true)
check(desk and (before - base.Position).Magnitude > 20, "away from the podium")
check(math.abs(base.Position.X) < 0.1, "which is at the center of the stage")
-- Nobody walks through it: 2.7 to each side, 1.9 front and back, plus half a body.
local twice = false
local through = false
local function watch(frames)
	for _ = 1, frames do
		w.frames(1)
		local off = home.Position - base.Position
		local stage = w.server.workspace.DraftHall
		local big = stage:FindFirstChild("DraftedPlayer", true)
		twice = twice or (stage:FindFirstChild("StandIn") ~= nil and big ~= nil)
		through = through or (math.abs(off.X) < 3.5 and math.abs(off.Z) < 2.4)
	end
end
press(room, "YES, DRAFT THEM") -- with the screen view still open
press(oc.gui.DraftHud.Bar, "Back to the hall")
w.frames(4)
w.frames(10)
check(owner:GetAttribute("DraftPhoto"), "their draft room stays shut until the photo is done, even with the next pick")
check(w.draft.pickIn and #w.draft.picks == 0, "the pick is in but not out")
for k, v in w.draft do
	check(v ~= first.name and v ~= first.id, `nothing leaks the name ({k})`)
end
check(texts(main):find("THE PICK IS IN"), "suspense screen")
check(home.Position.Z < -35.5 and home.Position.X > -30 and not owner.Character.Humanoid.Sit, "the owner is on their way up the steps")
check(not room.Visible, "and their draft room is out of the way")
snap(ec, "pickin")
check(not w.server.game:GetService("ReplicatedStorage").DraftHall:FindFirstChild("HeroPick"), "nobody can peek at the avatar before the name is out")
watch(126)
check(w.draft.pickIn and (home.Position - base.Position).Magnitude < 7 and home.Position.Z < base.Position.Z and home.CFrame.LookVector.Z > 0.99, "the owner is behind the podium before the name is out")
for _ = 1, 3 do watch(30) end
clean("reveal")
check(#w.draft.picks == 1 and w.draft.picks[1].team == "NOR", "Northern has the player")
check(w.screen.main == "pick" and texts(main):find(string.upper(first.name), 1, true) or texts(main):find(first.name, 1, true), "the pick card shows the name")
check((Mock.emitted or 0) > 0, "confetti went off")
check(w.server.workspace.DraftHall:FindFirstChild("DraftedPlayer", true), "the avatar is on stage")
watch(75) -- the numbers finish counting up
check(not twice, "the drafted player is never on stage twice")
check(not through, "the owner walks around the podium, not through it")
check(math.abs(home.Position.X) < 5 and home.Position.Z < -52 and home.CFrame.LookVector.Z > 0.99, "the owner is at center stage")
check(w.server.workspace.DraftHall:GetAttribute("JerseyBy") == OWNER and w.server.workspace.DraftHall:GetAttribute("JerseyTeam") == "NOR", "with their team's jersey")
local double = w.server.workspace.DraftHall:FindFirstChild("StandIn")
check(double and w.server.workspace.DraftHall:GetAttribute("JerseyWith") == 0 and math.abs(double.HumanoidRootPart.Position.X + home.Position.X) < 1 and home.Anchored, "the player's avatar holds the other side, and nobody moves")
local hero = main:FindFirstChild("Hero", true)
check(hero and hero.ImageTransparency == 0 and hero.CurrentCamera and hero:FindFirstChildOfClass("WorldModel"):FindFirstChildOfClass("Model"):FindFirstChild("Shirt"), "the player is on the big screen in 3D, in the team's jersey")
local wears = hero:FindFirstChildOfClass("WorldModel"):FindFirstChildOfClass("Model")
check(wears:FindFirstChild("Hat") and not wears:FindFirstChild("Jacket"), "with their hat, but no jacket over the jersey")
snap(ec, "pick")
w.frames(30)
check(not w.server.workspace.DraftHall:FindFirstChild("DraftedPlayer", true), "and the big avatar made way")
for _ = 1, 13 do w.frames(30) end
check(w.screen.main == "clock" and w.draft.current == 2, "back to the clock for pick 2")
check(not w.server.workspace.DraftHall:FindFirstChild("StandIn"), "the player's avatar left the stage with the owner")
check(owner:GetAttribute("DraftPhoto") == nil, "and the draft room may open again")
check((home.Position - before).Magnitude < 1 and owner.Character.Humanoid.SeatPart == desk, "the owner is back in their seat")
check(not room.Visible, "the draft room closes after the pick")
check(w.draft.picks[1].byName == "JT2416" and w.draft.picks[1].stat:find("SAVES"), "the pick knows who made it and the player's career")
check(not w.act(owner, "pick", { id = w.prospects[1].id }), "the same owner can't pick for the next team")
do -- who goes up, without spending a pick
	local podium = w.server.require(w.server.game:GetService("ServerScriptService").DraftHall.Podium)
	local function runs(ownerHere, coaches)
		return function(p, coachesToo) return (ownerHere and p == erik) or (coachesToo and table.find(coaches, p) ~= nil) end
	end
	check(podium.choose(fan, runs(true, { owner, fan })) == erik, "the owner first")
	check(podium.choose(fan, runs(false, { owner, fan })) == fan and podium.choose(erik, runs(false, { owner })) == owner, "then the coach who picked, then any coach")
	check(podium.choose(erik, runs(false, {})) == nil, "or nobody")
	local function near() return (home.Position - base.Position).Magnitude < 6 end
	check(w.server.workspace.DraftHall:GetAttribute("JerseyBy") == nil, "the jersey is put away")
	w.act(erik, "goTo", 1)
	check(w.act(erik, "undo", 1) and w.act(erik, "goTo", 1), "undo the pick")
	check(w.act(erik, "pick", { id = first.id, override = true }), "an admin picks for them")
	Mock.advance(4.5)
	check(near(), "the owner still goes up")
	check(w.act(erik, "takeBack"), "take it back")
	Mock.advance(0.5)
	check(not near() and owner.Character.Humanoid.SeatPart == desk, "and they're seated again")
	check(w.act(erik, "set", { key = "ownerOnStage", value = false }), "switch it off")
	check(w.act(erik, "pick", { id = first.id, override = true }), "pick again")
	Mock.advance(0.5)
	check(not near(), "they stay in their seat")
	check(w.act(erik, "takeBack") and w.act(erik, "set", { key = "ownerOnStage", value = true }), "switch it back on")
	check(w.act(erik, "pick", { id = first.id, override = true }), "and again")
	Mock.advance(0.5)
	Mock.stuck = true
	Mock.advance(3.5)
	check(near(), "someone who can't walk is put at the podium")
	Mock.stuck = false
	Mock.advance(8)
	home.CFrame = home.CFrame + (before + roblox.Vector3.new(40, 0, 30) - home.Position) -- they walk off on their own
	local strolled = home.Position
	for _ = 1, 21 do w.frames(30) end
	check((home.Position - strolled).Magnitude < 1, "someone who already left isn't dragged back")
	check(w.act(owner, "section") and w.screen.main == "clock" and w.draft.current == 2, "back to pick 2")
	w.frames(5)
	clean("owner on stage")
end

do -- the poses, on both kinds of body
	local scripts = w.server.game:GetService("ServerScriptService").DraftHall
	local stance, players = w.server.require(scripts.Stance), w.server.game:GetService("Players")
	local out = {}
	for _, rig in { "R15", "R6" } do
		for n = 1, stance.count do
			local body
			Mock.task.spawn(function() body = players:CreateHumanoidModelFromDescriptionAsync(nil, roblox.Enum.HumanoidRigType[rig]) end)
			Mock.advance(0.3)
			local root, arm = body.HumanoidRootPart, if rig == "R6" then "Right Arm" else "RightUpperArm"
			local shoulder = if rig == "R6" then roblox.CFrame.new(0, 0.5, 0) else roblox.CFrame.new(0, 0.37, 0)
			local feet = stance.strike(body, n)
			check(feet > 2.7 and feet < 3.3, `{rig} pose {n} stands on its feet ({feet})`)
			check(math.abs((body[arm].CFrame * shoulder).Position.Y - (if rig == "R6" then 0.5 else 0.76)) < 0.02, `{rig} pose {n} keeps its arms in their sockets`)
			for _, p in body:GetChildren() do
				if p:IsA("BasePart") and p ~= root then
					local weld = p:FindFirstChild("Pose")
					check(weld and weld.Part0 == root and not p:FindFirstChildOfClass("Motor6D") and (p.Position - root.Position).Magnitude < 5, `{rig} pose {n}: {p.Name} is solid`)
				end
			end
			if rig == "R15" then
				check((body.Hat.Handle.Position - body.Head.Position).Magnitude < 0.8, "the hat stays on")
			end
			for _, p in body:GetDescendants() do
				if p:IsA("BasePart") and p.Transparency < 1 then
					table.insert(out, { rig = rig, pose = n, n = p.Name, s = { p.Size.X, p.Size.Y, p.Size.Z }, m = { p.CFrame:GetComponents() } })
				end
			end
		end
	end
	if previews then fs.writeFile(`{previews}/poses.json`, serde.encode("json", out)) end
	local seen = {}
	for id = 1000, 1100 do seen[stance.of(tostring(id))] = true end
	check(#seen == stance.count, "every pose gets used")
end

do -- the jersey, as the crowd sees it: a team with a shirt picture, and one without
	local h, seen = ec.workspace.DraftHall, nil
	for _, p in ec.game:GetService("Players"):GetPlayers() do if p.UserId == OWNER then seen = p end end
	for _, code in { "NOR", "TOR" } do
		seen.Character:PivotTo(roblox.CFrame.new(-3, 8.25, -57.5) * roblox.CFrame.Angles(0, math.pi, 0))
		local double = ec.workspace.DraftHall:FindFirstChild("StandIn") or seen.Character:Clone()
		if code == "NOR" then -- two people hold this one
			seen.Character:PivotTo(roblox.CFrame.new(-2.9, 8.25, -57.5) * roblox.CFrame.Angles(0, math.pi, 0))
			double.Name = "StandIn"
			double.Parent = h
			for _, j in double:GetDescendants() do
				if j:IsA("Motor6D") then j.Part0, j.Part1, j.Transform = double[j.Part0.Name], double[j.Part1.Name], roblox.CFrame.new() end
			end
			double:PivotTo(roblox.CFrame.new(2.9, 8.25, -57.5) * roblox.CFrame.Angles(0, math.pi, 0))
		end
		h:SetAttribute("JerseyWith", if code == "NOR" then 0 else nil)
		h:SetAttribute("JerseyTeam", code) h:SetAttribute("JerseyAt", Mock.time) h:SetAttribute("JerseyBy", OWNER)
		w.frames(30)
		Mock.solve(seen.Character)
		if code == "NOR" then Mock.solve(double) end
		local held = ec.workspace:FindFirstChild("HeldJersey")
		local front = ec.gui:FindFirstChild("HeldJerseyFront")
		check(held and front and (code == "NOR") == (front:FindFirstChildOfClass("ImageLabel") ~= nil), `{code} has a jersey to hold up`)
		local sleeves = 0
		for _, g in ec.gui:GetChildren() do if g.Name == "HeldJerseySleeve" then sleeves += 1 end end
		check(sleeves == (if code == "NOR" then 2 else 0), "with its sleeves")
		check(held.PhotoLight.CFrame.LookVector.Z < -0.9, "lit from the front")
		local grip = (seen.Character["Left Arm"].CFrame * roblox.CFrame.new(0, -1, 0)).Position
		check(held.Torso.Position.Z > seen.Character.Torso.Position.Z + 1 and grip.Z > seen.Character.Torso.Position.Z + 1, "held out in front, toward the crowd")
		if code == "NOR" then
			local other = (double["Right Arm"].CFrame * roblox.CFrame.new(0, -1, 0)).Position
			check(math.abs(grip.X + 1.25) < 0.4 and math.abs(other.X - 1.25) < 0.4, `each has a corner ({grip.X}, {other.X})`)
		end
		snap(ec, "jersey-" .. code)
		if previews then
			local out = {}
			for _, root in { held, seen.Character, if code == "NOR" then double else nil } do
				for _, d in root:GetDescendants() do
					if d:IsA("BasePart") and d.Transparency < 1 then
						local c, z = d.Color, d.Size
						if root == held then local b = held:FindFirstChildOfClass("BodyColors") c = if d.Name == "Torso" then b.TorsoColor3 else b.LeftArmColor3 end
						table.insert(out, { n = if root == held and d.Name == "Torso" then "Jersey" else d.Name, s = { z.X, z.Y, z.Z }, m = { d.CFrame:GetComponents() }, c = { c.R, c.G, c.B }, t = 0, mat = "SmoothPlastic", live = true })
					end
				end
			end
			fs.writeFile(`{previews}/jersey-{code}-stage.json`, serde.encode("json", out))
		end
	end
	h:SetAttribute("JerseyBy", nil)
	w.frames(2)
	h.StandIn:Destroy()
	check(not ec.workspace:FindFirstChild("HeldJersey") and not ec.gui:FindFirstChild("HeldJerseyFront") and not ec.gui:FindFirstChild("HeldJerseySleeve"), "and it goes away")
	clean("jersey")
end

-- Scouting: search, save a list, watch it change as players go.
press(fc.gui.DraftHud, "Scouting")
w.frames(3)
local fanRoom = fc.gui.DraftHud.DraftRoom
check(fanRoom.Visible and texts(fanRoom):find("SCOUTING"), "anyone can scout")
check(not texts(fanRoom):find("DRAFT PLAYER"), "but a fan has no pick button")
local a, b = w.prospects[1], w.prospects[2]
press(fc.gui.DraftHud, "Scouting")
press(oc.gui.DraftHud, "Scouting")
w.frames(3)
press(room, "All")
press(room, "☆")
press(room, "☆")
w.frames(3)
press(room, "My list")
w.frames(3)
check(texts(room):find(a.name, 1, true) and texts(room):find(b.name, 1, true), "saved players are on the list")
check(select(2, texts(room):gsub("★\n", "")) >= 2, "and starred")
press(room, "▲")
w.frames(60)
local box
for _, d in room:GetDescendants() do
	if d:IsA("TextBox") then box = d end
end
press(room, "All")
box.Text = string.sub(b.name, 1, 5)
w.frames(2)
check(texts(room):find(b.name, 1, true), "search finds a player")
box.Text = ""
press(room, "My list")
snap(oc, "room-list")
check(w.act(erik, "pick", { id = a.id, override = true }), "someone on the list is picked by another team")
Mock.advance(6)
w.frames(3)
check(texts(room):find("Drafted 2nd by the Elders"), "the list says who took them")
snap(oc, "room-taken")
press(oc.gui.DraftHud, "Scouting")
-- The list survives leaving, and nobody else gets it.
Mock.advance(10)
local kept, list = w.act(owner, "list")
check(kept and #list == 2 and list[1].id == b.id, "the list is kept in their order")
check(#select(2, w.act(fan, "list")) == 0, "lists are private")
check(store.data["fbl-draft-1/list/" .. OWNER], "the list is saved")
check(w.act(fan, "saveList", { { id = "1", name = "<made up>" }, "junk" }) and #select(2, w.act(fan, "list")) == 0, "made-up names are thrown away")
Mock.advance(20)
check(w.act(erik, "undo") and w.draft.current == 2, "back to pick 2")
w.frames(3)

-- Sections: seats, jerseys and the newly drafted player.
local hallModel = w.server.workspace.DraftHall
check(w.draft.sections[1] == "NOR", "Northern has a section")
local section = hallModel.Sections.Section1
for _, which in { "Home", "Away" } do
	local hung = section["Jersey" .. which]:FindFirstChildOfClass("Model")
	check(hung and hung.Torso:FindFirstChild("HeldJerseyFront") and hung.Head.Transparency == 1, `the {which} jersey hangs next to the sign`)
	local off = section.Card.CFrame:PointToObjectSpace(hung.Torso.Position)
	check(math.abs(off.X) < 9 and math.abs(off.Z) < 0.1, "right beside it")
end
check(not w.act(fan, "section"), "a fan has no section")
check(w.act(fan, "crowd"), "but can take a seat in the rows")
local taken = fan.Character.Humanoid.SeatPart
check(taken and taken.Parent.Name == "Seats" and math.abs(taken.Position.X) < 60 and taken.CFrame.LookVector.Z < -0.9, "near the middle, facing the stage")
local where = taken.CFrame
check(w.act(fan, "crowd") and taken.CFrame == where and fan.Character.Humanoid.SeatPart, "moving to another seat leaves the first one where it was")
local eyes, me = fc.workspace.CurrentCamera, Mock.data(fc.game:GetService("Players").LocalPlayer).extra
me.Character = fan.Character
eyes.CameraType, eyes.CFrame = roblox.Enum.CameraType.Custom, roblox.CFrame.new(0, 60, 200) * roblox.CFrame.Angles(0, math.pi, 0)
fc.game:GetService("Players").LocalPlayer.CharacterAdded:fire(fan.Character)
Mock.advance(0.1)
press(fc.gui, "Take a seat")
Mock.advance(2)
w.frames(2)
check(eyes.CFrame.LookVector.Z < -0.9, "the camera turns to the stage")
check(eyes.CameraType == roblox.Enum.CameraType.Custom, "and goes back to following them")
check(fan.Character.Humanoid.CameraOffset.Y == 4, "and looks over the rows behind")
me.Character = nil
check(not ec.gui.DraftScreenFarLeft:FindFirstChild("nothing") and texts(ec.gui.DraftScreenFarRight):find("LATEST PICKS") and texts(ec.gui.DraftScreenFarLeft):find("STAR CAP"), "the two far screens have views of their own")
check(w.act(erik, "set", { key = "farleft", value = "callers" }) and w.screen.farleft == "callers", "which the host can change")
check(w.act(erik, "set", { key = "farleft", value = "roster" }), "and change back")

-- Upstairs: everyone in the Hall of Fame, as a statue.
local statues = {}
for _, d in hallModel.HallOfFame:GetChildren() do
	if d.Name == "Statue" then
		table.insert(statues, d)
	end
end
check(#statues == 24, `all 24 members have a statue (found {#statues})`)
local plates = {}
for _, d in hallModel.HallOfFame:GetChildren() do
	if d.Name == "FamePlaque" then
		plates[d:GetAttribute("Place")] = texts(d)
	end
end
check(plates[9]:find("bobe_rt") and plates[9]:find("CLASS 2") and plates[9]:find("8× CHAMPION") and plates[9]:find("3,834 points"), "with their class, titles and numbers")
local dressed = 0
for _, m in statues do
	local root, ball = m.HumanoidRootPart, m:FindFirstChild("Ball")
	dressed += if m:FindFirstChild("Shirt") then 1 else 0
	check(root.Position.Y > 52 and root.Position.Y < 60 and math.abs(root.Position.X) > 20 and ball, "on the stand, holding the ball")
	local hand = m:FindFirstChild("RightHand") or m["Right Arm"]
	check((ball.Position - hand.Position).Magnitude < 2.6 * 1.7, "in the hand")
end
if previews then
	local out = {}
	for _, m in statues do
		local id = m:GetAttribute("UserId")
		for _, d in m:GetDescendants() do
			if d:IsA("BasePart") and d.Transparency < 1 then
				local z, c, w = d.Size, d.Color, d:FindFirstChild("Pose")
				if not w then continue end -- the stand-in for Roblox doesn't move welded parts along, so place them here
				local at = m.HumanoidRootPart.CFrame * (w.C0 - w.C0.Position + w.C0.Position * 1.7)
				table.insert(out, { n = d.Name, s = { z.X, z.Y, z.Z }, m = { at:GetComponents() }, c = { c.R, c.G, c.B }, t = 0, ball = d.Name == "Ball", mat = "SmoothPlastic", who = id })
			end
		end
	end
	local words = {}
	for _, d in hallModel.HallOfFame:GetChildren() do
		if d.Name == "FamePlaque" then
			local list = {}
			for _, t in d.Plaque:GetDescendants() do
				if t:IsA("TextLabel") then table.insert(list, t.Text) end
			end
			table.insert(words, { m = { d.CFrame:GetComponents() }, list = list })
		end
	end
	fs.writeFile(`{previews}/plaques.json`, serde.encode("json", words))
	fs.writeFile(`{previews}/statues.json`, serde.encode("json", out))
end
check(dressed >= 22, "in the jersey of the team they went in with") -- this test takes one team's jersey away, and Hershey never had one
check(w.act(owner, "section"), "the owner is seated")
local desk = Mock.data(owner.Character:FindFirstChildOfClass("Humanoid")).seat
check(desk and desk:GetAttribute("Desk") and desk.Parent == section, "at their own desk")
local deskSeats = 0
for _, c in section:GetChildren() do
	if c.Name == "TeamSeat" and c:GetAttribute("Desk") then deskSeats += 1 end
end
check(deskSeats == 3, "three chairs at the owner's table")
do -- the players' table behind it, in every section
	for _, m in hallModel.Sections:GetChildren() do
		local turned = m.Card.CFrame.Rotation -- sections stand on a curve, so measure along their own sides
		local mid = roblox.CFrame.new(m.Platform.Position) * turned
		local top, chairs, drops, high = nil, {}, 0, 0
		for _, c in m:GetChildren() do
			if c.Name == "Stretcher" then top = c end
			if c.Name == "TeamSeat" and not c:GetAttribute("Desk") then table.insert(chairs, c) end
			if c.Name == "CandelabraStem" then drops += 1 end
			if not c:GetAttribute("Desk") and c:IsA("BasePart") and c.Name ~= "Card" and c.Name ~= "CardFrame" then high = math.max(high, if mid:PointToObjectSpace(c.Position).Z > 0 then c.Position.Y - m.Platform.Position.Y * 2 else 0) end
		end
		check(top and #chairs == 8 and drops == 2, `{m.Name}: eight places at one table with two candelabras`)
		check(high < 5.7, `{m.Name}: nothing at the table blocks the view ({high})`)
		for i, c in chairs do
			local at = mid:PointToObjectSpace(c.CFrame.Position)
			local look = mid:VectorToObjectSpace(c.CFrame.LookVector)
			check(math.abs(at.X) < 20 and math.abs(at.Z) < 18, "every chair is on the platform")
			check(at.Z > mid:PointToObjectSpace(m.Card.Position).Z + 12, "behind the owner's table")
			local off = at - mid:PointToObjectSpace(top.Position)
			check(math.abs(off.X) > 15 + 1.2 or off.Z > 3.3 + 1.2, "no chair is inside the table")
			check(look.Z < -0.99 or look.X * off.X < -0.99 * math.abs(off.X), "every chair faces the table")
			for j = i + 1, #chairs do
				check((chairs[j].Position - c.CFrame.Position).Magnitude > 3.2, "chairs don't overlap")
			end
		end
	end
end
do -- what the furniture shows
	local shown = {}
	for _, g in oc.gui:GetChildren() do
		if g.Name == "DraftSign" and g.Adornee then
			local slot = g.Adornee:GetAttribute("Slot")
			if slot == 1 or slot == 0 then
				local words = {}
				for _, d in g:GetDescendants() do
					if d:IsA("TextLabel") then table.insert(words, d.Text) end
					if d:IsA("ImageLabel") then table.insert(words, d.Image) end
				end
				shown[g.Adornee.Name] = table.concat(words, " ")
			end
		end
	end
	check(shown.LeagueSeal == "FBL", "the league's mark is on the podium")
	check(shown.TableLogo ~= nil and #shown.TableLogo > 0, "the team's logo is in the table")
	check(shown.Tablet ~= nil and (shown.Tablet:find("#%d") or shown.Tablet:find("DONE")) ~= nil, "the tablet shows the next pick")
end
local function sit(who, seat)
	Mock.task.spawn(function() seat:Sit(who.Character:FindFirstChildOfClass("Humanoid")) end)
	Mock.advance(0.5)
end
local other
for _, c in section:GetChildren() do
	if c.Name == "TeamSeat" and not c:GetAttribute("Desk") then other = c end
end
sit(fan, other)
check(other.Occupant == nil, "a fan can't take a team seat")
local rookie, rc = w.join(tonumber(first.id), first.name)
w.frames(5)
check(w.act(rookie, "section"), "the drafted player sits with the team")
check(Mock.data(rookie.Character:FindFirstChildOfClass("Humanoid")).seat.Parent == section, "in the right section")
local function shirt(who) local s = who.Character:FindFirstChildOfClass("Shirt") return s and s.ShirtTemplate or "" end
section.JerseyAway.Touched:fire(fan.Character.Torso)
check(not shirt(fan):find("3250149742"), "someone who isn't on the team can't put it on")
section.JerseyAway.Touched:fire(rookie.Character.Torso)
check(shirt(rookie):find("3250149742"), "the drafted player walks into a jersey and wears it")
section.JerseyHome.Touched:fire(rookie.Character.Torso)
check(shirt(rookie):find("3226808741"), "or the other one")
rookie.Character:FindFirstChildOfClass("Shirt"):Destroy()
rookie.CharacterAppearanceLoaded:fire(rookie.Character)
check(shirt(rookie):find("3226808741"), "and still has it on after respawning")
rookie.Character:FindFirstChildOfClass("Shirt"):Destroy()
do -- a team with no jersey picture
	local jersey = w.server.require(w.server.game:GetService("ReplicatedStorage").DraftHall.Jersey)
	local all = w.server.require(w.server.game:GetService("ReplicatedStorage").DraftHall.Teams)
	local function team(code) for k, t in all do if k == code or t.Code == code then return t end end end
	jersey.wear(rookie.Character, assert(team("TOR"), "TOR"), "Home")
	local print = rookie.Character.Torso:FindFirstChild("JerseyCrest")
	check(print and (texts(print):find("TOR") or print:FindFirstChild("ImageLabel", true)) and texts(print):find("WIZARDS") and shirt(rookie) == "", "without a picture they wear the colors, logo and name")
	jersey.wear(rookie.Character, team("NOR"), "Home")
	check(not rookie.Character.Torso:FindFirstChild("JerseyCrest") and shirt(rookie):find("3226808741"), "and a jersey with a picture replaces it")
	rookie.Character:FindFirstChildOfClass("Shirt"):Destroy()
end
local prompt = section.JerseySpot:FindFirstChildOfClass("ProximityPrompt")
prompt.Triggered:fire(fan)
check(not fan.Backpack:FindFirstChildOfClass("Tool"), "a fan can't take a jersey")
prompt.Triggered:fire(owner)
local tool = owner.Backpack:FindFirstChildOfClass("Tool")
check(tool, "the owner takes a jersey")
rookie.Character:PivotTo(owner.Character:GetPivot())
tool.Activated:fire()
w.frames(3)
check(not owner.Backpack:FindFirstChildOfClass("Tool") and rookie.Character:FindFirstChildOfClass("Shirt"), "and the player is wearing it")
clean("sections")
local np, nc = w.join(tonumber(w.prospects[1].id), w.prospects[1].name)
check(listed(np) == "Free agents / Free agent", `a player who can be drafted is listed as a free agent ({listed(np)})`)
check(listed(fan) == "Crowd / Fan", `somebody else is in the crowd ({listed(fan)})`)
check(listed(owner):find(" / Owner$") and listed(erik):find(" / Owner$") and owner.Team ~= erik.Team, `owners are on their own team ({listed(owner)}, {listed(erik)})`)
check(w.act(np, "position", "Defense") and not w.act(np, "position", "King"), "a prospect sets their position")
check(w.prospects[1].position == "Defense", "and teams see it")
check(not w.act(np, "stage"), "nobody walks on stage before they're picked")
check(w.act(erik, "pick", { id = w.prospects[1].id, override = true }), "pick them")
check(listed(np) == "Free agents / Free agent", "the player list doesn't give the pick away")
Mock.advance(5.6)
w.frames(20)
check(np.Team.Name ~= "Free agents" and listed(np):find(" / Pick %d+$"), `once the name is out they're on their new team ({listed(np)})`)
check(nc.gui.DraftHud:FindFirstChild("Drafted"), "they get their own welcome")
snap(nc, "drafted")
check(w.act(np, "stage"), "and can walk on stage")
Mock.advance(20)
clean("drafted player")
w.act(erik, "undo")
check(listed(np) == "Free agents / Free agent", "an undone pick takes them off the team again")
do
	local seen = {}
	for _, t in w.server.game:GetService("Teams"):GetChildren() do
		check(not seen[t.TeamColor.Name], "no two teams share a color")
		seen[t.TeamColor.Name] = true
	end
end

-- Everything on the panel's buttons.
for _, s in { "order", "round", "lottery", "recap", "board", "available", "team", "message", "image", "off", "title", "clock" } do
	check(w.act(erik, "set", { key = "main", value = s }), `scene {s}`)
	w.frames(30)
	clean(`scene {s}`)
	snap(ec, "scene-" .. s)
end
for _, s in { "queue", "recent", "best", "roster", "callers", "off" } do
	check(w.act(erik, "set", { key = "left", value = s }) and w.act(erik, "set", { key = "right", value = s }), `side {s}`)
	w.frames(30)
	clean(`side {s}`)
	snap(ec, "side-" .. s)
	if s == "queue" then
		local bars = {}
		for _, b in ec.gui.DraftScreenLeft:GetDescendants() do
			if b.Name == "RoundBar" then table.insert(bars, { y = b.Position.Y.Offset, says = texts(b) }) end
		end
		check(#bars == 2 and bars[1].says:find("ROUND 1") and bars[2].says:find("ROUND 2") and bars[1].y < bars[2].y, "a bar with its name starts every round")
	end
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
oc.me:SetAttribute("DraftPhoto", true)
check(w.act(erik, "undo") and #w.draft.picks == 0 and w.draft.current == 1, "undo puts Northern back up")
if w.draft.phase == "live" then
	w.frames(3)
	check(not room.Visible, "on the clock again during the photo: no draft room over it")
	oc.me:SetAttribute("DraftPhoto", nil)
	w.frames(3)
	check(room.Visible, "it opens when the photo is done")
end
oc.me:SetAttribute("DraftPhoto", nil)
check(w.act(erik, "pick", { id = first.id }), "the player can be picked again")
local busy = panel:Clone()
busy.Visible = true
busy.Parent = oc.gui.DraftHud
check(w.act(erik, "takeBack") and not w.draft.pickIn, "a hidden pick can be taken back")
w.frames(3)
check(not room.Visible and texts(oc.gui.DraftHud):find("Make your pick"), "the pick window stays shut over open draft controls, and the button says it's time")
busy:Destroy()
local welcome = panel:Clone()
welcome.Name = "Drafted"
welcome.Parent = oc.gui.DraftHud
press(oc.gui.DraftHud, "Make your pick")
check(room.Visible and not oc.gui.DraftHud:FindFirstChild("Drafted"), "opening it clears the welcome card out of the way")
press(oc.gui.DraftHud, "Make your pick")
Mock.advance(8)
check(#w.draft.picks == 0, "a taken back pick never comes out")

end

-- ================================================================ draft night: the crowd's calls, trades, rounds, phones
if not only or only == "night" then
local store = { data = {} }
local w = world({ store = store, config = function(c)
	c.Draft.Order = { "NOR", "EDM", "PHX" }
	c.Draft.Rounds = 3
	c.Draft.SecondsPerPick = 30
end })
local erik, ec = w.join(ERIK, "GoatedErik")
local owner, oc = w.join(OWNER, "JT2416")
local fan, fc = w.join(FAN, "Fan")
local fan2 = w.join(6, "FanTwo")
local main = ec.gui.DraftScreenMain
w.frames(3)
while w.draft.order[1] ~= "NOR" do w.act(erik, "moveTeam", { team = "NOR", by = -1 }) end
clean("night clients") check(#w.draft.slots == 9, "three rounds of three")
local a, b, c = w.prospects[1], w.prospects[2], w.prospects[3]
check(not w.act(fan, "call", a.id), "no calls before the draft starts")
check(w.act(erik, "set", { key = "left", value = "callers" }) and w.act(erik, "start"), "start")
w.frames(20)
check(texts(main):find("Call the pick in Scouting"), "the big screen asks the crowd")
check(texts(ec.gui.DraftScreenLeft):find("Nobody has called"), "no callers yet")
snap(ec, "callers-none")
check(not w.act(owner, "call", a.id), "the team picking can't call its own pick")
check(not w.act(fan, "call", "nobody") and not w.act(fan, "call", { 1 }) and not w.act(fan, "call"), "only players on the board")
check(w.act(fan, "call", b.id) and w.act(fan, "call", a.id) and w.act(fan2, "call", b.id), "calls, and a change of mind")
Mock.advance(1.5)
w.frames(3)
check(w.calls.total == 2 and #w.calls.top == 2 and w.calls.top[1].n == 1, "one call each")
for _, t in w.calls.top do check(t.by == nil and t.callers == nil, "nobody sees who called what") end
check(texts(main):find("50%%") and texts(main):find("2 calls"), "the crowd's share is on the clock screen")
snap(ec, "clock-calls")

-- Players' top three teams: for owners, coaches and admins only.
check(w.choices == nil, "never sent to everyone")
local function told(player) -- the last list this player's game was sent
	return w.sent[player].choices
end
check(told(fan) and next(told(fan).list) == nil and not told(fan).sample, "a fan is sent nothing")
local theirs = told(owner)
check(theirs.sample and next(theirs.list), "without real answers, practice shows samples")
local n1, some
for id, list in theirs.list do
	check(#list == 3 and list[1] ~= list[2] and list[2] ~= list[3] and list[1] ~= list[3], "three different teams")
end
for _, p in w.prospects do
	check(p.wants == nil and p.choices == nil, "and they aren't in what everyone gets")
	local list = theirs.list[p.id]
	if list and list[1] == "NOR" and not n1 then n1 = p end
	if not list then some = p end
end
check(n1 and some, "some players want Northern most, and some haven't said")
local mine = oc.gui.DraftHud.DraftRoom
check(mine.Visible and texts(mine):find("1ST CHOICE") and texts(mine):find("Want us"), "the owner sees who wants them")
press(mine, "Want us")
w.frames(3)
do
	local list = texts(mine)
	check(not list:find(some.name, 1, true) and list:find(n1.name, 1, true), "the filter keeps only players who want them")
	local one, two, three = list:find("1ST CHOICE"), list:find("2ND CHOICE"), list:find("3RD CHOICE")
	check(one and two and three and one < two and two < three, "first choices first")
	for _, d in mine:GetDescendants() do
		if d:IsA("TextLabel") and d.Text == n1.name and d.Parent:IsA("TextButton") then d.Parent.Activated:fire() break end
	end
end
w.frames(15)
check(texts(mine):find("TOP 3 TEAMS (SAMPLE)", 1, true) and texts(mine):find("YOUR TEAM", 1, true) and texts(mine):find("You're their 1st choice"), "all three are on the player's page, with their own team marked")
snap(oc, "room-wants")
press(mine, "My list")
press(mine, "All")
oc.resize(844, 390)
w.frames(5)
check(texts(mine):find("Want us"), "on a phone too")
snap(oc, "phone-wants")
oc.resize(1920, 1080)
w.frames(3)

-- Calling from the window, on a phone.
fc.resize(844, 390)
press(fc.gui.DraftHud, "Scouting")
w.frames(3)
local room = fc.gui.DraftHud.DraftRoom
check(room.Size.X.Offset == 960 and room.Size.Y.Offset * room:FindFirstChildOfClass("UIScale").Scale <= 390 - 58, "the window fits a phone under the top bar")
snap(fc, "phone-list")
local rows = {}
for _, d in room:GetDescendants() do
	if d:IsA("TextButton") and d.Text == "" then table.insert(rows, d) end
end
check(#rows > 20 and rows[1].Size.Y.Offset * room:FindFirstChildOfClass("UIScale").Scale >= 40, "rows are big enough for a finger")
check(not texts(room):find("BACK"), "the list comes first")
check(not texts(room):find("Want us") and not texts(room):find("CHOICE") and not texts(room):find("TOP 3"), "a fan sees nothing about favorite teams")
local players = rows[2].Parent
rows[2].Activated:fire()
w.frames(15)
check(texts(room):find("BACK") and texts(room):find("ACCOLADES") and not players.Visible, "a tap opens the player's own page")
snap(fc, "phone-player")
press(room, "CALL THIS PICK")
w.frames(15)
check(texts(room):find("YOUR CALL") and texts(room):find("You called"), "called from the window")
snap(fc, "phone-called")
press(room, "BACK")
w.frames(2)
check(not texts(room):find("BACK"), "and back to the list")
fc.resize(1920, 1080)
w.frames(3)
check(room.Size.X.Offset == 1180 and texts(room):find("ACCOLADES"), "a bigger window goes back to both pages side by side")
snap(fc, "room-call")
press(fc.gui.DraftHud, "Scouting")
check(w.act(fan, "call", a.id), "back to the first call")
clean("calls")

-- The pick settles the calls.
local told = 0
check(w.act(erik, "pick", { id = a.id, override = true }), "the pick goes in")
check(not w.act(fan, "call", b.id), "too late to call")
for _ = 1, 9 do w.frames(30) end
check(w.calls.best[1].name == "Fan" and w.calls.best[1].right == 1 and #w.calls.best == 1, "only the right call counts")
check(texts(ec.gui.DraftScreenLeft):find("Fan") and texts(ec.gui.DraftScreenLeft):find("1/1"), "and it's on the board of callers")
snap(ec, "callers")
check(w.act(erik, "undo") and w.act(erik, "goTo", 1), "undo")
Mock.advance(1.5)
check(#w.calls.best == 0, "an undone pick doesn't count")
check(w.act(fan, "call", a.id) and w.act(erik, "pick", { id = a.id, override = true }), "again")
Mock.advance(20)
check(w.calls.best[1].right == 1 and w.draft.current == 2 and w.calls.total == 0, "calls start over for the next pick")

-- A trade.
check(not w.act(erik, "tradeSlot", { overall = 2, team = w.draft.slots[2].team }), "a team can't trade with itself")
check(w.act(erik, "tradeSlot", { overall = 2, team = "PHX" }), "trade")
w.frames(40)
check(texts(main):find("PICK 2 CHANGES HANDS") and texts(main):find("TRADE"), "the trade takes the big screen")
snap(ec, "trade")
for _ = 1, 8 do w.frames(30) end
check(not texts(main):find("CHANGES HANDS") and w.draft.slots[2].from ~= nil, "and makes way for the clock")
check(texts(ec.gui):find("Trade: pick 2"), "it stays in the ticker")
w.act(erik, "set", { key = "main", value = "board" })
w.frames(30)
check(texts(main):find("PHX via "), "and on the board")
snap(ec, "board-trade")
w.act(erik, "set", { key = "main", value = "clock" })
check(w.act(erik, "tradeSlot", { overall = 3, team = "EDM" }), "a trade right before a pick")
w.frames(5)
check(w.act(erik, "pick", { id = b.id, override = true }), "pick 2")
w.frames(5)
check(texts(main):find("THE PICK IS IN") and not texts(main):find("CHANGES HANDS"), "a pick goes before a trade")
Mock.advance(20)
clean("trade")

-- The end of a round.
check(w.act(erik, "pick", { id = c.id, override = true }), "the last pick of round 1")
Mock.advance(4 + w.server.require(w.server.game:GetService("ReplicatedStorage").DraftHall.Config).Reveal.ShowPickSeconds + 2)
w.frames(20)
check(w.screen.main == "round" and texts(main):find("ROUND 1 IS COMPLETE") and texts(main):find(c.name, 1, true), "the round is shown when it ends")
snap(ec, "round")
Mock.advance(10)
check(w.screen.main == "clock" and w.draft.current == 4, "then the clock")
clean("round")

-- The clock running out, with a list to pick from.
check(not w.act(erik, "setTimeUp", "party") and not w.act(fan, "setTimeUp", "auto") and w.act(erik, "setTimeUp", "auto") and w.draft.timeUp == "auto", "what happens at 0:00 is set on the panel")
while w.draft.slots[w.draft.current].team ~= "NOR" do
	check(w.act(erik, "pick", { id = w.prospects[1].id, override = true }), "other teams")
	Mock.advance(26)
end
local wanted
for i = 6, #w.prospects do
	if (w.prospects[i].stars or 9) <= 2 then wanted = w.prospects[i] break end
end
check(w.act(owner, "saveList", { { id = a.id, name = a.name }, { id = wanted.id, name = wanted.name } }), "the owner saves a list")
local n = #w.draft.picks
for _ = 1, 60 do
	if #w.draft.picks > n then break end
	Mock.advance(1)
end
w.frames(80)
local auto = w.draft.picks[#w.draft.picks]
check(#w.draft.picks == n + 1 and auto.team == "NOR" and auto.id == wanted.id, "at 0:00 the top player left on the owner's list is picked")
check(texts(main):find("AUTO PICK"), `and the screen says so ({w.screen.main} {texts(main):sub(1, 300)})`)
snap(ec, "pick-auto")
clean("auto pick")

-- An admin taking the time down to 0:00 counts as running out of it too.
local function until4(what, test)
	for _ = 1, 40 do
		if test() then return end
		Mock.advance(0.5)
	end
	check(false, what)
end
until4("the next clock", function() return not w.draft.pickIn and w.draft.current > auto.overall end)
n = #w.draft.picks
check(w.act(erik, "setTime", 10) and w.act(erik, "addTime", -15), "the clock is taken to 0:00 by hand")
until4("picks for them", function() return #w.draft.picks == n + 1 end)
local here = w.draft.current
check(w.act(erik, "setTimeUp", "wait") and w.act(erik, "setTime", 0), "waiting at 0:00")
Mock.advance(5)
check(w.draft.current == here and not w.draft.pickIn, "the team stays up")
check(w.act(erik, "setTimeUp", "skip"), "changed to skip")
Mock.advance(1)
check(w.draft.slots[here].skipped and w.draft.current ~= here, "a clock already at 0:00 skips them right away")
w.act(erik, "setTimeUp", "auto")
clean("time taken to zero")

-- Nobody left fits under the cap: the clock can't pick, and the admins are told.
do
	local engine = w.server.require(w.server.game:GetService("ServerScriptService").DraftHall.Engine)
	local real = engine.bestFor
	engine.bestFor = function() return nil end
	w.act(owner, "saveList", {})
	check(w.act(erik, "setTime", 0), "0:00 again")
	Mock.advance(1)
	w.frames(2)
	check(texts(ec.gui):find("star cap. Pick for them or skip them", 1, true) and not texts(fc.gui):find("Pick for them or skip them", 1, true), "only the admins are told that nobody fits")
	engine.bestFor = real
end
clean("nobody fits")

-- The row of buttons on a phone stays clear of the jump button.
ec.resize(750, 390)
local wide, count = -8, 0
for _, b in ec.gui.DraftHud.Bar:GetChildren() do
	if b:IsA("TextButton") and b.Visible then wide += b.Size.X.Offset + 8 count += 1 end
end
check(count >= 3 and 375 + wide / 2 <= 645, `{count} buttons end left of the jump button ({wide} wide)`)
ec.resize(1920, 1080)

-- Someone with no Roblox account linked still gets a picture.
local Ui = ec.require(ec.game:GetService("ReplicatedStorage").DraftHall.Ui)
local holder = ec.new("Frame")
local head = Ui.head(holder, 0, 0, 50, "name:Poeitres")
check(head.Image == "" and #head.Parent:GetChildren() == 3, "an outline of a person instead of an empty square")

-- A restart keeps the score.
Mock.advance(10)
local w2 = world({ store = store, config = function(c) c.Draft.Order = { "NOR", "EDM", "PHX" } end })
check(w2.calls.best[1].name == "Fan" and w2.draft.timeUp == "auto", "callers and settings survive a restart")
local erik2 = w2.join(ERIK, "GoatedErik")
check(w2.act(erik2, "reset", "RESET") and w2.draft.timeUp == "auto", "reset keeps the settings")
Mock.advance(1.5)
check(#w2.calls.best == 0, "and clears the callers")
clean("night")

-- The league's real answers, and whatever else it might send.
for _, mode in { "live", "practice" } do
	local pool = {
		{ id = "1", name = "One", wants = { "NOR", "EDM", "NOR", "ZZZ", "KYO", "PHX" } }, { id = "2", name = "Two", wants = {} },
		{ id = "3", name = "Three", wants = "NOR" }, { id = "4", name = "Four" }, { id = "5", name = "Five", wants = { 7, "EDM" } },
	}
	local answered = true
	local lw = world({ store = { data = {} }, http = function(r)
		if r.Url:find("profile") then return { Success = false, StatusCode = 404, Body = "{}" } end
		local people = {}
		for _, p in pool do table.insert(people, { id = p.id, name = p.name, wants = if answered then p.wants else nil }) end
		return { Success = true, StatusCode = 200, Body = serde.encode("json", { season = { number = 1, name = "Season 1", cap = 25 }, fullPool = true, prospects = people, teams = {
			{ id = "NOR", name = "Northern Nightmares", ownerId = tostring(OWNER), ownerName = "JT2416", players = { { id = "77", name = "Coach", role = "HC" }, { id = "78", name = "Regular", role = "P" } } },
			{ id = "EDM", name = "Edmonton Elders", players = {} }, { id = "KYO", name = "Kyoto Kitsune", players = {} } } }) }
	end, config = function(c) c.Backend.Mode = mode end })
	Mock.advance(3)
	local own, coach, regular, guest = lw.join(OWNER, "JT2416"), lw.join(77, "Coach"), lw.join(78, "Regular"), lw.join(5, "Fan")
	Mock.advance(1)
	check(own.leaderstats.Role.Value == "Owner" and coach.leaderstats.Role.Value == "Head coach" and regular.leaderstats.Role.Value == "Player" and guest.leaderstats.Role.Value == "Free agent", `{mode}: everyone's role comes from the league server ({listed(own)}, {listed(coach)}, {listed(regular)}, {listed(guest)})`)
	check(own.Team == coach.Team and coach.Team == regular.Team and own.Team.Name == "Northern Nightmares" and guest.Team ~= own.Team, `{mode}: and so does their team`)
	for _, who in { own, coach } do
		local got = lw.sent[who].choices
		check(not got.sample and table.concat(got.list["1"], ",") == "NOR,EDM,KYO" and table.concat(got.list["5"], ",") == "EDM" and not got.list["2"] and not got.list["3"] and not got.list["4"], `{mode}: owners and coaches get the league's answers, cleaned up`)
	end
	check(#lw.prospects == 5, `{mode}: everyone gets the player list`)
	for _, p in lw.prospects do
		check(p.wants == nil, `{mode}: with the league's answers taken out`)
	end
	for _, who in { regular, guest } do
		check(not serde.encode("json", lw.sent[who]):find("wants"), `{mode}: nor in anything sent on joining`)
		check(next(lw.sent[who].choices.list) == nil, `{mode}: nobody else does, on a team or not`)
	end
	answered = false
	Mock.advance(65)
	check((next(lw.sent[own].choices.list) ~= nil) == (mode == "practice") and lw.sent[own].choices.sample == (mode == "practice"), `{mode}: samples only ever show in practice`)
	clean(`{mode} choices`)
end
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
		w.act(erik, "set", { key = "main", value = "round" })
		w.frames(30)
		snap(ec, "round-full")
		w.act(erik, "set", { key = "main", value = "clock" })
	end
end
check(w.draft.phase == "done" and #w.draft.picks == total, "the draft finishes")
w.frames(5)
for _ = 1, 15 do w.frames(30) end
clean("full draft")
check(w.screen.main == "recap" and texts(ec.gui.DraftScreenMain):find("HIGHEST RATED"), "it ends on the recap")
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
		c.Backend.Mode = "live"
		c.Draft.Order = { "WPG", "EDM", "NOR" }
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
				season = { number = 31, name = "Season 31", cap = 25 }, prospects = { { id = "9001", name = "Rookie", stars = 4 } },
				teams = { { id = "WPG", name = "Winnipeg Snowpiercers", color = "#0C3D7D", color2 = "#00A6FF", ownerId = "42", players = { { id = "42", name = "NewOwner", role = "OWN" } } },
					{ id = "EDM", name = "Edmonton Elders", players = {} }, { id = "HON", name = "Honolulu Hydra", ownerId = "43", ownerName = "HydraOwner", players = {} } },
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
check(table.concat(w3.draft.order, " ") == "WPG EDM HON", "folded teams leave the order and new ones join: " .. table.concat(w3.draft.order, " "))
check(not w3.act(erik3, "toggleTeam", "NOR"), "a folded team can't be added")
check(w3.draft.league.season == "Season 31" and not w3.draft.league.practice, "live, and for which season")
check(w3.act(erik3, "start"), "start")
w3.frames(3)
check(w3.clients[newOwner].gui.DraftHud.DraftRoom.Visible, "an owner from the league database gets the draft room")
check(w3.act(newOwner, "pick", { id = "9001" }), "the league's owner can pick")
Mock.advance(8)
local sent = calls[#calls]
check(sent.Url:find("/v1/draft/pick$") and w3.draft.picks[1].sync == "saved", "the pick is saved to the league server")
local body = serde.decode("json", sent.Body)
check(body.playerId == "9001" and body.teamId == "WPG" and body.overall == 1 and body.user == "42" and body.season == 31, "with the right details")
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

if not only or only == "server" then
-- When the hall can't connect, the admin panel says why, in practice too.
for name, how in {
	secret = { noSecret = "Can't find secret with given key", want = "under Secrets on the Creator Dashboard. (Can't find secret with given key)" },
	studio = { studio = true, noSecret = "Can't find secret with given key", want = "File > Experience Settings > Security > Local Secrets" },
	http = { fails = "Http requests are not enabled. Enable via game settings", want = "Can't reach the league server: Http requests are not enabled" },
	key = { status = 401, want = "Wrong key" },
	down = { status = 502, want = "League server error 502" },
} do
	local fixed = false
	local w = world({ store = { data = {} }, studio = how.studio, noSecret = how.noSecret, http = function()
		if fixed then
			return { Success = true, StatusCode = 200, Body = serde.encode("json", { season = { number = 31, name = "Season 31", cap = 25 }, prospects = {}, teams = {} }) }
		elseif how.fails then
			error(how.fails, 0)
		end
		return { Success = false, StatusCode = how.status, Body = "no" }
	end })
	Mock.advance(2)
	local admin = w.join(ERIK, "GoatedErik")
	w.frames(3)
	local panel = texts(w.clients[admin].gui)
	check(panel:find("PRACTICE, not connected", 1, true) and panel:find(how.want, 1, true), `{name}: the panel says why: {w.draft.league.message}`)
	if name == "key" then
		fixed = true
		Mock.advance(25)
		w.frames(3)
		panel = texts(w.clients[admin].gui)
		check(panel:find("PRACTICE with Season 31 data. Picks are not sent.", 1, true) and not panel:find("Wrong key", 1, true), "and it connects by itself once that's fixed")
	end
	if name == "studio" then snap(w.clients[admin], "offline") end
	clean("offline: " .. name)
end

-- Roblox opens a second server. It shows the same draft, and takes over when the first one closes.
local store5, memory, sends = { data = {} }, {}, 0
local function room(job)
	return world({ store = store5, memory = memory, job = job, http = function(r)
		if r.Method == "POST" then sends += 1 return { Success = true, StatusCode = 200, Body = "{\"ok\":true}" } end
		if r.Url:find("profile") then return { Success = false, StatusCode = 404, Body = "{}" } end
		return { Success = true, StatusCode = 200, Body = serde.encode("json", { season = { number = 31, name = "Season 31", cap = 25 }, prospects = {}, teams = {
			{ id = "NOR", name = "Northern Nightmares", ownerId = "42", players = { { id = "42", name = "NewOwner", role = "OWN" } } }, { id = "EDM", name = "Edmonton Elders", players = {} } } }) }
	end, config = function(c) c.Backend.Mode, c.Draft.Order = "live", { "NOR", "EDM" } end })
end
local one = room("one")
Mock.advance(3)
local two = room("two")
Mock.advance(3)
local boss = one.join(ERIK, "GoatedErik")
local viewer = two.join(5, "Fan")
local lost = two.join(42, "NewOwner")
Mock.advance(2)
check(#(two.server.teleports or {}) == 1 and two.server.teleports[1].player == lost and two.server.teleports[1].job == "one", "an owner in the wrong server is brought to the main room, a fan isn't")
check(one.act(boss, "lotteryStart") and one.act(boss, "lotteryAuto"), "a lottery in the main room")
Mock.advance(3)
check(two.server.workspace.DraftHall:FindFirstChild("LotterySet") and two.draft.lottery and two.draft.lottery.total == 2, "the other room gets the bowl too")
Mock.advance(40)
check(one.draft.lottery.step == "done" and two.draft.lottery.step == "done" and two.draft.lottery.shown[2].team == one.draft.order[2], "and the same result")
check(one.act(boss, "start"), "start")
Mock.advance(3)
check(not two.server.workspace.DraftHall:FindFirstChild("LotterySet") and two.draft.lottery == nil, "the bowl goes away when the draft starts")
local target = one.prospects[1]
local caller = one.join(6, "FanTwo")
check(one.act(caller, "call", target.id) and not two.act(viewer, "call", target.id), "calls are made in the main room")
check(two.act(viewer, "crowd") and viewer.Character.Humanoid.SeatPart, "but anyone there can take a seat")
Mock.advance(4)
check(two.calls.total == 1 and two.calls.top[1].id == target.id, "and shown in the other one")
check(one.act(boss, "pick", { id = target.id, override = true }), "pick")
Mock.advance(3)
check(two.draft.phase == "live" and two.draft.pickIn, "the other server shows the pick is in")
Mock.advance(8)
check(#two.draft.picks == 1 and two.draft.picks[1].id == target.id and two.screen.main == "pick", "and then who it was")
two.frames(3)
check(texts(two.clients[viewer].gui.DraftScreenMain):find(string.upper(target.name), 1, true) or texts(two.clients[viewer].gui.DraftScreenMain):find(target.name, 1, true), "on its big screen")
check(math.abs(two.draft.deadline - one.draft.deadline) < 0.01, "with the same clock")
check(listed(viewer) == "Crowd / Fan" and listed(lost) == "Northern Nightmares / Owner", "the player list is sorted there as well")
check(not two.act(lost, "pick", { id = two.prospects[1].id }), "nobody picks from there")
check(sends == 1, "the pick was sent once")
clean("two servers")
-- The memory store going away stops nothing.
memory.down = true
check(one.act(boss, "pick", { id = one.prospects[1].id, override = true }), "pick without the memory store")
Mock.advance(8)
check(#one.draft.picks == 2, "it counts")
memory.down = nil
Mock.advance(12)
check(#two.draft.picks == 2, "and the other server catches up")
check(one.act(boss, "pick", { id = one.prospects[1].id, override = true }), "a pick is in when the main room closes")
Mock.advance(2.5)
local due = one.draft.picks
Mock.task.spawn(one.server.close)
one.clients = {}
Mock.advance(20)
check(#two.draft.picks == #due + 1 and two.draft.phase == "live", "the other server takes over and finishes it")
check(two.calls.best[1].name == "FanTwo" and two.act(viewer, "call", two.prospects[1].id), "keeps the callers, and takes calls itself")
end

-- ================================================================ the door at the top of the stairs, and who is an admin
if not only or only == "doors" then
local raw = roblox.deserializePlace(bytes):GetService("Workspace").DraftHall:FindFirstChild("HallDoor", true)
local Z = { Position = raw.CFrame.Position, Size = raw.Size, Transparency = raw.Transparency, CanCollide = raw.CanCollide }
check(Z.Transparency == 1 and Z.CanCollide and Z.Position.Y - Z.Size.Y / 2 == 50 and Z.Position.Z < 403 and Z.Position.Z > 380, "an invisible door, just past the top of the stairs")
local STAIRS, INSIDE = roblox.CFrame.new(3, 53, Z.Position.Z + 5), roblox.CFrame.new(0, 53, Z.Position.Z - 40)
local function stand(p, at) p.Character:PivotTo(at) end
local function outside(p) return p.Character.HumanoidRootPart.Position.Z > Z.Position.Z end
local function group(p) return p.Character.HumanoidRootPart.CollisionGroup end

local people = { { id = "60", name = "Signed" } }
local up, ranks, memory, store = true, { [71] = 11, [72] = 10 }, {}, { data = {} }
local function hall(job, more)
	local o = { doors = true, store = store, memory = memory, job = job, ranks = ranks, names = { Buddy = 90 }, http = function(r)
		if not up then error("no connection") end
		if r.Url:find("profile") then return { Success = false, StatusCode = 404, Body = "{}" } end
		return { Success = true, StatusCode = 200, Body = serde.encode("json", { season = { number = 1, name = "Season 1", cap = 25 }, fullPool = true, prospects = people, teams = {
			{ id = "NOR", name = "Northern Nightmares", ownerId = "42", players = { { id = "77", name = "Coach", role = "HC" }, { id = "78", name = "Regular", role = "P" } } }, { id = "EDM", name = "Edmonton Elders", players = {} } } }) }
	end }
	for k, v in more or {} do o[k] = v end
	return world(o)
end
local d = hall("one")
Mock.advance(3)
local function join(w, id, name, at)
	local p, c = w.join(id, name)
	stand(p, at or STAIRS)
	Mock.advance(1.2)
	return p, c
end
local boss, bc = join(d, ERIK, "GoatedErik")
check(d.server.groups.HallDoor.HallPass == false and d.server.workspace.DraftHall:FindFirstChild("HallDoor", true).CollisionGroup == "HallDoor", "the door lets one group through")
for id, who in { [42] = "Owner", [77] = "Coach", [78] = "Regular", [60] = "Signed", [71] = "Staff", [22786522] = "Board" } do
	local p = join(d, id, who, INSIDE)
	check(group(p) == "HallPass" and not outside(p), `{who} walks in`)
end
local fan, fc = join(d, 5, "Fan")
local low = join(d, 72, "LowRank")
check(group(fan) == "Default" and group(low) == "Default", "a fan doesn't, nor does a group rank below staff")
local card = fc.gui.DraftHud:FindFirstChild("Door")
check(card and texts(card):find("Front Office") and texts(card):find("Check again"), "they're told how to sign up")
snap(fc, "door")
press(card, "Close")
Mock.advance(3)
check(not fc.gui.DraftHud:FindFirstChild("Door"), "once, not over and over")
stand(fan, INSIDE)
Mock.advance(1.2)
check(outside(fan), "a changed game doesn't help: the server takes them back")
check(fc.gui.DraftHud:FindFirstChild("Door") ~= nil, "and says why")
press(fc.gui, "Take a seat")
Mock.advance(1)
check(outside(fan) and not fan.Character.Humanoid.SeatPart, "no way round with Take a seat")
check(not d.act(fan, "door"), "checking again without signing up changes nothing")
-- Signing up while standing there.
table.insert(people, { id = "5", name = "Fan" })
Mock.advance(6)
press(fc.gui, "Check again")
Mock.advance(4)
check(group(fan) == "HallPass" and not fc.gui.DraftHud:FindFirstChild("Door"), "signed up: in, without rejoining")
stand(fan, INSIDE)
Mock.advance(1.2)
check(not outside(fan), "and stays in")
-- Respawning, and clothes that load late.
local hat = d.server.new("Part")
hat.Parent = fan.Character
check(hat.CollisionGroup == "HallPass", "parts that arrive later get through too")

-- The panel.
check(not d.act(low, "doors", false) and not d.act(low, "letIn", "72") and not d.act(fan, "removeGuest", "72"), "only admins work the door")
press(bc.gui, "Doors")
Mock.advance(3)
check(texts(bc.gui.DraftHud.Panel):find("LowRank") and texts(bc.gui.DraftHud.Panel):find("Not on the list %(1%)"), "the panel lists who is outside")
snap(bc, "doors-tab")
check(d.sent[low].doors == nil and d.sent[boss].doors ~= nil, "nobody else is sent that")
check(d.act(boss, "letIn", "72"), "let them in")
Mock.advance(1)
check(group(low) == "HallPass" and d.sent[low].moment.data.open, "and they hear about it")
check(d.act(boss, "letIn", "Buddy") and not d.act(boss, "letIn", "Nobody_Here") and not d.act(boss, "letIn", {}), "or by name, before they arrive")
local buddy = join(d, 90, "Buddy")
check(group(buddy) == "HallPass", "a guest walks in")
stand(buddy, INSIDE)
check(d.act(boss, "removeGuest", "90"), "take a guest off the list")
Mock.advance(1.5)
check(outside(buddy) and group(buddy) == "Default", "and they go back to the stairs")
check(d.act(boss, "doors", false), "switch it off")
stand(buddy, INSIDE)
Mock.advance(1.2)
check(not outside(buddy) and not d.server.workspace.DraftHall:FindFirstChild("HallDoor", true).CanCollide, "anyone can walk in")
check(d.act(buddy, "crowd") and buddy.Character.Humanoid.SeatPart, "and sit")
check(d.act(boss, "doors", true), "and on again")
Mock.advance(2)
check(outside(buddy) and not buddy.Character.Humanoid.SeatPart and not outside(fan), "whoever isn't on the list goes back out, and everyone else stays")
-- Somebody picked out for the lottery.
local picked = join(d, 91, "Picked")
check(d.act(boss, "lotteryStart") and d.act(boss, "lotteryChoose", 91), "someone from outside is chosen to draw")
Mock.advance(3)
check(not outside(picked) and group(picked) == "HallPass", "so they're let in")
check(not d.act(boss, "removeGuest", "91"), "and not sent out halfway")
check(d.act(boss, "lotteryStop"), "put it away")
-- The league server goes away: the last list still counts.
up = false
Mock.advance(90)
local late, new = join(d, 42, "Owner"), join(d, 92, "New")
check(group(late) == "HallPass" and group(new) == "Default", "with the league server gone, the last list is used")
up = true
-- Another server of the same draft.
local two = hall("two")
Mock.advance(4)
local there, stranger = join(two, 72, "LowRank", INSIDE), join(two, 93, "Stranger", INSIDE)
check(not outside(there) and outside(stranger), "the second server has the same guests, and a door of its own")
check(d.act(boss, "doors", false), "off")
Mock.advance(4)
stand(stranger, INSIDE)
Mock.advance(1.5)
check(not outside(stranger), "off in both")
check(d.act(boss, "doors", true), "on")
Mock.advance(10)
clean("doors")
memory, two.clients, d.clients = {}, {}, {}
Mock.task.spawn(d.server.close)
Mock.advance(1)
local again = hall("three", { memory = {} })
Mock.advance(3)
check(group(join(again, 72, "LowRank")) == "HallPass" and group(join(again, 94, "Other")) == "Default", "guests and the switch survive a restart")
clean("doors again")

-- No league server from the start.
up = false
local alone = hall("alone", { store = { data = {} }, memory = {} })
local early, ac = join(alone, 5, "Early")
check(texts(ac.gui.DraftHud.Door):find("CHECKING"), "at first it says it's checking")
stand(early, INSIDE)
Mock.advance(1.2)
check(outside(early), "and nobody gets ahead")
Mock.advance(35)
check(not ac.gui.DraftHud:FindFirstChild("Door"), "then it opens by itself")
stand(early, INSIDE)
Mock.advance(1.2)
check(not outside(early), "so a draft is never locked out")
up, people = true, {}
Mock.advance(25)
local next1 = join(alone, 6, "Next")
check(not outside(early) and group(next1) == "Default", "when the list comes, people inside stay and the door works")
clean("no league server")

-- The league's admin commands decide who else gets the controls, even when they load late.
local c = hall("cmd", { store = { data = {} }, memory = {} })
local chief, cc = join(c, 95, "Chief")
local mod, mc = join(c, 96, "Mod")
check(not cc.gui.DraftHud:FindFirstChild("Panel"), "nobody special yet")
local levels = { [95] = 900, [96] = 100 }
local ask = c.server.new("BindableFunction")
ask.Name = "DraftHallCommands"
Mock.data(ask).extra.Invoke = function(_, p) return levels[p.UserId] or 0 end
ask.Parent = c.server.game:GetService("ServerScriptService")
Mock.advance(8)
check(cc.gui.DraftHud:FindFirstChild("Panel") and group(chief) == "HallPass" and c.act(chief, "shuffle"), "a league admin gets the panel without rejoining")
check(not mc.gui.DraftHud:FindFirstChild("Panel") and not c.act(mod, "shuffle") and group(mod) == "Default", "a moderator doesn't")
levels[95] = 0
Mock.advance(8)
check(not cc.gui.DraftHud:FindFirstChild("Panel") and not c.act(chief, "shuffle"), "and loses it again with the rank")
clean("command admins")
-- One lost answer on joining.
local InvokeLost = hall("lost", { store = { data = {} }, memory = {} })
InvokeLost.loseHello = true
local _, ec = join(InvokeLost, ERIK, "GoatedErik")
Mock.advance(3)
check(ec.gui.DraftHud:FindFirstChild("Panel"), "the controls still come after a lost first answer")
clean("lost hello")
end

-- The real league server, running on this machine with a copy of the league's data:
--   FBL_SERVER=http://localhost:8791 FBL_KEY=... lune run test/sim.luau "dist/FBL Draft Hall.rbxl" /tmp league
if only == "league" then
local net = require("@lune/net")
local realTask = require("@lune/task")
local BASE, KEY = process.env.FBL_SERVER, process.env.FBL_KEY
assert(BASE and BASE:find("localhost") and KEY, "this part drafts for real, so it only runs against a local server")
local writes, inFlight = 0, 0
-- Game time only moves on once the real server has answered.
local function settle(seconds)
	for _ = 1, seconds * 2 do
		Mock.advance(0.5)
		repeat realTask.wait(0.005) until inFlight == 0
	end
end
local function http(r)
	if r.Method ~= "GET" then writes += 1 end
	inFlight += 1
	local res = net.request({ url = r.Url, method = r.Method, headers = { ["Content-Type"] = "application/json", ["X-FBL-Game-Key"] = KEY }, body = r.Body })
	inFlight -= 1
	return { Success = res.ok, StatusCode = res.statusCode, Body = res.body }
end
local function league(path)
	return serde.decode("json", http({ Method = "GET", Url = BASE .. path }).Body)
end
local function hall(mode, store, studio)
	return world({ store = store, studio = studio, http = http, config = function(c)
		c.Backend.Mode, c.Backend.BaseUrl = mode, BASE
		c.Draft.Rounds, c.Draft.Snake = 2, true
	end })
end
local before = league("/v1/draft")
check(#before.picks == 0, "a fresh database")
local codes = {}
for _, t in before.teams do table.insert(codes, t.id) end

-- Practice: a whole draft, and the league doesn't move.
for _, how in { { "practice" }, { "Live" }, { "live", true } } do
	local w4 = hall(how[1], { data = {} }, how[2])
	settle(2)
	local erik4 = w4.join(ERIK, "GoatedErik")
	check(w4.draft.league.practice and w4.draft.league.online, "practice, with the real data")
	check(#w4.draft.order == #codes and not table.find(w4.draft.order, "WPG"), "the league's active teams")
	check(#w4.prospects == #before.prospects, `the league's free agents: {#w4.prospects} of {#before.prospects}`)
	check(w4.act(erik4, "start"), "start")
	check(w4.act(erik4, "pick", { id = w4.prospects[1].id, override = true }), "practice pick")
	settle(30)
	check(#w4.draft.picks == 1 and w4.draft.picks[1].sync == nil, "it stays in the hall, through a refresh")
	check(not w4.act(erik4, "retrySync"), "and can't be sent")
	check(w4.act(erik4, "position", "Defense"), "a position")
	check(w4.act(erik4, "undo") and w4.act(erik4, "reset", "RESET"), "undo and reset")
	clean("practice")
end
check(writes == 0 and #league("/v1/draft").picks == 0, "practice never wrote to the league")

-- Draft night.
local store4 = { data = {} }
local w5 = hall("live", store4)
settle(2)
local erik5 = w5.join(ERIK, "GoatedErik")
check(w5.act(erik5, "worstFirst"), "last place picks first")
check(w5.draft.order[1] == before.standings[#before.standings], "from the league's standings")
check(w5.act(erik5, "start"), "start")
local owners = {}
for _, t in before.teams do
	owners[t.id] = if tonumber(t.ownerId) == ERIK then erik5 else w5.join(tonumber(t.ownerId), t.ownerName)
end
local total = #codes * 2
for n = 1, total do
	local slot = w5.draft.slots[w5.draft.current]
	local chosen
	for _, p in w5.prospects do
		if (p.stars or 0) <= 25 - w5.rosters[slot.team].used then chosen = p break end
	end
	local ok, why = w5.act(owners[slot.team], "pick", { id = chosen.id })
	check(ok, `pick {n} by {slot.team}: {why}`)
	settle(8)
	local saved = w5.draft.picks[n]
	check(saved and saved.sync == "saved", `pick {n} is in the database: {saved and saved.syncMessage}`)
end
check(w5.draft.phase == "done", "the draft is complete")
local after = league("/v1/draft")
check(#after.picks == total, "every pick is saved")
for i, p in after.picks do
	local ours = w5.draft.picks[i]
	check(p.playerId == ours.id and p.teamId == ours.team and p.overall == ours.overall, `pick {i} matches`)
end
clean("draft night")

-- This game's save is lost: the picks come back from the league.
local w6 = hall("live", { data = {} })
settle(12)
local erik6 = w6.join(ERIK, "GoatedErik")
check(#w6.draft.picks == total, `the league's picks fill the board again: {#w6.draft.picks}`)
check(w6.act(erik6, "undo"), "undo")
settle(5)
check(#league("/v1/draft").picks == total - 1, "undo reaches the league")
clean("recovery")
end

print(`{passed} checks passed`)
