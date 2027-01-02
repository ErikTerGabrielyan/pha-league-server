--!strict
-- FBL draft hall, client side: keeps the latest state and hands it to the screens, the effects and the panel.
local ContentProvider = game:GetService("ContentProvider")
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local Shared = script.Parent
local Config = require(Shared:WaitForChild("Config")) :: any
local DraftRoom = require(Shared:WaitForChild("DraftRoom"))
local Effects = require(Shared:WaitForChild("Effects"))
local JerseyShow = require(Shared:WaitForChild("JerseyShow"))
local LotteryShow = require(Shared:WaitForChild("LotteryShow"))
local Me = require(Shared:WaitForChild("Me"))
local Panel = require(Shared:WaitForChild("Panel"))
local Screens = require(Shared:WaitForChild("Screens"))
local ScreenView = require(Shared:WaitForChild("ScreenView"))
local Signs = require(Shared:WaitForChild("Signs"))
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))
local Remotes = Shared:WaitForChild("Remotes")
local StateEvent = Remotes:WaitForChild("State") :: RemoteEvent
local ActionFunction = Remotes:WaitForChild("Action") :: RemoteFunction

local player = Players.LocalPlayer
local state: any = {}
local hud = Ui.new("ScreenGui", { Name = "DraftHud", ResetOnSpawn = false, DisplayOrder = 5, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, player:WaitForChild("PlayerGui"))

-- A row of buttons along the bottom. Hidden ones leave no gap.
local bar = Ui.new("Frame", { Name = "Bar", BackgroundTransparency = 1, AnchorPoint = Vector2.new(0.5, 1), Position = UDim2.new(0.5, 0, 1, -10), Size = UDim2.new(1, 0, 0, 36) }, hud)
Ui.new("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, HorizontalAlignment = Enum.HorizontalAlignment.Center, Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder }, bar)
local barCount = 0
-- On a phone or tablet the row gets narrower instead of running under the jump button.
local function fitBar()
	local view = workspace.CurrentCamera.ViewportSize
	local width = if hud.AbsoluteSize.X > 0 then math.min(hud.AbsoluteSize.X, view.X) else view.X -- without the phone's notch
	local jump = if math.min(view.X, view.Y) <= 500 then 105 else 180
	local shown = {}
	for _, b in bar:GetChildren() do
		if b:IsA("TextButton") and b.Visible then
			table.insert(shown, b)
		end
	end
	for _, b in shown do
		b.Size = UDim2.fromOffset(math.clamp((width - 2 * jump - (#shown - 1) * 8) / #shown, 60, 150), 36)
	end
end
workspace.CurrentCamera:GetPropertyChangedSignal("ViewportSize"):Connect(fitBar)
local function addButton(text: string, click: () -> ()): TextButton
	barCount += 1
	local b = Ui.new("TextButton", {
		Text = text, Size = UDim2.fromOffset(150, 36), BackgroundColor3 = Ui.color.dark, TextColor3 = Ui.color.white, BorderSizePixel = 0,
		FontFace = Ui.fonts.medium, TextScaled = true, LayoutOrder = barCount,
	}, bar)
	Ui.new("UITextSizeConstraint", { MaxTextSize = 18, MinTextSize = 9 }, b)
	Ui.new("UIPadding", { PaddingLeft = UDim.new(0, 6), PaddingRight = UDim.new(0, 6) }, b)
	b.Activated:Connect(click)
	b:GetPropertyChangedSignal("Visible"):Connect(fitBar)
	fitBar()
	return b
end

local lastTeam: string? = nil

local function teamOnClock(): any?
	local slot = state.draft and state.draft.slots[state.draft.current]
	local entry = slot and state.rosters and state.rosters[slot.team]
	return entry and entry.team
end

-- Logos that don't load (still in review, or taken down) fall back to the team's letters.
local checked: { [string]: boolean } = {}
local function checkLogos()
	local logos = {}
	for _, entry in state.rosters do
		local logo = Util.image(entry.team.Logo)
		if logo ~= "" and not checked[logo] then
			checked[logo] = true
			table.insert(logos, logo)
		end
	end
	if #logos == 0 then
		return
	end
	task.spawn(function()
		local missing = false
		ContentProvider:PreloadAsync(logos, function(id: string, status: Enum.AssetFetchStatus)
			if status == Enum.AssetFetchStatus.Failure then
				Ui.broken[id] = true
				missing = true
			end
		end)
		if missing then
			Screens.redraw()
			Signs.refresh()
			Panel.set(state)
		end
	end)
end

-- The controls appear as soon as the server says who this is. It can say so again later, when it finds out more.
local ready, myRole = false, "viewer"
local function setRole(role: string)
	myRole = role
	if ready then
		DraftRoom.admin = role == "admin"
		Panel.start(hud, role, addButton)
		if state.draft and state.rosters and state.prospects and state.screen then
			Panel.set(state)
			DraftRoom.set(state)
		end
	end
end

local function onState(channel: string, data: any)
	if channel == "moment" then
		if data.name == "pickIn" then
			local team = state.rosters and state.rosters[data.data.team].team
			if team then
				Screens.pickIn(team)
				Effects.pickIn(team)
				Effects.toast(hud, `The {team.Nick} pick is in`, Util.block(team))
			end
		elseif data.name == "reveal" then
			local team = state.rosters and state.rosters[data.data.team].team
			local last = state.draft and state.draft.lastPick
			if team and last then
				Effects.reveal(team)
				if data.data.id == tostring(player.UserId) then
					DraftRoom.close()
					Me.drafted(last, team)
				else
					Effects.toast(hud, `{string.lower(Util.ordinal(last.overall))} pick: {last.name} to {team.Nick}`, Util.block(team))
				end
			end
		elseif data.name == "lottery" then
			local entry = state.rosters and state.rosters[data.data.team]
			if entry then
				Effects.reveal(entry.team)
				LotteryShow.announce(entry.team, data.data.place)
				if data.data.place == 1 then
					Effects.toast(hud, `{entry.team.Name} win the first pick`, Util.block(entry.team))
				else
					Effects.toast(hud, `Pick {data.data.place}: {entry.team.Name}`, Util.block(entry.team))
				end
			end
		elseif data.name == "trade" then
			local from = state.rosters and state.rosters[data.data.from]
			local to = state.rosters and state.rosters[data.data.to]
			if from and to then
				Screens.trade(from.team, to.team, data.data.overall)
				Effects.trade(to.team)
				Effects.toast(hud, `Trade: pick {data.data.overall} goes to the {to.team.Nick}`, Util.block(to.team))
			end
		elseif data.name == "door" then
			Me.door(data.data)
		elseif data.name == "timeUp" then
			Effects.timeUp()
		elseif data.name == "tell" then
			Effects.toast(hud, data.data.text, Ui.color.accent)
		elseif data.name == "jersey" then
			local team = state.rosters and state.rosters[data.data.team].team
			if team then
				Effects.jersey(team)
				Effects.toast(hud, `{data.data.from} hands {data.data.to} the {team.Nick} jersey`, Util.block(team))
			end
		elseif data.name == "takeBack" then
			Screens.clearOverlay()
		end
		return
	end
	if channel == "role" then
		setRole(data)
		return
	end
	state[channel] = data
	if not (state.draft and state.rosters and state.prospects and state.screen) then
		return
	end
	if channel == "calls" then
		Screens.calls(state)
		DraftRoom.calls()
		return
	end
	if channel == "doors" then
		Panel.set(state)
		return
	end
	if channel == "choices" then
		DraftRoom.choices(state)
		return
	end
	checkLogos()
	Effects.on = state.screen.effects
	Effects.soundOn = state.screen.sounds
	Effects.music()
	Screens.set(state, channel)
	Panel.set(state)
	DraftRoom.set(state)
	Me.set(state)
	Signs.set(state)
	LotteryShow.set(state)
	JerseyShow.set(state)
	-- While teams are on the clock, the hall wears their color. Otherwise it's the league's.
	local team = teamOnClock()
	local key = if team and state.draft.phase ~= "setup" then team.Code else `league{state.screen.accent}`
	if key ~= lastTeam and not state.draft.pickIn and state.screen.main ~= "pick" then
		lastTeam = key
		if Config.Reveal.Lights and state.screen.effects then
			Effects.tint(if team and key == team.Code then Util.glow(team) else Util.color(state.screen.accent), 1, 1)
		end
	end
end

StateEvent.OnClientEvent:Connect(onState)

local function now(): number
	return workspace:GetServerTimeNow()
end

-- With StreamingEnabled the hall can arrive a moment after the player.
task.spawn(function()
	local hall = workspace:WaitForChild("DraftHall")
	Effects.setup(hall)
	for _, which in { "Main", "Left", "Right", "FarLeft", "FarRight" } do
		task.spawn(function()
			local part = hall:WaitForChild("Screens"):WaitForChild(which) :: BasePart
			Screens.attach(which, part)
			if state.screen and state.draft and state.rosters and state.prospects then
				Screens.set(state, "screen")
			end
		end)
	end
	for _, d in hall:GetDescendants() do
		Signs.add(d)
	end
	Signs.refresh()
	hall.DescendantAdded:Connect(function(d)
		Signs.add(d)
		if d:GetAttribute("Slot") then
			Signs.refresh()
		end
	end)
end)
Shared.ChildAdded:Connect(function(child)
	if child.Name == "Figure" then
		Screens.redraw()
	end
end)

for _ = 1, 5 do -- one lost answer shouldn't cost anyone the whole night
	local sent, ok, role = pcall(function()
		return ActionFunction:InvokeServer("hello")
	end)
	if sent and ok then
		if myRole == "viewer" then
			myRole = role
		end
		break
	end
	task.wait(1)
end
DraftRoom.admin = myRole == "admin"
DraftRoom.start(hud, addButton)
Me.start(hud, addButton, function(text, color)
	Effects.toast(hud, text, color)
end)
JerseyShow.start()
LotteryShow.start(hud, addButton, function(text, color)
	Effects.toast(hud, text, color)
end)
ScreenView.start(hud, addButton, function(text, color)
	Effects.toast(hud, text, color)
end)
ready = true
setRole(myRole)
if state.draft and state.rosters and state.prospects and state.screen then
	Panel.set(state)
	DraftRoom.set(state)
	Me.set(state)
	LotteryShow.set(state)
	JerseyShow.set(state)
end

-- ---------------------------------------------------------------- every frame
local lastSecond = -1
RunService.RenderStepped:Connect(function()
	local t = now()
	Screens.step(t)
	Panel.step(t)
	DraftRoom.step(t)
	if state.draft and state.draft.phase == "live" and not state.draft.pickIn then
		local left = math.ceil(Screens.timeLeft(t))
		if left ~= lastSecond then
			lastSecond = left
			if left > 0 and left <= 10 then
				Effects.play("Tick")
			end
		end
	end
end)
