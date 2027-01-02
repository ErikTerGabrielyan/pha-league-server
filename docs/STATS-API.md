# Stats API (hub Stats tab)

Player pages, league leaders and award races. Read-only, worked out from the same feed as `GET /public/league` (so approved old accounts are already joined) and kept for a minute. Code: `server/src/stats.js`.

Same base URL and `X-FBL-Game-Key` header as the [hub API](HUB-API.md). `GET /v1/hub` has `"stats": true` when the server answers these routes.

A stat that wasn't tracked in a season is `null`, never 0. Test seasons can be looked at, but never count toward careers or all-time lists.

| route | answer |
|---|---|
| `GET /v1/stats/leaders?season=&per=&with=` | `season`: a number, `all`, or empty for the current one. `per=game` for averages. `with=per` adds a seventh list, `per` (PER, field and goal together; 40 minutes in a season, 200 all-time). Without it the answer keeps the six lists older hubs know. `test: true` marks a test season, so the hub can show it to staff only. `{ season, name, per, seasons: [{ n, name, test? }], leaders: [{ key, players: [{ rank, name, id, team, value }] }], teams }`. Keys: `pts ast tka int sv svp`, up to 25 players each. `400` for a season without stats. |
| `GET /v1/stats/races` | The current season. `{ season, name, test, races: [{ id, name, players: [...], last: { name, season } }], teams }`. Ids: `mvp opoty dpoty gkoty roty mdia calvitronic`, up to 5 players each, best first. `calvitronic` players have `share`, in percent. |
| `GET /v1/stats/players` | Everyone with a page: `{ players: [{ name, team, seasons, first, last, aka, now }] }`. `now`: has played this season. |
| `GET /v1/stats/player?id=&name=` | One page, by Roblox ID first, then by any name they have used. `{ name, id, aka, team, plays, seasons, per, hof, ranks, teams, field: { seasons, career }, goal: { seasons, career }, titles, awards, allStar, rating }`. `per` is PER for field and goal together over the seasons that count; every season row and `career` also has `per` (docs/PER.md), null when not tracked or under 40 minutes. Rows added up from games also carry `perValue` and `perMin`, the totals PER is worked out from (they skip lines saved at 0:00). `rating` is `{ stars, season, final }` or null, as in `me.rating` of the hub. `404 no_player` if the league has nothing on them. |

`teams` has the name and colors of every team on the page, because most past teams aren't in the hub's own list.

Lowest to be ranked: per game 3 games (10 all-time), save percentage 25 shots faced (200 all-time).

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
| Calvitronic | the player's share of their team's points + 0.5 of its assists, takeaways, interceptions and saves ("biggest carry of a team") | 5 | 11 | 16 | 20 |

Four past rookies had stats in an earlier season, so they can't be in that race as it is defined. The weights were picked with these same seasons, so expect new seasons to agree a little less.
