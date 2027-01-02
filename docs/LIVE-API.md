# Live coverage (arena → league server → website)

While a league game is played, the arena posts a small batch every second. The server keeps the game in memory, relays it to
everyone watching on the website, and stores it when it ends so it can be watched again.

It never writes to `games` or `stat_lines`. Official results still come only from `POST /v1/results`.

- Arena script: `live-coverage/roblox/LiveCoverage.server.luau`
- Server: `server/src/live-feed.js`, with its own table, `live_games`
- Test without Roblox: `live-coverage/README.md`

## `POST /v1/live/:id`

Needs `X-FBL-Game-Key`. `:id` is made by the arena (`live-20261231013000-abc123`). There is no separate "start" call: any batch opens the game.

```json
{
  "game": { "home": "Kyoto Kitsune", "away": "Northern Nightmares", "job": "abc123" },
  "roster": [["GoatedErik", 43481169, "H", 0]],
  "frames": [[12.25, 1, 12, 0, 0, 120.5, 94, 1.2, 1, [1, 120.5, 94]]],
  "plays": [{ "n": 1, "t": 12.1, "pd": 1, "ck": 12, "type": "goal", "side": "H", "p": 1, "pts": 3, "dist": 71, "sc": [3, 0] }],
  "box": [["GoatedErik", 43481169, "H", 0, 3, 0, 1, 1, 0, 0, 0, 0, 0]],
  "final": true
}
```

| Field | Meaning |
|---|---|
| `game.job` | first 6 characters of the Roblox server's JobId. The results report's `gameId` ends in the same 6, which is how a result finds its replay |
| `roster` | everyone who has been on the field, in order: name, user ID, `H` or `A`, 1 if in goal now. Everything else refers to people by their place in this list, starting at 1. Only ever added to |
| `frames` | 4 a second, and one more each time the ball leaves someone's hands. Seconds since the start, period, scoreboard clock (seconds, counting up), home score, away score, ball x, ball z, ball height, who has the ball (0 = nobody), then `[person, x, z, ...]` |
| `plays` | numbered from 1. `type`: `goal`, `save`, `miss`, `takeaway`, `interception`, `turnover`, `timeout`, `period`, `final` |
| `box` | only when it changed: name, user ID, side, in goal, then PTS, AST, SM, SA, TKA, INT, TO, SV, GA |
| `final` | `true` at the final whistle, `"stopped"` if the game was abandoned |

Coordinates are in studs: x is 0 at Home's goal line and 240 at Away's, z is 0 to 188 across the field.

The answer is `{ "ok": true, "plays": 12 }`: how many plays the server has. The arena sends the plays after that number, so a lost
request or a server restart fills itself in. Sending a batch twice changes nothing. `404 no_team` means one of the names isn't a current
league team (a custom or past team, for example), and the arena stops trying until the next match.

## `GET /public/games/:id/stream`

Server-sent events: `init`, `snap`, `play`, `box`, `end`. The shapes are in the website's `LIVE-DATA.md`, section 5.

## `GET /public/games/:id/replay`

The whole game as JSON: `roster`, `frames` and `box` as above but cleaned up, `keepers` (`[seconds, Home's keeper, Away's]`, a line each time one changes), `plays` and `boxScore` as the website shows them. `:id` can be the live ID or
the official game's ID. While a game is on, `?from=` and `?to=` (seconds) return only that stretch.

A full game is about 150 KB in the database.

## `GET /public/live`

Games being played are added with `status: "live"` and `stream: true`. Finished games that were covered have `replay: "<live id>"`.
A game the server hasn't heard about for two minutes is taken off.
