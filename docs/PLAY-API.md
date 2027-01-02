# Pick'ems, fantasy and Flickball Points

Status: the server, the Discord commands and the Hub's Play tab exist and are **off**. The Hub tab isn't published and the website page doesn't exist yet.

Two switches:
1. `PLAY_GAMES=true` in the server's `.env` (default off). Off = no tables are made, no endpoints, no Discord commands.
2. Staff run `/play-setup open` with the last day of the regular season. It closes by itself when a new season starts, until staff give that season's dates. While it is closed, draft clocks stand still, and a draft time that passes is taken off. `/play-setup playoffs` sets the playoff dates and teams.

The rules are in `server/src/play/rules.js`; every number that may need tuning is a constant at the top. No score is stored: points, tables and boards are worked out from the schedule and the box scores, so a corrected result or box score corrects everything that came from it.

Flickball Points can't be bought, bet, lost or traded. Keep it that way.

## Hub

`GET /v1/hub` has `play: true` while the games are open. The hub shows its Play tab only then, and never before the season starts.

Both calls need `X-FBL-Game-Key`, like the rest of the hub (see HUB-API.md). `user` is the Roblox user ID the game server read from `Player.UserId`, never one the client sent. An alt plays as its main account.

| Call | Gives |
|---|---|
| `GET /v1/play?user=` | everything the screen shows for one player |
| `GET /v1/play/players?user=&stage=` | the draft room's table: stats, awards and ADP. Ask when the room opens, not on every refresh |
| `POST /v1/play/action` | `{ user, action, ... }` → `{ ok, message }`. Show `message` as it is |

`GET` answers `{ on: false }` while the games are closed. Otherwise:

- `now`, `week`, `weekEndsAt` (ms), `season { number, regularEnd, playoffsFirst, playoffsEnd }`
- `me { id, name, teamIds }`, or `null` when the player isn't linked
- `games[]`: the last 12 that are locked, and the open ones of the next 14 days. `{ id, at, week, stage, homeId, awayId, primetime, open, final, winnerId, void, score, picks, mine }`. `picks` (how many took each team) is `null` until the game locks. `mine` is `{ teamId, star, result, points, upset }` with `result` one of `waiting`, `right`, `wrong`, `void`
- `boards.season`, `boards.week` and, once the playoffs start, `boards.playoffs`: `{ top[50], me, players }`. A row is `{ id, name, rank, points, picks, fantasy, right, wrong }`
- `fantasy.season` and `fantasy.playoffs`: the player's league of that kind, or `null`. `status` is `open`, `drafting` or `active`. It has `managers`, `players` (with `average`, `projected`, `owner`, `locked`), `teams`, and depending on the status `draft`, `queue` (until the draft is over; it can be filled before it starts), `movesLeft`, `table`, `weeks`, `scores`, `lineup`, `nextLineup`, `trades`, `places`
- `openLeagues[]`: leagues anybody can join
- `nextStart { week, from, firstGameAt, tooLate }`: where a season league drafted now would start. `firstGameAt` is the game its draft has to beat. `week`, `from` and `firstGameAt` are `null` while that week isn't released
- `rules`: the numbers, and the two word lists a league name is made of. `rules.sizes { min, max, playoffs }` is how many managers a season league and a playoffs league can have, never more than there are teams; `playoffs` is `null` until staff have entered the playoff dates and teams

A `ref` is a fielder's player ref or `t:CODE` for a team's goalkeeping.

### The draft room's table

`{ on, drafts, managers, players[] }`, in ADP order. Everybody: `{ ref, kind, name, team, stars, projected, games, average, adp, rank }` (`games` and `average` are this season's). Fielders also have `seasons`, `last` and `career` (per game: `gp pts ast tka int to shp fantasy`, `last` with its `season`), `awards [{ award, count }]`, `titles`, `allStar` and `hof`. A goalkeeping has `keepers [{ ref, name, season, gp, sv, ga, svp }]`: who on that team has stood in goal in the last few seasons.

The full page behind a name is the Stats tab's own `GET /v1/stats/player?id=&name=`.

**ADP** is the average pick a player goes at. Before anybody has drafted it comes from 300 practice drafts of the same size, run from the projections. Each finished draft of that kind this season then counts toward it, with the practice drafts worth three real ones.

**Projections** start from the star rating and the player's last two seasons (of the league's last five), and move with this season's games. Test seasons don't count, and neither do a goalkeeper's field stats from seasons mostly spent in goal. Turnovers weren't tracked before Season 29, so older seasons get the usual 5.5 a game.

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

## When leagues start, and joining late

- Pick'ems can be joined any day. Somebody who starts in week 5 has the points from then on.
- A season league starts in the next week with games that hasn't begun. A draft that ends before the first week 1 game counts from week 1, and one that ends after it from week 2. Weeks without games before the season aren't played.
- A draft can't start before there are enough players on teams, so for Season 1 that means after the league's own draft. With a short gap, use a live draft (60 seconds a pick, at most 40 minutes for 8 managers). The slow one (8 hours a pick) can take two weeks.
- Once a league has drafted nobody can join it. Somebody late makes a new league or joins an open one, at any point in the season. The last two weeks of every league with at least four managers and four weeks are its top four.
- Players the teams sign later become free agents in every league as soon as they are on a roster.

## Website

`GET /public/play` (no key): `{ on, updatedAt, boards: { season, week, playoffs }, games }`. Names and points only. It never has anybody's own picks, and the crowd's picks only after a game locks.

## Locks

A pick locks when the game really starts: the first live score report, or the scheduled time, whichever the server sees first. Postponed games can't be picked until they have a new time, and then the old pick still stands and can be changed. Ties and forfeits void the picks on them.
