--!strict
-- The Screens button: a still, straight-on view of all five big screens, and from there any one of them up close.
-- It only moves this player's camera. Their character stays where it is, and so do all their windows, so an owner on the
-- clock can still make the pick.
local Players = game:GetService("Players")
local GuiService = game:GetService("GuiService")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")

local Shared = script.Parent
local LotteryShow = require(Shared.LotteryShow)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

local ScreenView = {}

-- From left to right, as the seats see them.
local ORDER = { "FarLeft", "Left", "Main", "Right", "FarRight" }
local LABEL = { All = "All screens", FarLeft = "Far left", Left = "Left", Main = "Main", Right = "Right", FarRight = "Far right" }
local BACK = 200 -- as far back as there's nothing in the way
local TOP, BOTTOM = 50, 116 -- pixels kept clear for Roblox's own buttons, and for ours
local ROW = 40

local gui: ScreenGui
local openButton: TextButton
local toast: (string, Color3) -> ()
local shown: string? = nil -- "All", the name of a screen, or nothing
local overlay: TextButton? = nil
local picks: { [string]: TextButton } = {}
local from: CFrame, fromFov, movedAt = CFrame.identity, 70, 0
local before = 70 -- the player's own field of view
local FOV, WIDEST, MOVE = 70, 100, 0.45

local function screens(): { [string]: BasePart }
	local hall = workspace:FindFirstChild("DraftHall")
	local all = hall and hall:FindFirstChild("Screens")
	local found = {}
	for _, name in ORDER do
		local part = all and all:FindFirstChild(name)
		if part and part:IsA("BasePart") then
			found[name] = part
		end
	end
	return found
end

-- Straight in front of whatever has to be in the picture, and as close as it can be with all of it clear of the buttons.
-- How much of the bottom of the picture our buttons take. Phones push them up from the edge, each by its own amount, so
-- this goes by where they really are.
local function below(height: number): number
	local row = overlay and overlay:FindFirstChild("Picks") :: Frame?
	if not row or row.AbsoluteSize.Y < 1 then
		return BOTTOM
	end
	local top = GuiService:GetGuiInset().Y + row.AbsolutePosition.Y
	return math.clamp(height - top + 10, BOTTOM, height * 0.45)
end

-- Returns where the camera goes and its field of view.
local function goal(which: string): (CFrame?, number)
	local found = screens()
	local main = found[if which == "All" then "Main" else which]
	local view = workspace.CurrentCamera.ViewportSize
	if not main or view.X < 1 or view.Y < 1 then
		return nil, FOV
	end
	local bottom = below(view.Y)
	local parts = if which == "All" then found else { [which] = main }
	local frame = main.CFrame -- its back is towards the seats
	local low, high = math.huge, -math.huge
	local corners = {}
	for _, p in parts do
		for _, x in { -0.5, 0.5 } do
			for _, y in { -0.5, 0.5 } do
				local at = frame:PointToObjectSpace((p.CFrame * CFrame.new(p.Size.X * x, p.Size.Y * y, 0)).Position)
				table.insert(corners, at)
				low, high = math.min(low, at.Y), math.max(high, at.Y)
			end
		end
	end
	local middle, room = (low + high) / 2, math.max((view.Y - TOP - bottom) / view.Y, 0.3)
	local fov, tall, far, limit = FOV, 0, 0, 0
	while true do
		tall, far = math.tan(math.rad(fov / 2)), 0
		local wide = tall * view.X / view.Y
		for _, at in corners do
			far = math.max(far, at.Z + math.abs(at.X) / (wide * 0.97), at.Z + math.abs(at.Y - middle) / (tall * room))
		end
		-- The seats rise towards the back, so a camera that sits lower, like on a phone, can't go as far without being in them.
		local y = main.Position.Y + middle - far * tall * (bottom - TOP) / view.Y
		limit = math.min(BACK, 52 + 2.5 * y) - main.Position.Z
		if far <= limit or fov >= WIDEST then
			break
		end
		fov += 1 -- squarer pictures, like a tablet's, need a wider view to fit them all from inside the building
	end
	far = math.min(far, limit) -- a phone held upright can't, so that one shows what fits
	-- A little lower, so the picture sits above the buttons.
	return frame * CFrame.new(0, middle - far * tall * (bottom - TOP) / view.Y, far), fov
end

local function paint()
	for name, b in picks do
		local on = name == shown
		b.BackgroundColor3 = if on then C.accent else C.dark
		b.TextColor3 = Util.ink(b.BackgroundColor3)
	end
end

local function look(which: string)
	local camera = workspace.CurrentCamera
	from, fromFov, movedAt = camera.CFrame, camera.FieldOfView, os.clock()
	shown = which
	paint()
end

