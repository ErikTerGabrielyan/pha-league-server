--!strict
-- What each person in the hall gets for themselves: the big moment when they're picked, a way to their team's section,
-- and choosing the position teams see.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local Shared = script.Parent
local Config = require(Shared.Config) :: any
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local Who = require(Shared.Who)
local C = Ui.color
local ActionFunction = Shared:WaitForChild("Remotes"):WaitForChild("Action") :: RemoteFunction

local Me = {}

local state: any = nil
local gui: ScreenGui
local toast: (string, Color3) -> ()
local seatButton: TextButton? = nil
local crowdButton: TextButton? = nil
local STAGE = Vector3.new(0, 45, -106) -- the middle of the main screen
local positionButton: TextButton? = nil
local card: Frame? = nil
local chooser: Frame? = nil

local function ask(name: string, arg: any?, after: (() -> ())?)
	task.spawn(function()
		local sent, ok, text = pcall(function()
			return ActionFunction:InvokeServer(name, arg)
		end)
		if not sent then
			toast("That didn't reach the server. Try again.", C.bad)
		elseif text then
			toast(text, if ok then C.good else C.bad)
		end
		if sent and ok and after then
			after()
		end
	end)
end

-- The camera keeps its direction when someone is moved, which could leave them looking at the back wall from their seat.
local function faceStage()
	local character = Players.LocalPlayer.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not humanoid or not root then
		return
	end
	local patience = 1
	while not humanoid.Sit and patience > 0 do -- the seat is on its way from the server
		patience -= task.wait()
	end
	local camera = workspace.CurrentCamera
	if humanoid.Sit and camera and camera.CameraType == Enum.CameraType.Custom then
		local eye = root.Position + Vector3.new(0, 2, 0)
		local goal = STAGE
		if humanoid.SeatPart and humanoid.SeatPart.Parent and humanoid.SeatPart.Parent.Name == "Seats" then
			-- Never looking up from the rows: that would swing the camera down behind the seats.
			eye += humanoid.CameraOffset
			goal = Vector3.new(STAGE.X, math.min(STAGE.Y, eye.Y), STAGE.Z)
		end
		local way = (goal - eye).Unit
		-- On phones Roblox turns the camera back to where it was on the next frame, unless it's ours for that frame. Nothing
		-- here can stop in between, so it always goes back to Roblox, even if they stand up or respawn right then.
		camera.CameraType = Enum.CameraType.Scriptable
		camera.CFrame = CFrame.lookAt(eye - way * 11, eye + way)
		RunService.RenderStepped:Wait()
		camera.CameraType = Enum.CameraType.Custom
	end
end

local function button(parent: Instance, text: string, x: number, y: number, w: number, h: number, color: Color3, click: () -> ()): TextButton
	local b = Ui.new("TextButton", {
		Text = text, Position = UDim2.fromOffset(x, y), Size = UDim2.fromOffset(w, h), BorderSizePixel = 0, BackgroundColor3 = color,
		TextColor3 = Util.ink(color), FontFace = Ui.fonts.bold, TextSize = 26, AutoButtonColor = true,
	}, parent)
	b.Activated:Connect(click)
	return b
end

local function closeCard()
	if card then
		card:Destroy()
		card = nil
	end
end

