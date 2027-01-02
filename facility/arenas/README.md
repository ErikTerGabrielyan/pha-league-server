# Team home arenas

Each team's arena is a model of plain Roblox parts that stands around the same field. The field, lines, goals, walls,
invisible roof, fan barrier, detectors, team boxes, videoboards and spawns are never moved or changed (walls only change color).

- `kit.mjs`, `arenas.mjs`: the six designs. `node arenas.mjs [TOR,PHI,...]` writes `out/<code>.json`, a list of parts.
- `floors.mjs`: cuts the entrance gallery, fills every hole in the floor and adds a ladder wherever a player could get stuck.
- `corex.luau`: reads the real field out of a League copy into `core.json`, for the pictures.
- `signs.mjs`, `signs.html`, `render.py`: the pictures (Blender's `bpy`), drawn from the same parts that get built.
- `build.luau <place> <out> Toronto=TOR ...`: puts arenas in a place as `ServerStorage.HomeArenaModels.<Franchises key>`,
  with `ServerScriptService.HomeArenas` and `StarterPlayerScripts.HomeArenaLook`.
- `check.luau <place> <key>`: swaps the arena in and out and fails loudly if the field changed, if anything solid is in the
  playing space, or if a spawn has no floor.

Logos: one image ID per team at the top of `HomeArenas.luau`. A logo the league server has for the team is used first.

In a game: `require(ServerScriptService.HomeArenas).load("Toronto")`, and `.unload()` for the normal arena. The facility does
this itself when it knows whose it is. The paths in the scripts point at the scratch folder they were made in (`/tmp/ar`).

Trailer clips: `film.py <code> seat 1920 1080 12` draws every 20th frame along the camera move in `paths.json`, `warp.py <code>`
fills in the frames between and writes a 60 fps mp4. `filmall.sh` and `finish.sh` run both for all six teams.
