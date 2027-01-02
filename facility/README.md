# Team facilities and the arena list (Roblox side)

Server contract: [docs/VENUES-API.md](../docs/VENUES-API.md).

| File | Where it goes | What it does |
|---|---|---|
| `roblox/VenueLink.luau` | ModuleScript inside the two scripts below | Talks to the league server with the `fbl_game_key` secret |
| `roblox/ArenaReport.server.luau` | ServerScriptService of the league arena | Lists the arena in the hub. Only reads |
| `roblox/Facility.server.luau` | ServerScriptService of the Team Facility place | Roles, Home and Away, chat commands |
| `roblox/Server-FacilityAdmin.luau` | `Adonis_Loader.Config.Plugins` | Temporary Adonis ranks: players Moderator, owner and coaches Admin |
| `roblox/FacilityUI.client.luau` | `StarterGui.FacilityUI.Client` | The FACILITY button and panel |

`python build.py out` makes two installers to run once in Studio's Edit mode: `facility-install.lua` turns a **copy** of the league arena into the facility place, and `arena-report-install.lua` adds the arena script. The facility installer refuses to run in the real league and public places.

`light.lua` is for a private test copy only. It swaps out the files owned by FBL or GoatedErik so Roblox has fewer permissions to ask about when publishing.

## Setting it up
1. Deploy this server, then publish the facility as a second place **in the same experience as the hub**, with "Team Facility" in its name. The hub finds it by that name. A reserved server can't be reached from another experience.
2. That experience needs HTTP requests on and the secret `fbl_game_key`.
3. Set the place's access to "Secure within universe only", so nobody can open it directly. The script sends them back to the hub anyway.

## Taken out of the facility copy
Results reporting (`LeagueResultsReporter`, `LeagueServerLink`, `LiveCoverage`), the group-rank door check in Workspace (the league server decides who comes in) and `PVEye`, which runs outside code by asset id. Adonis saves nothing there.
