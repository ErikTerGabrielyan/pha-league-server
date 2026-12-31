--!strict
-- The drafted player in 3D on the big screen: their own avatar, posed and in the team's jersey. The server builds it and leaves it
-- in DraftHall when the name is out. Until it's here and loaded, the ordinary Roblox picture shows.
local ContentProvider = game:GetService("ContentProvider")
local TweenService = game:GetService("TweenService")

local Shared = script.Parent
local Ui = require(Shared.Ui)

local Hero = {}

local FOV = 20
local loaded: { [Instance]: boolean } = setmetatable({}, { __mode = "k" }) :: any

local function find(id: string, code: string): Model?
	for _, m in Shared:GetChildren() do
		if m:IsA("Model") and m:GetAttribute("Hero") == id and m:GetAttribute("Team") == code then
			-- It may still be arriving piece by piece.
			return if #m:GetDescendants() >= (m:GetAttribute("Pieces") or 0) then m else nil
		end
	end
	return nil
end

-- From mid-thigh to the top of whatever is highest, with room for elbows.
local function frame(model: Model, root: CFrame, shape: number): (number, number)
	local feet = model:GetAttribute("Feet") or 3
	local bottom, top, wide = -feet * 0.62, 1.5, 1.5
	local crown = 1.5
	for _, p in model:GetDescendants() do
		if p:IsA("BasePart") and p.Transparency < 1 then
			local rel = root:ToObjectSpace(p.CFrame)
			local half = p.Size / 2
			local function reach(axis: string): number
				return math.abs((rel.RightVector :: any)[axis]) * half.X + math.abs((rel.UpVector :: any)[axis]) * half.Y + math.abs((rel.LookVector :: any)[axis]) * half.Z
			end
			if p.Parent == model then
				top = math.max(top, rel.Position.Y + reach("Y"))
				wide = math.max(wide, math.abs(rel.Position.X) + reach("X"))
			else
				crown = math.max(crown, rel.Position.Y + reach("Y")) -- hats and hair
			end
		end
	end
	top = math.max(top, math.min(crown, top + 1)) + 0.25
	local tall = math.max(top - bottom, (wide * 2 + 0.3) / shape)
	return bottom + tall / 2, tall
end

-- Puts the avatar over its picture. Call the result every frame.
function Hero.over(picture: ImageLabel, parent: Instance, x: number, y: number, w: number, h: number, id: string, code: string): () -> ()
	local view: ViewportFrame? = nil
	local camera: Camera? = nil
	local root, middle, tall = CFrame.identity, 0, 6
	local function show(source: Model)
		local v = Ui.new("ViewportFrame", {
			Name = "Hero",
			BackgroundTransparency = 1,
			Position = UDim2.fromOffset(x, y),
			Size = UDim2.fromOffset(w, h),
			Ambient = Color3.fromRGB(165, 165, 172),
			LightColor = Color3.new(1, 1, 1),
			LightDirection = Vector3.new(-1, -1, 1),
			ImageTransparency = 1,
		}, parent)
		local world = Ui.new("WorldModel", {}, v)
		local model = source:Clone()
		for _, d in model:GetDescendants() do
			if d:IsA("BasePart") then
				d.Anchored = true
			end
		end
		model.Parent = world
		root = (model:FindFirstChild("HumanoidRootPart") :: BasePart).CFrame
		middle, tall = frame(model, root, w / h)
		local c = Ui.new("Camera", { FieldOfView = FOV }, v)
		v.CurrentCamera = c
		view, camera = v, c
		if loaded[source] then -- the card was only redrawn
			v.ImageTransparency, picture.Visible = 0, false
			return
		end
		task.spawn(function()
			pcall(function()
				ContentProvider:PreloadAsync({ model })
			end)
			loaded[source] = true
			if v.Parent then
				local fade = TweenInfo.new(0.35)
				TweenService:Create(v, fade, { ImageTransparency = 0 }):Play()
				TweenService:Create(picture, fade, { ImageTransparency = 1 }):Play()
			end
		end)
	end
	return function()
		if not view then
			local source = find(id, code)
			if not source then
				return
			end
			show(source)
		end
		if camera then
			-- Avatars face -Z. The camera drifts a little, so it doesn't look like a cardboard cutout.
			local away = tall / 2 / math.tan(math.rad(FOV / 2))
			local at = root * CFrame.new(0, middle, 0)
			camera.CFrame = at * CFrame.Angles(0, math.rad(math.sin(os.clock() * 0.6) * 7), 0) * CFrame.new(0, 0, -away) * CFrame.Angles(0, math.pi, 0)
		end
	end
end

return Hero
