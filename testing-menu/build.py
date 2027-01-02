# Writes install.lua: run once in Studio's command bar, in Edit, in a COPY of Flickball Testing.
# Adds MenuBoard (server) and MatchCenter (module), and makes the edits in edits.json to the menu that's there. It stops before changing anything if the menu is different.
import json, pathlib
here = pathlib.Path(__file__).parent
def q(s):
    n = 1
    while ']' + '=' * n + ']' in s: n += 1
    return f"[{'=' * n}[\n{s}]{'=' * n}]"
edits = json.loads((here / 'edits.json').read_text())
out = ['''-- Adds the live schedule, FBL Front Office and Draft Hall buttons to the join menu. Made by testing-menu/build.py.
local SSS, RS = game:GetService("ServerScriptService"), game:GetService("ReplicatedStorage")
local menu = game:GetService("StarterPlayer").StarterPlayerScripts:FindFirstChild("JoinMenu")
assert(menu, "This isn't Flickball Testing: no JoinMenu")
assert(not RS:FindFirstChild("MatchCenter") and not SSS:FindFirstChild("MenuBoard"), "Already installed")
local source = string.gsub(menu.Source, "\\r\\n", "\\n")
local function swap(old, new)
	local a, b = string.find(source, old, 1, true)
	assert(a and not string.find(source, old, b + 1, true), "The menu has changed, nothing was touched: " .. string.sub(old, 1, 60))
	source = string.sub(source, 1, a - 1) .. new .. string.sub(source, b + 1)
end
''']
out += [f'swap({q(a)}, {q(b)})\n' for a, b in edits]
out.append(f'''local board = Instance.new("Script") board.Name = "MenuBoard" board.Source = {q((here / 'roblox/MenuBoard.server.luau').read_text())}
local center = Instance.new("ModuleScript") center.Name = "MatchCenter" center.Source = {q((here / 'roblox/MatchCenter.luau').read_text())}
menu.Source = source
board.Parent, center.Parent = SSS, RS
print("installed")
''')
(here / 'install.lua').write_text(''.join(out))
