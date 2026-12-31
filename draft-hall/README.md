# FBL draft hall

A draft night place for Roblox: a hall with a 182-stud main screen, 2,100 seats and a floor section for each of up to 12 teams. Owners scout and pick from their own screen, admins run the show from a control panel, and every pick is revealed with the player's avatar, all-time stats and awards. It runs on its own, and can save picks to the league server.

## Open it

Open `FBL Draft Hall.rbxl` in Studio and press Play. In Studio everyone is an admin. Press **P** or **Draft controls** for the panel, and **Big screen** to fill your view with the main screen.

To put it in another place, insert `FBL Draft Hall.rbxm`. It has three pieces. Move each to the service in its name, then rename all three to `DraftHall`.

Saved drafts need a published place with **Game Settings > Security > Enable Studio Access to API Services** on to test them in Studio. The hall works without it, it just starts fresh each time.

## Change it

Both files are in `ReplicatedStorage > DraftHall`.

- **Config**: who the admins and hosts are, rounds, seconds per pick, order, star cap, effects, screens, colors, sounds, and the league server.
- **Teams**: names, colors, logos, jerseys and owners. Paste a Roblox image ID in `Logo` and it replaces the lettered crest everywhere.
- **Scenes**: one module per screen view. Copy one to add your own; the panel lists it by itself.

Change `SaveName` in Config for each new draft.

| Role | Can do |
|---|---|
| Admin | Everything |
| Host | Change the screens and reveal picks |
| Team owner or coach | Pick while their team is on the clock, and hand out jerseys |
| Anyone | Scout players and save a private list; prospects can set the position they prefer |

## On draft night

- **Scouting** is on everyone's button bar. It searches the players still on the board and updates as picks are made. Starred players go on a private list that is saved between visits. Anyone who gets taken stays on the list, marked with who took them.
- When a team is on the clock, the same window opens by itself for its owner and coaches, starting on their list. Picking takes two presses.
- Owners come from the league server once it's connected. Until then they come from `Owners` in Teams and the last league rosters.
- Each team gets a section with its business card, both jerseys, a walnut and marble owner's table for three and 20 seats. Only the team can sit there (`Sections.TeamSeatsOnly`).
- The furniture (tables, chairs, hosts' desk, podium) is plain Roblox parts, so it can be recolored in Studio. To change every table at once, edit `build/furniture.luau` and rebuild. The logo in the table, the lamps, the glow and the tablets follow whichever team has the section.
- Owners hold the prompt on their jerseys to take one, then click next to one of their players to hand it over. That player wears it, also after respawning.
- A drafted player who is in the server gets a welcome with buttons to go on stage or sit with their team.

Changing the order, rounds or snake setting before the draft starts clears any traded picks.

## Connect the league server

1. Deploy a league server with FBL's data and a `GAME_API_KEY`.
2. On the Creator Dashboard, add a secret named `fbl_game_key` with that key. Never paste it in a script.
3. Turn on HTTP requests for the place.
4. In Config, set `Backend.BaseUrl` and `Backend.Enabled = true`.

Rosters and free agents then come from the league, and each revealed pick is saved right away. If the server is down, picks wait and are sent when it's back. The calls are in [docs/DRAFT-API.md](../docs/DRAFT-API.md).

## Build and test

Needs [Lune](https://github.com/lune-org/lune) 0.11. From this folder:

```
lune run build/build.luau dist
lune run test/sim.luau "dist/FBL Draft Hall.rbxl"
```

The test runs the real scripts through whole drafts against a stand-in for Roblox (`test/mock.luau`). It can't check lighting, physics or how avatars load, so look at those in Studio. `node build/gen-data.mjs` refreshes the stats that ship with the hall.
