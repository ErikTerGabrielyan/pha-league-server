--!strict
-- Lights, confetti, jets and sound for the big moments. Runs on each client, so it never slows the server.
local Debris = game:GetService("Debris")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")

local Shared = script.Parent
local Config = require(Shared.Config) :: any
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)

local Effects = {}

local hall: Instance? = nil
local glowParts: { BasePart } = {}
local lights: { Light } = {}
local beams: { Beam } = {}
local confetti: { ParticleEmitter } = {}
local jets: { ParticleEmitter } = {}
local base: { [Light]: number } = {}
local sounds: { [string]: Sound } = {}

Effects.on = true
Effects.soundOn = true

function Effects.setup(model: Instance)
	hall = model
	local function add(d: Instance)
		if d:IsA("BasePart") and d:HasTag("DraftGlow") then
			table.insert(glowParts, d)
		elseif d:IsA("Light") and d:HasTag("DraftLight") then
			table.insert(lights, d)
			base[d] = d.Brightness
		elseif d:IsA("Beam") then
			table.insert(beams, d)
		elseif d:IsA("ParticleEmitter") then
			table.insert(if d.Name == "Confetti" then confetti else jets, d)
		end
	end
	for _, d in model:GetDescendants() do
		add(d)
	end
	model.DescendantAdded:Connect(add)
	for name, id in Config.Sounds do
		if type(id) == "string" and id ~= "" then
			sounds[name] = Ui.new("Sound", { Name = "Draft" .. name, SoundId = id, Volume = 0.6 }, SoundService)
		end
	end
	if sounds.Music then
		sounds.Music.Looped = true
		sounds.Music.Volume = Config.Sounds.MusicVolume
	end
end

local function play(name: string)
	if Effects.soundOn and sounds[name] then
		sounds[name]:Play()
	end
end
Effects.play = play

function Effects.music()
	local m = sounds.Music
	if m then
		if Effects.soundOn and not m.IsPlaying then
			m:Play()
		elseif not Effects.soundOn and m.IsPlaying then
			m:Stop()
		end
	end
end

-- The painted trim in one color. The light only leans toward it, so the hall stays lit like an arena.
function Effects.tint(color: Color3, seconds: number, level: number?)
	local info = TweenInfo.new(seconds, Enum.EasingStyle.Sine, Enum.EasingDirection.Out)
	for _, p in glowParts do
		TweenService:Create(p, info, { Color = color }):Play()
	end
	for _, l in lights do
		-- The stage stays readable while the hall dims: the owner is walking up.
		local stage = l:HasTag("StageLight")
		TweenService:Create(l, info, { Color = color:Lerp(Color3.new(1, 1, 1), if stage then 0.92 else 0.8), Brightness = base[l] * (if stage then math.max(level or 1, 0.7) else level or 1) }):Play()
	end
	for _, b in beams do
		b.Color = ColorSequence.new(color:Lerp(Color3.new(1, 1, 1), 0.8))
	end
end

function Effects.pickIn(team: any)
	play("PickIn")
	if Effects.on and Config.Reveal.Lights then
		Effects.tint(Util.glow(team), 0.5, 0.25)
	end
end

function Effects.reveal(team: any)
	play("Reveal")
	if not Effects.on then
		return
	end
	local glow = Util.glow(team)
	if Config.Reveal.Lights then
		Effects.tint(Color3.new(1, 1, 1), 0.05, 2.2)
		task.delay(0.12, Effects.tint, glow, 1.2, 1)
	end
	if Config.Reveal.Confetti then
		local colors = { glow, Color3.new(1, 1, 1), Util.color(team.Primary), Util.color(team.Secondary) }
		for i, e in confetti do
			e.Color = ColorSequence.new(colors[(i - 1) % #colors + 1])
			e:Emit(60)
		end
		task.delay(0.7, function()
			for _, e in confetti do
				e:Emit(35)
			end
		end)
	end
	if Config.Reveal.Jets then
		for _, e in jets do
			e:Emit(45)
		end
	end
end

-- A burst when a jersey is handed over.
function Effects.jersey(team: any)
	play("Jersey")
	if Effects.on and Config.Reveal.Confetti then
		for _, e in confetti do
			e.Color = ColorSequence.new(Util.glow(team))
			e:Emit(12)
		end
	end
end

function Effects.trade(team: any)
	play("TimeUp")
	if Effects.on and Config.Reveal.Lights then
		Effects.tint(Util.glow(team), 0.6, 1.2)
	end
end

function Effects.timeUp()
	play("TimeUp")
	if Effects.on and hall then
		for _, p in glowParts do
			local before = p.Color
			p.Color = Ui.color.bad
			TweenService:Create(p, TweenInfo.new(0.9), { Color = before }):Play()
		end
	end
end

-- A short line at the top of this player's own screen, for anyone not looking at the big one.
function Effects.toast(gui: ScreenGui, text: string, color: Color3)
	local t = Ui.box(gui, 0, 0, 420, 50, Ui.color.dark)
	-- Just above the buttons, clear of the big screen.
	t.Name = "Toast"
	t.AnchorPoint = Vector2.new(0.5, 1)
	t.Position = UDim2.new(0.5, 0, 1, 60)
	-- Clear of the buttons on whatever is open: above the "you've been drafted" card, or above the pick window.
	local card, room = gui:FindFirstChild("Drafted") :: Frame?, gui:FindFirstChild("DraftRoom") :: Frame?
	local goal = UDim2.new(0.5, 0, 1, -58)
	if card then
		goal = UDim2.new(0.5, 0, 1, -74 - card.Size.Y.Offset)
	elseif room and room.Visible then
		t.Position = UDim2.new(0.5, 0, 0, -10)
		goal = UDim2.new(0.5, 0, 0, 58)
	end
	if not card and not (room and room.Visible) and gui:FindFirstChild("ScreenView") then
		goal = UDim2.new(0.5, 0, 1, -102) -- over the names of the screens as well
	end
	t.ZIndex = 5
	Ui.box(t, 0, 0, 10, 50, color)
	Ui.text(t, { Text = text, X = 20, Y = 0, W = 390, H = 50, Size = 30, Color = Ui.color.white, Weight = "medium", Align = "Center", Fit = true })
	TweenService:Create(t, TweenInfo.new(0.4, Enum.EasingStyle.Quint, Enum.EasingDirection.Out), { Position = goal }):Play()
	Debris:AddItem(t, 5)
end

return Effects
