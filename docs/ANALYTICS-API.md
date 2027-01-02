# Advanced analytics

Usage, shot and save maps, shot difficulty, goals over expected, plus/minus with the best duos, trios and lines, matchups,
pressure shots, lockdown ratings and play style tags. On for FBL; `ADVANCED_STATS=false` turns it off. Other leagues have it off unless it is `true`.

It is kept apart from the official stats. It reads `games`, `stat_lines` and `live_games`, and writes only its own table,
`analytics_games` (what was worked out from each game's positions). Nothing is sent to the arena, so the in-game stat sheet
can't show it. PER and the letter grades are not here: they belong to the graphics (`server/media`).

## Where it comes from

| Needs | Stats |
|---|---|
| Box scores (any game with shots, turnovers and minutes) | usage and its parts, Playmaker, Ball Hawk |
| Live coverage (positions, from the first covered game on) | everything else |

A covered game is read once, after its official result is in, by `server/src/analytics/track.js`. If that code changes, raise
`TRACK_VERSION` and every game is read again from `live_games`.

- **A shot** is a goal, save or miss in the play-by-play. Its spot is where the shooter was when the ball left their hands. Live
  coverage takes 4 pictures a second plus one at every release. Without that extra picture the spot is up to 1/8 second off.
- **Who is in goal** is written down by `live-feed.js` each time it changes (`keepers` in the saved game).
- **On the field** ignores gaps under 5 seconds (a respawn) and counts only time the scoreboard clock runs.

## The numbers

| Stat | Meaning |
|---|---|
| Usage | (shots + turnovers) as a share of the team's, per minute played. Three field players sharing evenly are near 33% |
| Load | the same, counting assists too |
| Shots, points, assists share | the player's share of the team's while on the field |
| Turnover rate | turnovers / (shots + turnovers) |
| Ball time, touches | share of playing time holding the ball; times they got it per 20 minutes |
| Chance | how often an average player scores that shot, from distance, angle, how much of the goal the keeper can't reach, and the closest defender. `difficulty` is 100 minus it |
| Goals over expected | goals minus the chances added up |
| Goals prevented (keepers) | expected goals minus goals, on shots that were on goal. No credit for wide shots |
| Lockdown rating | shots with them as the closest defender, within 25 studs: 50 is average. The keeper's part is taken out |
| Pressure | `tight`: a defender within 12 studs. `near`: within 25. `open`: nobody |
| Plus/minus | points for minus against while on the field. `perGame` is per 20 minutes, `off` is the team without them, `swing` the difference |
| Duos, trios, lines | the same for 2 or 3 field players, or 3 and their keeper. At least 15 minutes together |

The chance model (`model.js`) starts from an estimate and is refitted to the season's own shots every time a game comes in.

**Tags** go to the top fifth of the players with enough minutes, if they're also better than average: Sniper (goals over expected),
Playmaker (assist share), Ball Hawk (takeaways and interceptions per minute), Lockdown, and Brick Wall (goals prevented).

**Zones** are seen from the shooter's side: `close` (under 45 studs), `mid` (to the arc), `three` (to 95), each `-L`, `-C` or `-R`, and
`deep`. `heat` is `hot`, `cold`, `even`, or null under 4 shots.

## Addresses

Public and read-only, like `/public/league`. `season` is a number, `all` (test seasons left out) or empty for the current one. While the
current season is a test, the empty form answers `season: null` with no players; a test season's numbers only come when asked for by number.

| Address | Answer |
|---|---|
| `GET /public/analytics/players?season=` | `{ season, league: { games, tracked, shots }, seasons, min, players: [...] }` (`seasons`: the ones with official games), every player with every number. A stat with nothing behind it is `null` |
| `GET /public/analytics/player?name=` or `?id=` | one player, plus `shotMap` and `saveMap` (`{ shots, zones }`), `vsKeepers`, `vsDefenders`, `vsShooters`, `duos`, `trios` |
| `GET /public/analytics/combos?size=2\|3\|4&team=` | `{ combos: [{ team, players, perGame, net, pf, pa, gf, ga, minutes }] }`, best first |
| `GET /public/analytics/matchup?a=&b=` | both players, and how each shoots against the other in goal and as the closest defender |
| `GET /public/analytics/hardest` | the ten least likely goals |

The hub reads `players`, `player`, `combos` and `matchup` at `GET /v1/analytics/...` with the game key, and shows its Analytics page only when
`GET /v1/hub` says `analytics: true`.

In `shots`, `u` is studs out from the goal line and `v` studs to the shooter's right of the goal's middle; `ku` and `kv` are the keeper.

In Discord: `/analytics player`, `best`, `usage` and `matchup`.

`server/scripts/sample-season.js` makes a made-up tracked season for tests and sample pictures.
