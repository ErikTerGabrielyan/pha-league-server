# Pick'ems, fantasy and Flickball Points

Status: the server and the Discord commands exist and are **off**. The Hub screen and the website page don't exist yet.

Two switches:
1. `PLAY_GAMES=true` in the server's `.env` (default off). Off = no tables are made, no endpoints, no Discord commands.
2. Staff run `/play-setup open` with the last day of the regular season. It closes by itself when a new season starts, until staff give that season's dates. `/play-setup playoffs` sets the playoff dates and teams.

The rules are in `server/src/play/rules.js`; every number that may need tuning is a constant at the top. No score is stored: points, tables and boards are worked out from the schedule and the box scores, so a corrected result or box score corrects everything that came from it.

Flickball Points can't be bought, bet, lost or traded. Keep it that way.

## Hub

Both calls need `X-FBL-Game-Key`, like the rest of the hub (see HUB-API.md). `user` is the Roblox user ID the game server read from `Player.UserId`, never one the client sent. An alt plays as its main account.

| Call | Gives |
|---|---|
| `GET /v1/play?user=` | everything the screen shows for one player |
| `POST /v1/play/action` | `{ user, action, ... }` → `{ ok, message }`. Show `message` as it is |

`GET` answers `{ on: false }` while the games are closed. Otherwise:

- `now`, `week`, `weekEndsAt` (ms), `season { number, regularEnd, playoffsFirst, playoffsEnd }`
- `me { id, name, teamIds }`, or `null` when the player isn't linked
- `games[]`: the last 12 that are locked, and the open ones of the next 14 days. `{ id, at, week, stage, homeId, awayId, primetime, open, final, winnerId, void, score, picks, mine }`. `picks` (how many took each team) is `null` until the game locks. `mine` is `{ teamId, star, result, points, upset }` with `result` one of `waiting`, `right`, `wrong`, `void`
- `boards.season`, `boards.week` and, once the playoffs start, `boards.playoffs`: `{ top[50], me, players }`. A row is `{ id, name, rank, points, picks, fantasy, right, wrong }`
- `fantasy.season` and `fantasy.playoffs`: the player's league of that kind, or `null`. `status` is `open`, `drafting` or `active`. It has `managers`, `players` (with `average`, `projected`, `owner`, `locked`), `teams`, and depending on the status `draft`, `table`, `weeks`, `scores`, `lineup`, `nextLineup`, `trades`, `places`
- `openLeagues[]`: leagues anybody can join
- `rules`: the numbers, and the two word lists a league name is made of

A `ref` is a fielder's player ref or `t:CODE` for a team's goalkeeping.

### Actions

| `action` | Also send |
|---|---|
| `pick` | `gameId`, `teamId` (`null` takes the pick back), `star` |
| `league_create` | `stage` (`season` or `playoffs`), `size` 2–8, `open`, `pickSeconds` (60 or 28800), `draftAt?`, `name: [i, j]` (places in the word lists) |
| `league_join` | `code`, or `leagueId` of an open league |
| `league_leave`, `league_kick` | `leagueId`; kick also `managerId` |
| `draft_start`, `draft_time` | `leagueId`; time also `draftAt` (`null` takes it off) |
| `draft_pick` | `leagueId`, `ref` |
| `draft_queue` | `leagueId`, `refs` in order |
| `lineup` | `leagueId`, `refs` (up to 3 fielders), `week` (this or the next) |
| `add` | `leagueId`, `ref`, `dropRef` |
| `trade_offer` | `leagueId`, `managerId`, `giveRef`, `getRef` |
| `trade_answer` | `tradeId`, `accept` |

Errors come as `{ error, message }` like everywhere else; `message` is written for the player. During a live draft ask for `GET /v1/play` every few seconds; the clock also moves on the server without anybody asking, once a minute.

## Website

`GET /public/play` (no key): `{ on, updatedAt, boards: { season, week, playoffs }, games }`. Names and points only. It never has anybody's own picks, and the crowd's picks only after a game locks.

## Locks

A pick locks when the game really starts: the first live score report, or the scheduled time, whichever the server sees first. Postponed games can't be picked until they have a new time, and then the old pick still stands and can be changed. Ties and forfeits void the picks on them.
