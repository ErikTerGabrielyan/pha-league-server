# FBL draft hall

A draft night place for Roblox: a hall with a 140-stud main screen and two side screens, a control panel for admins, and every pick revealed with the player's avatar, all-time stats and awards. It runs on its own, and can save picks to the league server.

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
| Team owner | Pick, only while their team is on the clock |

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