-- "Welcome to the team", for the player who was just picked.
function Me.drafted(last: any, team: any)
	closeCard()
	local w, h = 620, 300
	local f = Ui.box(gui, 0, 0, w, h, Util.block(team))
	card = f
	f.Name = "Drafted"
	f.Active = true
	f.ZIndex = 4
	f.AnchorPoint = Vector2.new(0.5, 1)
	f.Position = UDim2.new(0.5, 0, 1, h + 20)
	f.ClipsDescendants = true
	local ink = Util.ink(Util.block(team))
	Ui.box(f, 0, 170, w, h - 170, C.panel)
	Ui.crest(f, 24, 20, 130, team, Util.block(team))
	Ui.text(f, { Text = `{Util.ordinal(last.overall)} OVERALL PICK`, X = 176, Y = 22, W = 420, Size = 36, Color = ink })
	Ui.text(f, { Text = "YOU'VE BEEN DRAFTED", X = 176, Y = 58, W = 420, Size = 62, Color = ink, Fit = true })
	Ui.text(f, { Text = `Welcome to the {team.Name}{if last.byName then `. Picked by {last.byName}` else ""}.`, X = 176, Y = 122, W = 420, Size = 28, Color = ink, Weight = "medium", Fit = true })
	button(f, "Go on stage", 24, 190, 280, 54, C.accent, function()
		ask("stage")
	end)
	button(f, "Sit with your team", 316, 190, 280, 54, C.dark, function()
		ask("section", nil, faceStage)
		closeCard()
	end)
	local close = button(f, "Close", 24, 254, 572, 32, C.light, closeCard)
	close.TextSize = 20
	for _, t in gui:GetChildren() do -- a notice that's already up would sit on the buttons
		if t.Name == "Toast" then
			t:Destroy()
		end
	end
	TweenService:Create(f, TweenInfo.new(0.7, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Position = UDim2.new(0.5, 0, 1, -64) }):Play()
end

local function toggleChooser()
	if chooser then
		chooser:Destroy()
		chooser = nil
		return
	end
	local options = Config.Draft.Positions
	local w = 300
	local f = Ui.box(gui, 0, 0, w, 58 + #options * 44, C.bg)
	chooser = f
	f.Name = "Positions"
	f.ZIndex = 4
	f.AnchorPoint = Vector2.new(0.5, 1)
	f.Position = UDim2.new(0.5, 0, 1, -58)
	Ui.text(f, { Text = "What do you like to play?", X = 14, Y = 10, W = w - 28, Size = 28, Fit = true })
	for i, option in options do
		button(f, option, 14, 48 + (i - 1) * 44, w - 28, 38, C.light, function()
			ask("position", option)
			toggleChooser()
		end)
	end
end

function Me.set(newState: any)
	state = newState
	local id = Players.LocalPlayer.UserId
	local code = Who.teamOf(state.rosters, id)
	local onBoard = false
	for _, p in state.prospects do
		if p.id == tostring(id) then
			onBoard = true
			if positionButton then
				positionButton.Text = if p.position then `Plays: {p.position}` else "Set your position"
			end
		end
	end
	if seatButton then
		local section = code ~= nil and table.find(state.draft.sections, code) ~= nil
		seatButton.Visible = section
		if crowdButton then
			crowdButton.Visible = not section
		end
	end
	if positionButton then
		positionButton.Visible = onBoard
	end
end

-- In the rows, the seats behind sit right where the camera wants to be, so it goes up over them.
local function raiseInRows(character: Model)
	local humanoid = character:WaitForChild("Humanoid", 10) :: Humanoid?
	if not humanoid then
		return
	end
	local function look()
		local seat = humanoid.SeatPart
		local rows = seat ~= nil and seat.Parent ~= nil and seat.Parent.Name == "Seats"
		humanoid.CameraOffset = if rows then Vector3.new(0, 4, 0) else Vector3.zero
	end
	humanoid:GetPropertyChangedSignal("SeatPart"):Connect(look)
	look()
end

function Me.start(screen: ScreenGui, addButton: (string, () -> ()) -> TextButton, say: (string, Color3) -> ())
	gui = screen
	toast = say
	local me = Players.LocalPlayer
	me.CharacterAdded:Connect(raiseInRows)
	if me.Character then
		task.spawn(raiseInRows, me.Character)
	end
	seatButton = addButton("Go to your section", function()
		ask("section", nil, faceStage)
	end);
	(seatButton :: TextButton).Visible = false
	crowdButton = addButton("Take a seat", function()
		ask("crowd", nil, faceStage)
	end)
	positionButton = addButton("Set your position", toggleChooser);
	(positionButton :: TextButton).Visible = false
end

return Me
