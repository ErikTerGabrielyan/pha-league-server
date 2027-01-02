# Writes install.lua: run once in Studio's command bar, in Edit, in a COPY of the League Server.
# MenuBoard and MatchCenter are Testing's (testing-menu/roblox) with the changes in edits.json, so both places share one source.
import json, pathlib
here = pathlib.Path(__file__).parent
base = here.parent / 'testing-menu/roblox'
def q(s):
    n = 1
    while ']' + '=' * n + ']' in s: n += 1
    return f"[{'=' * n}[\n{s}]{'=' * n}]"
made = {}
for name, file in (('MenuBoard', 'MenuBoard.server.luau'), ('MatchCenter', 'MatchCenter.luau')):
    s = (base / file).read_text()
    for a, b in json.loads((here / 'edits.json').read_text())[name]:
        assert s.count(a) == 1, (name, s.count(a), a)
        s = s.replace(a, b)
    (here / 'roblox' / file).write_text(s)
    made[name] = s
client = (here / 'roblox/GamesMenu.client.luau').read_text()
(here / 'install.lua').write_text(f'''-- Adds the GAMES, HUB & DRAFT HALL panel to a COPY of the League Server. Run once in Edit (command bar). Made by arena-menu/build.py.
-- It only adds three scripts and changes none. SETTINGS opens the panel (the display options installer adds that row).
local SSS, RS, SG = game:GetService("ServerScriptService"), game:GetService("ReplicatedStorage"), game:GetService("StarterGui")
assert(game.PlaceId ~= 81668714713302, "This is the live League Server: not here")
assert(SSS:FindFirstChild("LeagueSetup"), "This isn't the League Server: no LeagueSetup")
assert(not SSS:FindFirstChild("MenuBoard") and not RS:FindFirstChild("MatchCenter") and not SG:FindFirstChild("GamesMenuUI"), "Already installed")
local function add(class, name, source, parent)
	local o = Instance.new(class)
	o.Name, o.Source = name, source
	o.Parent = parent
end
add("Script", "MenuBoard", {q(made['MenuBoard'])}, SSS)
add("ModuleScript", "MatchCenter", {q(made['MatchCenter'])}, RS)
local ui = Instance.new("ScreenGui")
ui.Name, ui.ResetOnSpawn, ui.DisplayOrder, ui.ZIndexBehavior = "GamesMenuUI", false, 20, Enum.ZIndexBehavior.Sibling
add("LocalScript", "Client", {q(client)}, ui)
ui.Parent = SG
print("installed")
''')
