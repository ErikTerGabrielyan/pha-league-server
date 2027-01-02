-- For a private TEST copy of the Team Facility only: takes out the files that belong to FBL or to GoatedErik, so Roblox
-- has fewer (hopefully no) permissions to ask about. Run once in Edit mode, after facility-install.lua.
-- It also takes out folders no script uses (old kit room, script backups, removed stadium pieces) and sounds by other people.
-- What changes: the old FBL logo, a drawn arrow, flat boards instead of four stadium unions, Roblox's own animation for the Sign, three
-- armbands without their shape, and Kyoto in another team's kit. A few clicks and the shot clock's ticking are silent.
-- Everything else plays the same.
if not workspace:GetAttribute("TeamFacility") then error("This isn't a Team Facility copy.") end
if game.PlaceId == 81668714713302 or game.PlaceId == 96699571540327 then error("This is the real place.") end
local SWAP = {
	["135531523389532"] = "7225375255", -- new logo -> the old one
	["rbxassetid://89547814920331"] = "", -- the arrow image: the script then draws its own badge
	["92023364338641"] = "5999281035", ["138488921870064"] = "5999281035", ["119611786509427"] = "5999281035",
	["102480728744108"] = "5999274347", ["124487570395095"] = "5999274347", ["131197271091648"] = "5999274347",
}
for _, id in ipairs({"1238528678", "1595977254", "177266782", "178104980", "4163275756", "917942453", "344101086"}) do SWAP["rbxassetid://" .. id] = "" end
local removed = 0
for _, f in ipairs({{"ReplicatedStorage", "UndergroundKits"}, {"ServerStorage", "GameDirectorBackups"}, {"ServerStorage", "StadiumRemovedParts"}, {"ServerStorage", "LeagueReference"}}) do
	local o = game:GetService(f[1]):FindFirstChild(f[2])
	if o then removed += #o:GetDescendants() o:Destroy() end
end
local function plain(s, a, b)
	local parts, at = {}, 1
	while true do
		local i, j = string.find(s, a, at, true)
		if not i then break end
		table.insert(parts, string.sub(s, at, i - 1))
		at = j + 1
	end
	return #parts > 0 and table.concat(parts, b) .. b .. string.sub(s, at) or s
end
local scripts, boards, shapes = 0, 0, 0
for _, root in ipairs({"Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer", "Teams"}) do
	for _, o in ipairs(game:GetService(root):GetDescendants()) do
		if o:IsA("LuaSourceContainer") then
			local s = o.Source
			for a, b in pairs(SWAP) do s = plain(s, a, b) end
			if s ~= o.Source then o.Source = s scripts += 1 end
		elseif o:IsA("UnionOperation") then
			local band = string.find(o:GetFullName(), "Armband", 1, true)
			if band then
				shapes += 1
				o:Destroy()
			elseif o.Name == "Union" and o.Parent and o.Parent.Name == "Stadium" or o.Name == "Handle" and o.Parent and (o.Parent.Name == "GK Speed" or o.Parent.Name == "Blocker") then
				local p = Instance.new("Part")
				p.Name, p.Anchored, p.Size, p.CFrame, p.Color, p.Material = o.Name, o.Anchored, o.Size, o.CFrame, o.Color, o.Material
				p.Transparency, p.CanCollide, p.CastShadow = o.Transparency, o.CanCollide, o.CastShadow
				for _, c in ipairs(o:GetChildren()) do c.Parent = p end
				p.Parent = o.Parent
				o:Destroy()
				boards += 1
			end
		elseif o:IsA("Sound") and string.find(tostring(o.AudioContent.Uri), "344101086", 1, true) then
			o.AudioContent = Content.none
		elseif o:IsA("Animation") and o.Name == "Equip" and string.find(o:GetFullName(), "Sign", 1, true) then
			o.AnimationContent = Content.fromUri("rbxassetid://182393478") -- Roblox's own "holding a tool"
		end
	end
end
return "light: " .. removed .. " unused objects, " .. scripts .. " scripts, " .. boards .. " boards, " .. shapes .. " armband shapes"
