# Stats API (hub Stats tab)

Player pages, league leaders and award races. Read-only, worked out from the same feed as `GET /public/league` (so approved old accounts are already joined) and kept for a minute. Code: `server/src/stats.js`.

Same base URL and `X-FBL-Game-Key` header as the [hub API](HUB-API.md). `GET /v1/hub` has `"stats": true` when the server answers these routes, and `"statsPages": ["best", "awards"]` for what came after the first version (`season=best` and `/v1/stats/awards`). A hub should only show what is listed.

A stat that wasn't tracked in a season is `null`, never 0. Test seasons can be looked at, but never count toward careers or all-time lists.

| route | answer |
|---|---|
| `GET /v1/stats/leaders?season=&per=` | `season`: a number, `all`, `best` (the best single seasons ever, each player row with its `season`), or empty for the current one. `per=game` for averages. `{ season, name, per, seasons: [{ n, name }], leaders: [{ key, players: [{ rank, name, id, team, value }] }], teams }`. Keys: `pts ast tka int sv svp`, up to 25 players each. `400` for a season without stats. |
| `GET /v1/stats/races` | The current season. `{ season, name, test, races: [{ id, name, players: [...], last: { name, season } }], teams }`. Ids: `mvp opoty dpoty gkoty roty mdia calvitronic`, up to 5 players each, best first. `calvitronic` players have `times` (how many times as much as the next best teammate, `null` without one) and `share` of the team, in percent. |
| `GET /v1/stats/awards` | Every past winner: `{ awards: [{ name, winners: [{ season, name, id, team }] }], teams }`, newest first. `team` is a code, or `null` when it isn't on file. |
| `GET /v1/stats/players` | Everyone with a page: `{ players: [{ name, team, seasons, first, last, aka, now }] }`. `now`: has played this season. |
| `GET /v1/stats/player?id=&name=` | One page, by Roblox ID first, then by any name they have used. `{ name, id, aka, team, plays, seasons, hof, ranks, teams, field: { seasons, career }, goal: { seasons, career }, titles, awards, allStar }`. `404 no_player` if the league has nothing on them. |

`teams` has the name and colors of every team on the page, because most past teams aren't in the hub's own list.

Lowest to be ranked: per game 3 games (10 all-time), save percentage 25 shots faced (200 all-time). Best seasons: 5 games, and 100 shots faced.

## How the races are scored

Staff pick the winners. The races only show who leads on stats. Each score was checked against the real winners of Seasons 10 to 30 who have a stat line; `test/stats.test.js` repeats that check.

| race | score | winner was 1st | top 3 | top 5 | of |
|---|---|---|---|---|---|
| MVP | points + 0.75 assists + 0.5 takeaways + 0.5 interceptions | 20 | 21 | 21 | 21 |
| OPOTY | points + assists, without the MVP race's leader (nobody has won both in one season) | 16 | 19 | 19 | 20 |
| DPOTY | 1.5 takeaways + interceptions | 15 | 20 | 21 | 21 |
| GKOTY | saves - half of goals allowed + 5 per win | 11 | 15 | 16 | 16 |
| Mr. Do It All | the lower of two shares: field score against the league's best, and saves against the league's best | 14 | 19 | 19 | 20 |
| Rookie | the MVP score, for players with no earlier season (test seasons don't count) | 5 | 9 | 9 | 13 |
| Calvitronic | points + 0.5 of assists, takeaways, interceptions and saves, divided by the same for the next best teammate ("biggest carry of a team"). Only a team's own best player, with at least a quarter of the league's best | 8 | 14 | 17 | 20 |

Calvitronic used to be the player's share of the whole team, which had the winner first 5 times and in the top 3 11 times.

Four past rookies had stats in an earlier season, so they can't be in that race as it is defined. The weights were picked with these same seasons, so expect new seasons to agree a little less.
