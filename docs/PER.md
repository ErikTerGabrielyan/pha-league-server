# FBL PER and game grades (proposal)

## What it measures
PER (Player Efficiency Rating) is how much a player produces per 20 minutes, on a scale where an average FBL player scores **15**. Fielders and goalkeepers share the scale, so an average keeper is also about 15.

## Formula
For one game, or added up over a season:

    value = 2.7 PTS + 1.9 AST + 1.6 TKA + 1.6 INT - 1.6 TO - 0.8 missed shots + 2.75 SV - 1.65 GA
    PER   = value x 20 / minutes     (at least 8 minutes counted, so a 2-minute cameo can't read 80)

A player who spends part of a game in goal gets credit for both.

The old league spreadsheet (S21+) also had PER per 20 minutes, crediting points first, then assists, takeaways and
interceptions; its exact formula isn't recorded and its average was about 10. These weights were fitted on the 24 games of
Test Season 0 (Dec 6-20, 2026) so the average is 15 for fielders and keepers alike.

Season PER: add up the season's stats, then apply the formula; 40 minutes played to count on leaderboards. Re-fit the scale
once a full season is in, so the average stays 15.

## Game grades
A game's grade comes from its rating: value x sqrt(20 / minutes), at least 5 minutes counted. A big game scores highest,
and a strong short shift gets partial credit. Thresholds come from where games fall among all FBL games:

| Grade | Rating | Share of games |
|---|---|---|
| A+ | 39+ | top 3% |
| A | 31 | next 7% |
| A- | 24 | next 10% |
| B+ | 19 | next 12% |
| B | 15 | next 13% |
| B- | 11 | next 13% |
| C+ | 8 | next 12% |
| C | 4 | next 10% |
| C- | 1 | next 8% |
| D | -4 | next 7% |
| F | below | bottom 5% |

Formula in code: FBL.value / FBL.per / FBL.rating in server/media/templates/lib.js, and gameRating in server/src/media.js.
