"""Puts the scripts in roblox/ into the installers: out/facility-install.lua and out/arena-report-install.lua.
python build.py <out folder>"""
import pathlib, sys
here = pathlib.Path(__file__).parent
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
read = lambda n: (here / "roblox" / n).read_text()
def quote(s):
    n = 4
    while f"]{'=' * n}]" in s: n += 1
    return f"[{'=' * n}[\n{s}]{'=' * n}]"
src = {"Facility": "Facility.server.luau", "VenueLink": "VenueLink.luau", "Admin": "Server-FacilityAdmin.luau", "UI": "FacilityUI.client.luau"}
body = ",\n".join(f"{k} = {quote(read(v))}" for k, v in src.items())
(out / "facility-install.lua").write_text((here / "install.template.luau").read_text().replace("--SOURCES--", body))
(out / "arena-report-install.lua").write_text(f'''-- Shows the league arena in the hub's Arenas page. Run once, in Edit, in a copy of the league arena. Only adds one script.
local SSS = game:GetService("ServerScriptService")
assert(SSS:FindFirstChild("LeagueSetup"), "This isn't the league arena")
if SSS:FindFirstChild("ArenaReport") then return "already installed" end
local s = Instance.new("Script") s.Name = "ArenaReport" s.Source = {quote(read("ArenaReport.server.luau"))}
local m = Instance.new("ModuleScript") m.Name = "VenueLink" m.Source = {quote(read("VenueLink.luau"))}
m.Parent = s s.Parent = SSS
return "installed"
''')
