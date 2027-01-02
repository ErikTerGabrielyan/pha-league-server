# FBL PER and game grades

PER (Player Efficiency Rating) is how much a player produces per 20 minutes. It is one standard stat, shown next to
points and assists everywhere: the website, the hub, Discord posts, team finder cards and the graphics.
Code: `server/src/per.js` (the one source), with a copy for the graphics in `server/media/templates/lib.js`
(`test/per.test.js` keeps the two the same).

## Formula

    value = 2.7 PTS + 1.6 AST + 1.6 TKA + 1.6 INT - 1.6 TO - 0.8 missed shots + 2.5 SV - 1.5 GA
    PER   = soften(0.85 x value x 20 / minutes)

- Assists, takeaways and interceptions count the same (Erik's call).
- One game counts at least 8 minutes, so a 2-minute cameo can't read 80.
- `soften` leaves anything up to 20 alone and bends higher numbers toward 30, so nothing passes 30.
- A player who keeps and plays the field gets credit for both.

The scale reads like this (Test Season 0, and the seasons that tracked everything):

- About 13 is an average player.
- About 20 over a season is an MVP year. Best so far: buklau_01 22.7 and GoatedErik 22.2 in S29, beysann 20.8 and
  funnybear6 20.0 in the test season.
- The best single games read 27 to 30.
- Keepers: the best seasons read 22 to 26 (SuorinAir, NetflixOrCuddle, shopsovereign).

History: the S21+ spreadsheet had its own PER, (1.5 PTS + AST + TKA + INT - TO + 10 FG%) x 20 / minutes, averaging about
10. It gives the sheet's exact number for 71 of the 95 rows in its PER tables. It has no keeper part, and its flat FG% bonus
rewards a 1-for-1 cameo as much as a 10-for-10 game, so the league moved to the formula above.

## When PER is null

- A season or career needs at least 40 tracked minutes (200 for the all-time leaders list).
- A field season needs minutes, turnovers and shots. Before Season 29 the sheets don't have all three, so those
  seasons are null and show a dash. Keepers need minutes, saves and goals allowed, which go back to Season 21.
- A career PER only counts the seasons that have the stats for it. Test seasons are left out of careers.

## Where it is

| Place | Field |
|---|---|
| `GET /public/league` | `per` on every season row in `players[].f` and `players[].gk`; `players[].per = { f, gk, all }` for the career |
| `GET /public/live` | `per` on every player in a game's box (that game's PER) |
| `GET /v1/stats/player` | `per` on each season row and on `field.career` and `goal.career`; top-level `per` is field and goal together |
| `GET /v1/stats/leaders` | a leaders list with `key: "per"` (field and goal together) |
| Team finder and trade block cards | a `PER` cell after the others, left off when null |
| Player to watch (game previews) | a `per` stat, left off when null |

## Game grades

A game's letter grade comes from a game rating on the same weights, without the 0.85 scale or the soft cap:

    rating = value x sqrt(20 / minutes)      (at least 5 minutes counted)

A big game scores highest, and a strong short shift gets partial credit. Thresholds come from where games fall among
all FBL games:

| Grade | Rating | Share of games |
|---|---|---|
| A+ | 37+ | top 3% |
| A | 29 | next 7% |
| A- | 23 | next 10% |
| B+ | 18 | next 12% |
| B | 15 | next 13% |
| B- | 11 | next 13% |
| C+ | 8 | next 12% |
| C | 4 | next 10% |
| C- | 1 | next 8% |
| D | -4 | next 7% |
| F | below | bottom 5% |