-- keep: somebody else has the camera now, so it isn't handed back.
function ScreenView.close(keep: boolean?)
	if not shown then
		return
	end
	shown = nil
	picks = {}
	if overlay then
		overlay:Destroy()
		overlay = nil
	end
	openButton.Text = "Screens"
	openButton.BackgroundColor3, openButton.TextColor3 = C.dark, C.white
	local camera = workspace.CurrentCamera
	camera.FieldOfView = before
	if not keep then
		-- Roblox doesn't point the camera at the new character when somebody respawns with this open.
		local character = Players.LocalPlayer.Character
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			camera.CameraSubject = humanoid
		end
		camera.CameraType = Enum.CameraType.Custom
	end
end

-- Which screen is under this spot of the picture, if any.
local function under(x: number, y: number): string?
	local ray = workspace.CurrentCamera:ScreenPointToRay(x, y)
	local best, near = nil, math.huge
	for name, p in screens() do
		local a, way = p.CFrame:PointToObjectSpace(ray.Origin), p.CFrame:VectorToObjectSpace(ray.Direction)
		if math.abs(way.Z) > 1e-4 then
			local t = -a.Z / way.Z
			local at = a + way * t
			if t > 0 and t < near and math.abs(at.X) <= p.Size.X / 2 and math.abs(at.Y) <= p.Size.Y / 2 then
				best, near = name, t
			end
		end
	end
	return best
end

-- The row of names sits just over the buttons at the bottom, and gets narrower on a phone.
local function layout()
	local row = overlay and overlay:FindFirstChild("Picks") :: Frame?
	if row then
		local width = math.min(workspace.CurrentCamera.ViewportSize.X - 24, 900)
		row.Size = UDim2.fromOffset(width, ROW)
		for _, b in picks do
			b.Size = UDim2.fromOffset((width - 30) / 6, ROW)
		end
	end
end

function ScreenView.open(which: string?)
	if LotteryShow.drawing() then
		toast("You're at the bowl. Draw your ball first.", C.accent)
		return
	elseif not screens().Main then
		toast("The screens are still loading. Try again in a moment.", C.accent)
		return
	end
	LotteryShow.look(false)
	if not shown then
		before = workspace.CurrentCamera.FieldOfView
		-- Behind every other window, and it catches taps on the screens themselves.
		local back = Ui.new("TextButton", { Name = "ScreenView", Text = "", BackgroundTransparency = 1, AutoButtonColor = false, Size = UDim2.fromScale(1, 1), ZIndex = 0 }, gui)
		overlay = back
		back.Activated:Connect(function(input)
			if not input or input.Position == nil then
				return
			end
			local name = under(input.Position.X, input.Position.Y)
			if shown ~= "All" then
				look("All")
			elseif name then
				look(name)
			end
		end)
		local row = Ui.new("Frame", { Name = "Picks", BackgroundTransparency = 1, AnchorPoint = Vector2.new(0.5, 1), Position = UDim2.new(0.5, 0, 1, -54) }, back)
		Ui.new("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, HorizontalAlignment = Enum.HorizontalAlignment.Center, Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }, row)
		for i, name in { "All", table.unpack(ORDER) } do
			local b = Ui.new("TextButton", {
				Name = name, Text = LABEL[name], BorderSizePixel = 0, FontFace = Ui.fonts.bold, TextScaled = true, LayoutOrder = i,
			}, row)
			Ui.new("UITextSizeConstraint", { MaxTextSize = 20, MinTextSize = 9 }, b)
			Ui.new("UIPadding", { PaddingLeft = UDim.new(0, 6), PaddingRight = UDim.new(0, 6) }, b)
			b.Activated:Connect(function()
				look(name)
			end)
			picks[name] = b
		end
		layout()
		openButton.Text = "Back to the hall"
		openButton.BackgroundColor3, openButton.TextColor3 = C.accent, Util.ink(C.accent)
	end
	look(which or "All")
end

local function step()
	if not shown then
		return
	elseif LotteryShow.hasCamera() then -- called up to the bowl, or watching it up close
		ScreenView.close(true)
		return
	end
	local at, fov = goal(shown)
	if at then
		local camera = workspace.CurrentCamera
		local k = math.clamp((os.clock() - movedAt) / MOVE, 0, 1)
		k = k * k * (3 - 2 * k)
		camera.CameraType = Enum.CameraType.Scriptable -- every frame, because Roblox takes it back after a respawn
		camera.FieldOfView = fromFov + (fov - fromFov) * k
		camera.CFrame = from:Lerp(at, k)
	end
end

function ScreenView.start(screen: ScreenGui, addButton: (string, () -> ()) -> TextButton, say: (string, Color3) -> ())
	gui, toast = screen, say
	openButton = addButton("Screens", function()
		if shown then
			ScreenView.close()
		else
			ScreenView.open()
		end
	end)
	workspace.CurrentCamera:GetPropertyChangedSignal("ViewportSize"):Connect(layout)
	RunService.RenderStepped:Connect(step)
	UserInputService.InputBegan:Connect(function(input, typing)
		if shown and not typing and input.KeyCode == Enum.KeyCode.ButtonB then
			ScreenView.close()
		end
	end)
end

return ScreenView
