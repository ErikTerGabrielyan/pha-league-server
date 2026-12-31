--!strict
-- FBL draft hall, client side: keeps the latest state and hands it to the screens, the effects and the panel.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local Shared = script.Parent
local Config = require(Shared:WaitForChild("Config")) :: any
local Effects = require(Shared:WaitForChild("Effects"))
local Panel = require(Shared:WaitForChild("Panel"))
local Screens = require(Shared:WaitForChild("Screens"))
local Signs = require(Shared:WaitForChild("Signs"))
local Ui = require(Shared:WaitForChild("Ui"))
local Util = require(Shared:WaitForChild("Util"))
local Remotes = Shared:WaitForChild("Remotes")
local StateEvent = Remotes:WaitForChild("State") :: RemoteEvent
local ActionFunction = Remotes:WaitForChild("Action") :: RemoteFunction

local player = Players.LocalPlayer
local state: any = {}
local hud = Ui.new("ScreenGui", { Name = "DraftHud", ResetOnSpawn = false, DisplayOrder = 5, ZIndexBehavior = Enum.ZIndexBehavior.Sibling }, player:WaitForChild("PlayerGui"))

local lastTeam: string? = nil

local function teamOnClock(): any?
	local slot = state.draft and state.draft.slots[state.draft.current]
	local entry = slot and state.rosters and state.rosters[slot.team]
	return entry and entry.team
end

local function onState(channel: string, data: any)
	if channel == "moment" then
		if data.name == "pickIn" then
			local team = state.rosters and state.rosters[data.data.team].team
			if team then
				Screens.pickIn(team)
				Effects.pickIn(team)
				Effects.toast(hud, `The {team.Nick} pick is in`, Util.glow(team))
			end
		elseif data.name == "reveal" then
			local team = state.rosters and state.rosters[data.data.team].team
			local last = state.draft and state.draft.lastPick
			if team and last then
				Effects.reveal(team)
				Effects.toast(hud, `{Util.ordinal(last.overall)} pick: {last.name} to {team.Nick}`, Util.glow(team))
			end
		elseif data.name == "timeUp" then
			Effects.timeUp()
		elseif data.name == "takeBack" then
			Screens.clearOverlay()
		end
		return
	end
	state[channel] = data
	if not (state.draft and state.rosters and state.prospects and state.screen) then
		return
	end
	Effects.on = state.screen.effects
	Effects.soundOn = state.screen.sounds
	Effects.music()
	Screens.set(state, channel)
	Panel.set(state)
	Signs.set(state)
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
	for _, which in { "Main", "Left", "Right" } do
		task.spawn(function()
			local part = hall:WaitForChild("Screens"):WaitForChild(which) :: BasePart
			Screens.attach(which, part)
			if state.screen and state.draft and state.rosters and state.prospects then
				Screens.set(state, "screen")
			end
		end)
	end
	-- Table signs: the first tables belong to the teams in the draft, in order.
	local function signs(folder: string, name: string, add: (BasePart) -> ())
		local where = hall:WaitForChild(folder)
		local function look(d: Instance)
			if d:IsA("BasePart") and d.Name == name then
				add(d)
			end
		end
		for _, d in where:GetDescendants() do
			look(d)
		end
		where.DescendantAdded:Connect(look)
	end
	signs("Tables", "Sign", Signs.table)
	signs("Jerseys", "TeamSign", Signs.jersey)
	if state.rosters then
		Signs.set(state)
	end
end)
Shared.ChildAdded:Connect(function(child)
	if child.Name == "Figure" then
		Screens.redraw()
	end
end)

local ok, _, role = pcall(function()
	return ActionFunction:InvokeServer("hello")
end)
Panel.start(hud, if ok and role then role else "viewer")
if state.draft and state.rosters and state.prospects and state.screen then
	Panel.set(state)
end

-- ---------------------------------------------------------------- every frame
local lastSecond = -1
RunService.RenderStepped:Connect(function()
	local t = now()
	Screens.step(t)
	Panel.step(t)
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
