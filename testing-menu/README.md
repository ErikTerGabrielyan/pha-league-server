# Testing's join menu: live schedule, FBL Front Office and Draft Hall

- `roblox/MenuBoard.server.luau`: reads `GET /public/board` every 10 seconds and sends people where they ask. No league key needed.
- `roblox/MatchCenter.luau`: the GAMES panel.
- `roblox/JoinMenu.client.luau`: Testing's menu (January 1, 2027) with the edits in `edits.json`, for reading.
- `build.py` makes `install.lua`, which applies all of it to a copy of the place. `studio-test.md` says how to check it, with `test-board.lua` for made-up games.

Join on a scheduled game teleports to the normal arena place with teleport data `{ fblGame = "<games.id>" }`. The arena brings them to that game's own server.
