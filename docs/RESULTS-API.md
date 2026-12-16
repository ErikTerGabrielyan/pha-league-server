# Saving match results (arena → league server)

Status: the endpoints exist; the arena doesn't call them yet (it only fires its internal `PFLMatchFinal` event).
Only **official** games should be sent. Scrims and private-server games should not be.

All calls need `X-FBL-Game-Key`, same as the hub (see HUB-API.md).

| Call | When | Body |
|---|---|---|
| `POST /v1/games` | match starts | `{ id, home, away, venue?, startsAt? }`. Use the schedule game `id` from `/v1/hub` when there is one. `home` and `away` are team codes (DCP, NOR, SOU). |
| `POST /v1/games/:id/live` | optional, every ~15 s | `{ homeScore, awayScore, period, clock }` |
| `POST /v1/games/:id/final` | match ends | `{ homeScore, awayScore, players: [statLine] }`. Sending it again replaces that game's box score. |

## Stat lines

Each element of `players` is one line. Its fields are `{ team, name, robloxUserId, pos: "F"|"GK", min, pts, ast, sm, sa, tka, int, to, sv, ga }`. `min` is minutes played (decimals are fine).

### Goalkeepers

The arena tracks keepers separately: `goalkeeper` (bool), `KeeperSeconds`, `Saves`, `GoalsAllowed`, `savePct`, `KeeperInterceptions` and `KeeperTurnovers`.

Send a keeper as a line with `pos: "GK"`:
- `min` = `KeeperSeconds / 60`
- `sv` = `Saves`
- `ga` = `GoalsAllowed`
- `int` = `KeeperInterceptions`
- `to` = `KeeperTurnovers`

`savePct` is **not** stored. Work it out when you read it as `sv / (sv + ga)`, and leave it out when `sv + ga = 0`. For season or career totals, sum `sv` and `ga` first and then divide. Never average per-game percentages.

A player who also played on the field gets a **second** line with `pos: "F"`:
- `min` = (time on field) / 60
- the field stats
- `int` = `Interceptions - KeeperInterceptions`
- `to` = `Turnovers - KeeperTurnovers`

This is needed because the arena's `Interceptions` and `Turnovers` are whole-game totals.

### Display
- Goalkeeper pages and leaderboards show only **SV, GA, SV%, INT, TO**, using GK lines only.
- Field leaderboards use F lines only, so a keeper's saves never show up as field stats, and field interceptions never count toward keeper stats.
