-- lune run test/ui.luau <arena source folder> <build output> <out folder>
-- Runs the real screen scripts (the patched LeagueSetupUI and ScheduleBanner) against the pretend arena and writes what
-- they drew as web pages, so the look can be checked without Studio. shots.cjs turns them into pictures.
local process = require("@lune/process")
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local W = require("./world")
local A = W.A
local M = A.M
local OUT, DIR = process.args[2], process.args[3]
local PANEL, BANNER = M.read(OUT .. "/Client.luau"), M.read("ScheduleBanner.client.luau")

local function esc(s) return (tostring(s):gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"):gsub('"', "&quot;")) end
local function rgb(c, t) return string.format("rgba(%d,%d,%d,%g)", math.round(c.R * 255), math.round(c.G * 255), math.round(c.B * 255), 1 - (t or 0)) end
local function dim(d) return string.format("calc(%g%% + %gpx)", d.Scale * 100, d.Offset) end
local function last(v) return v and (typeof(v) == "EnumItem" and v.Name or tostring(v):match("[^%.]+$")) or "" end
local function html(n, listed)
	local p, c = n._p, n._c
	if p.Visible == false then return "" end
	if not (c == "Frame" or c == "ScrollingFrame" or c == "TextLabel" or c == "TextButton" or c == "ImageLabel" or c == "ViewportFrame") then return "" end
	local css = {}
	local function add(s) table.insert(css, s) end
	local a = p.AnchorPoint
	if listed then add("position:relative;flex:none;order:" .. (p.LayoutOrder or 0)) else
		add("position:absolute")
		if p.Position then add("left:" .. dim(p.Position.X) .. ";top:" .. dim(p.Position.Y)) else add("left:0;top:0") end
	end
	local size = p.Size
	if size then add("width:" .. dim(size.X)) add((last(p.AutomaticSize) == "Y" and "min-height:" or "height:") .. dim(size.Y)) end
	local transform = ""
	if a and not listed then transform ..= string.format("translate(%g%%,%g%%)", -a.X * 100, -a.Y * 100) end
	if p.BackgroundTransparency ~= 1 and c ~= "ImageLabel" then add("background:" .. rgb(p.BackgroundColor3 or {R = 0.6, G = 0.6, B = 0.6}, p.BackgroundTransparency)) end
	if c == "ImageLabel" then add("background:radial-gradient(#ffc400 45%,transparent 47%)") end
	if p.ZIndex then add("z-index:" .. p.ZIndex) end
	if c == "ScrollingFrame" or p.ClipsDescendants then add("overflow:hidden") end
	local list
	for _, k in n._k do
		if k._c == "UICorner" then add("border-radius:" .. k._p.CornerRadius.Offset .. "px") end
		if k._c == "UIStroke" then add("box-shadow:0 0 0 " .. (k._p.Thickness or 1) .. "px " .. rgb(k._p.Color)) end
		if k._c == "UIScale" then transform ..= " scale(" .. k._p.Scale .. ")" add("transform-origin:0 0") end
		if k._c == "UIListLayout" then list = k._p end
	end
	if transform ~= "" then add("transform:" .. transform) end
	if list then
		local row = last(list.FillDirection) == "Horizontal"
		add("display:flex;flex-direction:" .. (row and "row" or "column") .. ";gap:" .. (list.Padding and list.Padding.Offset or 0) .. "px")
		if last(list.HorizontalAlignment) == "Center" and row then add("justify-content:center") end
		if last(list.HorizontalAlignment) == "Right" then add(row and "justify-content:flex-end" or "align-items:flex-end") end
	end
	local inner = ""
	if c == "TextLabel" or c == "TextButton" then
		local ff = p.FontFace
		local weight = ff and (ff.weight == "Heavy" and 800 or 700) or (last(p.Font) == "GothamBlack" and 800 or 700)
		local align = last(p.TextXAlignment)
		inner = string.format('<span class="t%s" style="color:%s;font-size:%gpx;font-weight:%d;font-style:%s;justify-content:%s;align-items:%s;white-space:%s">%s</span>', p.TextScaled and " fit" or "",
			rgb(p.TextColor3 or {R = 0, G = 0, B = 0}), p.TextSize or 14, weight, ff and ff.style == "Italic" and "italic" or "normal", align == "Left" and "flex-start" or align == "Right" and "flex-end" or "center",
			last(p.TextYAlignment) == "Top" and "flex-start" or "center", p.TextWrapped and "normal" or "nowrap", esc(p.Text or ""))
	end
	for _, k in n._k do inner ..= html(k, list ~= nil) end
	return string.format('<div data-n="%s" style="%s">%s</div>', esc(p.Name), table.concat(css, ";"), inner)
end

-- one person's screen
local function screen(sv, p, w, h, phone) -- (a phone also gets Roblox's own jump button and thumbstick, drawn in)
	local me = {}
	M.as(sv, function()
		local function enumFont(f, weight, style) return {family = f, weight = last(weight), style = last(style)} end
		local pg = M.new("PlayerGui", "PlayerGui", p)
		local function run(name, source)
			local sg = M.new("ScreenGui", name, pg, {AbsoluteSize = {X = w, Y = h}})
			local s = M.new("LocalScript", "Client", sg)
			local env = sv.env(s)
			local game_ = env.game
			local players = setmetatable({LocalPlayer = p}, {__index = game_:GetService("Players")})
			local uis = setmetatable({TouchEnabled = phone == true, InputChanged = M.signal(), InputEnded = M.signal()}, {__index = function() return nil end})
			local rs = setmetatable({RenderStepped = M.signal()}, {__index = game_:GetService("RunService")})
			env.game = setmetatable({GetService = function(_, n) return n == "Players" and players or n == "UserInputService" and uis or n == "RunService" and rs or game_:GetService(n) end}, {__index = game_})
			env.Font = {new = enumFont}
			local function fmt(t) return {FormatLocalTime = function(_, f) -- (Eastern time in winter)
				local time = os.date("!%I:%M %p", t - 18000):gsub("^0", "")
				return f == "LT" and time or os.date("!%a %b %d", t - 18000):gsub(" 0", " ") .. ", " .. time
			end} end
			env.DateTime = {fromUnixTimestamp = function(t) return fmt(math.floor(t)) end, fromUnixTimestampMillis = function(t) return fmt(t // 1000) end}
			env.Instance = {new = function(class, parent) local i = M.new(class, class, parent) i._loose = true if class == "TextButton" then i._e.Activated = M.signal() i._e.MouseButton1Down = M.signal() end
				if class:find("^Text") or class == "Frame" then i._p.AbsolutePosition, i._p.AbsoluteSize = {X = 0, Y = 0}, {X = 10, Y = 10} end return i end}
			env.ME = p
			local function ud(a, b, c, d) return {X = {Scale = a or 0, Offset = b or 0}, Y = {Scale = c or 0, Offset = d or 0}} end
			env.UDim2 = {new = ud, fromOffset = function(x, y) return ud(0, x, 0, y) end, fromScale = function(x, y) return ud(x, 0, y, 0) end}
			luau.load(luau.compile((source:gsub("rf:InvokeServer%(", "rf:InvokeServer(ME, ")), {debugLevel = 1}), {debugName = name, environment = env})()
		end
		M.spawn(run, "LeagueSetupUI", PANEL)
		M.spawn(run, "ScheduleBannerUI", BANNER)
	end)
	M.run(1)
	function me.find(name, text)
		for _, d in p.PlayerGui:GetDescendants() do if d._p.Name == name and (not text or d._p.Text == text) then return d end end
		error("not on the screen: " .. name .. " " .. tostring(text))
	end
	function me.press(name, text) local b = me.find(name, text) M.as(sv, function() b._e.Activated:Fire() end) M.run(1) end
	function me.pressText(text) for _, d in p.PlayerGui:GetDescendants() do if d._c == "TextButton" and d._p.Text == text and d._p.Visible ~= false then M.as(sv, function() d._e.Activated:Fire() end) M.run(1.5) return end end error("no button " .. text) end
	function me.says(name) return me.find(name)._p.Text end
	function me.shot(file)
		local s = phone and '<div style="position:absolute;right:96px;bottom:110px;width:117px;height:117px;border-radius:50%;background:#fff5"></div><div style="position:absolute;left:105px;bottom:56px;width:148px;height:148px;border-radius:50%;background:#fff3"></div>' or ""
		for _, g in p.PlayerGui:GetChildren() do for _, k in g:GetChildren() do s ..= html(k) end end
		fs.writeFile(DIR .. "/" .. file .. ".html", string.format('<!doctype html><meta charset="utf-8"><meta name="size" content="%d %d"><link rel="stylesheet" href="base.css"><body style="width:%dpx;height:%dpx">%s<script src="fit.js"></script>', w, h, w, h, s))
	end
	return me
end

M.epoch = 1799456400 - 25 * 60 - M.now -- (tip-off Friday at 8 PM Eastern)
W.league(W.epoch() + 25 * 60000)
local L = W.L()
local sv = W.server("ui")
local ref = screen(sv, sv.ref, 1280, 720)
W.everyone(sv)
ref.press("LeagueButton")
ref.shot("1-schedule-tab")
ref.pressText("LOAD")
if W.at(sv, "ScheduleGameId") == "" then error("LOAD did nothing") end
M.run(3)
ref.shot("2-loaded")
local boss = screen(sv, sv.p.PhiOwner, 1280, 720)
local fan = screen(sv, sv.join("Watcher", 777, "Fans"), 812, 375, true)
boss.shot("3-headline")
W.lineup(sv, "Home", "PhiOwner") M.run(1)
boss.pressText("DELAY THE GAME") boss.shot("4-delay")
local other = screen(sv, sv.p.EdmOwner, 775, 299, true) -- a small phone, below Roblox's top bar: the buttons must stay clear of the jump button
other.shot("4a-phone")
other.pressText("DELAY THE GAME") other.shot("4b-phone-delay")
boss.pressText("+10 MIN")
other.shot("5-asked")
other.pressText("ACCEPT")
if W.at(sv, "ScheduleMove") ~= "" then error("ACCEPT did nothing") end
M.run(32 * 60) boss.shot("6-last-minutes") fan.shot("7-phone")
W.lineup(sv, "Away", "EdmOwner")
M.run(5) boss.shot("8-ready")
if not M.run(400, function() return W.at(sv, "LeagueState") == "countdown" end) then error("never started") end
M.run(1) fan.shot("9-countdown")
A.to(sv, "Live", 100) M.run(1)
if boss.find("Headline")._p.Visible then error("the headline stays during the game") end
if #sv.errors > 0 then error(sv.errors[1]) end
for _, l in sv.lines do if l:find("^WARN") then error(l) end end
print("ok")
