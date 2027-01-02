--!strict
-- The long paper banner from inside a lottery ball: the pick, the team in its colors, and its jersey as the logo.
-- The same picture is on the sheet held up on stage and on the big screen.
local Shared = script.Parent
local Jersey = require(Shared.Jersey)
local Ui = require(Shared.Ui)
local Util = require(Shared.Util)
local C = Ui.color

local LotteryBanner = {}

LotteryBanner.W, LotteryBanner.H = 10.8, 3 -- studs
LotteryBanner.PAPER = Color3.fromRGB(246, 242, 231)

-- x, y: the top left corner. h: how tall; the width follows. Returns the frame.
function LotteryBanner.draw(parent: Instance, x: number, y: number, h: number, team: any, place: number): Frame
	local u = h / 300
	local color = Util.block(team)
	local ink, line = Util.ink(color), Util.onTeam(team)
	local f = Ui.box(parent, x, y, 1080 * u, h, color)
	f.Name = "LotteryBannerArt"

	Ui.box(f, 0, 0, 214 * u, h, C.accent)
	Ui.text(f, { Text = "PICK", X = 14 * u, Y = 26 * u, W = 186 * u, Size = 76 * u, Align = "Center", Color = Util.ink(C.accent), Fit = true })
	Ui.text(f, { Text = tostring(place), X = 14 * u, Y = 82 * u, W = 186 * u, Size = 200 * u, Align = "Center", Color = Util.ink(C.accent), Fit = true })
	Ui.box(f, 214 * u, 0, 8 * u, h, C.black)

	local nx, nw = 222 * u, 514 * u
	Ui.box(f, nx, 20 * u, nw, 10 * u, line)
	Ui.box(f, nx, 270 * u, nw, 10 * u, line)
	local city, nick = string.upper(team.City), string.upper(team.Nick)
	if city == nick then -- a few teams only have the one name
		Ui.text(f, { Text = nick, X = nx + 24 * u, Y = 70 * u, W = nw - 48 * u, Size = 160 * u, Align = "Center", Color = ink, Fit = true })
	else
		Ui.text(f, { Text = city, X = nx + 24 * u, Y = 44 * u, W = nw - 48 * u, Size = 72 * u, Align = "Center", Color = ink, Fit = true })
		Ui.text(f, { Text = nick, X = nx + 24 * u, Y = 108 * u, W = nw - 48 * u, Size = 148 * u, Align = "Center", Color = ink, Fit = true })
	end

	-- On bare paper, so a jersey in the team's own color still stands out.
	Ui.box(f, 736 * u, 0, 8 * u, h, C.black)
	local panel = Ui.box(f, 744 * u, 0, 336 * u, h, LotteryBanner.PAPER)
	Jersey.flat(panel, 168 * u, 40 * u, 220 * u, team)
	return f
end

return LotteryBanner
