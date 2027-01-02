# The GAMES panel inside the League Server

The league's other games, with JOIN, plus the FBL Hub and the Draft Hall. It's hidden and has no button of its own: SETTINGS has a row that runs `PlayerGui.OpenGamesMenu:Fire()`, and shows that row only while the event exists.

- `roblox/GamesMenu.client.luau`: the panel, and the question before someone on Home, Away or Refs leaves a game that has started.
- `roblox/MenuBoard.server.luau` and `roblox/MatchCenter.luau`: written by `build.py` from `testing-menu/roblox` and `edits.json`. Change them there.
- `install.lua`: written by `build.py`. Run it once in Edit in a copy of the League Server. It adds three scripts and changes none.

A scheduled game has a server of its own. The panel gets its ID from `/v1/arena/enter` through `ServerScriptService.ArenaReport.VenueLink`, which comes with the scheduled games, so install those too. Without them the Hub, the Draft Hall and ordinary arenas still work.

To see games in Studio, run `testing-menu/test-board.lua` in the copy. Never save that into the real place. Without the SETTINGS row, open the panel in a play-test from the client's command bar: `game.Players.LocalPlayer.PlayerGui.OpenGamesMenu:Fire()`.
