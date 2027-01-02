# Scheduled games (league arena)

Loads a game from the league's schedule into League Game Setup in one tap, plays every scheduled game in its own server, and shows a TV headline that counts down to tip-off. League server side: [docs/ARENA-API.md](../docs/ARENA-API.md).

| file | where it goes | what it does |
|---|---|---|
| `ScheduledGames.luau` | `ServerScriptService.LeagueSetup.ScheduledGames` | loading, auto teams, Team Managers, each game's own server, starting at game time, delays |
| `patches.luau` | `LeagueSetup` and `StarterGui.LeagueSetupUI.Client` | small changes: starts the module, adds the SCHEDULE tab, tells the module about changes by hand |
| `ScheduleBanner.client.luau` | `StarterGui.ScheduleBannerUI` | the headline and its DELAY buttons |
| `../facility/roblox/ArenaReport` and `VenueLink` | `ServerScriptService.ArenaReport` | the link to the league server. Needs the experience secret `fbl_game_key` and HTTP requests on |

## How it behaves
- **LOAD** sets teams, default uniforms and season. Teams are matched by name, then by the arena's own key ("Edmonton"), then by older names. A team the arena doesn't know is left for the TEAMS tab.
- **Players** on a roster (or their linked alt) go to their team 2 seconds after joining. Refs and Media are left alone. A move by hand sticks, also after a rejoin. Rosters are looked up again every 20 seconds until the game starts.
- **Team Manager**: owner, then head coach, then assistant coach. From 5 minutes before tip-off a player stands in. A better-placed person takes over when they arrive, unless somebody picked the manager by hand.
- **Each game's own server**: `TeleportData.fblGame` (the league menu's Join) or GO TO SERVER asks the league server for the game's server ID and teleports with `ReservedServerId`. The new server asks the league server which game it is for, by its own `PrivateServerId`. If the trip fails, the player stays in the normal arena with a sentence on screen.
- **Start**: at game time, once both lineups have been in for 15 seconds and no delay request is open. Cancelling turns AUTO START off. A ref or both Team Managers can always start it themselves.
- **After the game** everything is unloaded. Scrimmages are never touched.
- **League server down**: the other tabs work as before, and a game's own server keeps trying.

## Build and test
Needs [Lune](https://lune-org.github.io) and an export of the arena's scripts (`ServerScriptService/...`, `StarterGui/LeagueSetupUI/Client.client.luau`).

```
lune run build.luau <arena> <out>             # patched copies and install.lua
lune run test/run.luau <arena> <out>          # several pretend servers run the real arena scripts
lune run test/install.luau <arena> <out>      # the installer, and that it refuses the live place
lune run test/ui.luau <arena> <out> <pages>   # runs the real screens; test/shots.cjs takes their pictures
```

`install.lua` is run once in Studio's command bar in a **copy** of the League Server. It refuses the live place, updates a copy that has an earlier version, and keeps the originals in `ServerStorage.GameDirectorBackups`.

Without the secret, or when the league server doesn't answer, everything works by hand as before. The SCHEDULE tab says which of the two it is, and players who were on their way to a game are told that they can wait.
