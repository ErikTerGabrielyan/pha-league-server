--!strict
-- Small helpers shared by the server and the clients.
local Util = {}

function Util.color(hex: string?, fallback: Color3?): Color3
	local h = if hex then string.match(hex, "^#?(%x%x%x%x%x%x)$") else nil
	if not h then
		return fallback or Color3.new(1, 1, 1)
	end
	local n = tonumber(h, 16) :: number
	return Color3.fromRGB(math.floor(n / 65536) % 256, math.floor(n / 256) % 256, n % 256)
end

-- How bright a color looks, 0 to 1.
function Util.luma(c: Color3): number
	return 0.299 * c.R + 0.587 * c.G + 0.114 * c.B
end

-- Black or white text, whichever reads better on this color.
function Util.ink(c: Color3): Color3
	return if Util.luma(c) > 0.58 then Color3.fromRGB(20, 20, 20) else Color3.new(1, 1, 1)
end

-- Text in a team's color that still reads on the dark screen: whichever team color is brighter, lifted if both are dark.
function Util.glow(team: any): Color3
	local a, b = Util.color(team.Primary), Util.color(team.Secondary)
	local function sat(c: Color3): number
		local _, s, v = c:ToHSV()
		return s * v
	end
	local best = if Util.luma(a) >= 0.22 and sat(a) >= 0.35 then a elseif Util.luma(b) >= 0.22 then b else a
	if Util.luma(best) < 0.22 then
		best = best:Lerp(Color3.new(1, 1, 1), 0.45)
	end
	return best
end

-- The team's color for text and lines on the dark panels: its glow if that's light enough to read, otherwise a colorful
-- second color, otherwise the glow made lighter.
function Util.bright(team: any): Color3
	local glow, second = Util.glow(team), Util.color(team.Secondary)
	if Util.luma(glow) >= 0.32 then
		return glow
	end
	local _, s, v = second:ToHSV()
	if Util.luma(second) >= 0.32 and s * v >= 0.35 then
		return second
	end
	while Util.luma(glow) < 0.32 do
		glow = glow:Lerp(Color3.new(1, 1, 1), 0.1)
	end
	return glow
end

-- The team's color for solid blocks: the main color, or the second for teams in black, which would vanish on charcoal.
function Util.block(team: any): Color3
	local a, b = Util.color(team.Primary), Util.color(team.Secondary)
	local _, gray = a:ToHSV()
	local dark = Util.luma(a) < 0.13 or (gray < 0.2 and Util.luma(a) < 0.2) -- black, or the grays the screens are made of
	local c = if dark and Util.luma(b) > 0.25 then b else a
	local h, s, v = c:ToHSV()
	if h > 0.25 and h < 0.45 and s > 0.9 and v > 0.9 then
		c = c:Lerp(Color3.new(), 0.25) -- a whole wall of pure green glares
	end
	return c
end

-- A team's color for words on a white panel: the darker of its two colors that still has some color in it, or ink.
function Util.deep(team: any): Color3
	for _, c in { Util.color(team.Primary), Util.color(team.Secondary) } do
		local _, s = c:ToHSV()
		if Util.luma(c) < 0.42 and s > 0.35 then
			return c
		end
	end
	return Color3.fromRGB(21, 23, 28)
end

-- Text and lines on top of that block: the second color, or black or white, when the bright one is too close
-- to the background.
function Util.onTeam(team: any): Color3
	local back = Util.block(team)
	local function gap(c: Color3): number
		return math.abs(Util.luma(c) - Util.luma(back))
	end
	local bright, second = Util.bright(team), Util.color(team.Secondary)
	return if gap(bright) >= 0.2 then bright elseif gap(second) >= 0.2 then second else Util.ink(back)
end

function Util.ordinal(n: number): string
	local t = n % 100
	if t >= 11 and t <= 13 then
		return n .. "TH"
	end
	return n .. (({ "ST", "ND", "RD" })[n % 10] or "TH")
end

function Util.commas(n: number): string
	local s = tostring(math.floor(n + 0.5))
	local out = string.gsub(string.reverse(s), "(%d%d%d)", "%1,")
	return (string.gsub(string.reverse(out), "^,", ""))
end

function Util.clock(seconds: number): string
	local s = math.max(0, math.ceil(seconds))
	return string.format("%d:%02d", s // 60, s % 60)
end

-- 4.5 -> "4.5"; 4 -> "4"
function Util.stars(n: number?): string
	if n == nil then
		return "NR"
	end
	return if n % 1 == 0 then tostring(math.floor(n)) else string.format("%.1f", n)
end

-- What a player plays: what they said they prefer, or what their games so far show.
function Util.position(p: any): string
	return p.position or ({ Goalkeeper = "Goalkeeper", Field = "Field player", Both = "Field and goal" })[p.plays or ""] or "Position not set"
end

-- A career in a few characters, for the draft board: goalkeepers by saves, everyone else by points.
function Util.headline(career: any): string
	local pts, sv = career.pts or 0, career.sv or 0
	return if (career.seasons or 0) == 0 then "FIRST SEASON" elseif sv > pts then `{Util.commas(sv)} SAVES` else `{Util.commas(pts)} PTS`
end

function Util.image(id: any): string
	local s = tostring(id or "")
	if s == "" or s == "0" then
		return ""
	end
	return if string.match(s, "^%d+$") then "rbxassetid://" .. s else s
end

-- Roblox renamed several of its loading functions to end in "Async". Uses the new name where it exists.
-- Yields. Returns what pcall returns: true and the result, or false and the error.
function Util.load(object: any, name: string, ...: any): (boolean, any)
	local found, method = pcall(function()
		return object[name .. "Async"]
	end)
	if not found or not method then
		found, method = pcall(function()
			return object[name]
		end)
		if not found or not method then
			return false, `{name} isn't available`
		end
	end
	return pcall(method, object, ...)
end

return Util
