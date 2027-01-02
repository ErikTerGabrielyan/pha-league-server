# Post-game media

After every official FBL game the server can make three images and a written recap, and post them to Discord:
the final score card, the full box score, and Player of the Game (the MVP award, with their Roblox avatar).
It also makes a weekly **Players of the Week** card (the four best single-game lines of the last 7 days) and the
current **standings**.

Everything is read from the league database, so it works for games sent by the arena (`POST /v1/results`),
results read from #league-games, and `/import-results` alike.

## Previews (always on)

| URL | What |
| --- | --- |
| `/media/games/<gameId>/final.png` | Final score |
| `/media/games/<gameId>/boxscore.png` | Box score |
| `/media/games/<gameId>/potg.png` | Player of the Game |
| `/media/games/<gameId>/recap.json` | Headline, recap and storylines |
| `/media/game-of-the-week.png` | This week's Game of the Week (404 when there isn't one) |
| `/media/week.png` | Players of the Week (cached for an hour) |
| `/media/standings.png` | Current standings (cached for an hour) |

The first request for a game renders it (a few seconds). After that, the images come from the cache.

## Posting to Discord (off until a channel is set)

Staff turn it on with `/posts on` in Discord and off with `/posts off`; `/posts preview` shows one without posting it. What they choose there wins over
`MEDIA_CHANNEL_ID`, which also works. `/posts on` refuses the results channel (#league-games), where the game posts scores itself. The bot then posts one message per game: the recap as an embed, with the
final score image, plus the box score and POTG attached. It posts only the first time a game becomes final. It
never posts for `/import-results` backfills. A corrected or re-sent result refreshes the cached images but doesn't
post again. The bot needs Send Messages, Embed Links and Attach Files in that channel.

## The media bot (season games only)

`/media on channel:#...` has the bot cover actual season games by itself. It is off until staff turn it on.

| Post | When |
| --- | --- |
| Matchup preview | up to 3 hours before a game on `/schedule`: records, streaks, the season series, players to watch |
| Recap | after the game: the three images above, with league storylines |
| Game of the Week | Mondays at noon Eastern, see below |
| Weekly roundup | Mondays at noon Eastern: Players of the Week, standings, and the week in a few lines |

A game is covered when the current season isn't a test season, both teams are in the league now, and the result matches a game on
`/schedule`: the same two teams, up to 5 hours after its start time (or an hour early). Every game those teams play that night counts.
Anything the arena calls a scrimmage never reaches the server as a result. `/media on` during a test season is fine: it waits, and
starts once `/new-season` makes a real one.

- `/media status`: the switch, and the last posts and skipped games with the reason
- `/media feature`: choose the Game of the Week yourself. Leave the game empty to go back to the automatic pick
- `/media preview`: see a recap, matchup, roundup or the Game of the Week privately, test season or not
- `/media post`: post a skipped game by hand
- `/media off`

A covered game isn't posted again by `/posts on what:Score graphics and recaps`; that one still handles the games the media bot leaves
alone. A corrected result edits the post. If the images can't be made, the words go out without them. A post Discord refuses is tried
up to three times. `/import-results` never posts. What was posted is kept in the `media_posts` table.

Owners can put a game on `/schedule` between themselves with `/gm game`, and those count as season games too. For a friendly, leave it
off the schedule or set the arena to Scrimmage.

Results now point at their schedule entry (`games.schedule_id`), and a played entry leaves `/schedule list`, the hub and `/public/live`.

### Game of the Week

`server/src/featured.js` picks one game a week (Monday to Sunday, Eastern) from the released schedule and keeps it. It weighs how good both
teams are (half), how even they are (a fifth) and the best player on each side (the rest). Until a team has played 5 games, the star
ratings on its roster stand in for part of its record. The pick waits for Monday noon, and until nobody has touched that week's games for
30 minutes, unless the first one starts within 2 hours. Nothing is picked in a test season.

The graphic shows one player from each team with their averages per game (`server/src/watch.js`): the best line this season among players
in at least a third of the team's games. Before that, the highest rated player on the roster, with the averages of the last season they
played at least 3 games in, labeled with that season. The same two players are on the game day, starting soon and tip-off graphics, and those
carry a Game of the Week tag when it's that game.

#### Players in uniform

Both players are always shown in the kit their team wears in that game. Roblox only hands out a picture of an avatar in its own clothes,
so the server uses, in this order:

1. The player's own avatar in uniform, from `server/media/assets/uniforms/<TEAM>/<Roblox user id>-<home|away>.webp`. If only the other
   kit is there, that one.
2. A faceless player drawn in the team's kit (`server/media/templates/figure3d.js`), with a goalkeeper pose for goalkeepers. This works
   for every team with a kit picture, and in the team's colors without one.

The pictures in 1 come from Roblox Studio. Capture each player in a still pose twice, once on pure black and once on pure white, named
`<TEAM>-<Roblox user id>-<home|away>-<black|white>.png`. Then, with `pip install pillow numpy`:

    python3 scripts/cut-captures.py <folder of captures>

The away player stands on the left and the home player on the right, so capture the away kit running to the right and the home kit running to
the left: a picture can't be flipped without flipping the team name. Commit the new files and deploy. A traded player needs a capture in the new team's kit.

It's one post a week. If the game moves within the week, the post is edited. If it's postponed, cancelled or moved to another week, another
game is picked and the post changes to it. When the pick is made under 3 hours before the game, only the game day post goes out.

The hub (`featured` in `GET /v1/hub`) and the website (`featured` in `GET /public/live`) get the same pick, or null, even while `/media` is off:

```jsonc
{ "title": "Game of the Week", "gameId": "S31-...", "at": 1801612800000, "week": 2, "venue": null, "status": "scheduled",   // scheduled | live | final
  "away": { "id": "PHX", "name": "Phoenix Prophecy", "record": "5-1", "place": "1st", "score": null,   // record and place are null before their first game; score is set once final
    "player": { "id": "123", "name": "Someone", "stars": 4.5, "pos": "F", "season": null, "games": 6,   // or null. season: which older season the numbers are from
      "perGame": [{ "key": "pts", "label": "Points", "value": 7.5 }] } },   // svp is a percentage
  "home": { /* the same */ },
  "image": "/media/game-of-the-week.png" }   // on this server, public
```

### New owners

`/owner-reveal` announces new team owners one at a time (`server/src/owner-reveal.js`). `add` lines one up and shows staff the graphic in
private. **Reveal now** under that preview posts it in #franchise-owners (or the channel from `/owner-reveal channel`) and only then
makes the person the team's owner and gives them its role. `/team-owner` shows the new owner in Discord and the hub right away, so don't
use it first if the reveal should be a surprise.

If Discord times out or the server restarts mid-post, the bot doesn't guess: the preview then asks staff to check the channel and either finish
it or post it again. A copy that discord.js sends by itself after a slow answer is dropped by Discord (`enforceNonce`).

One tall picture, `owner.html`, with text big enough to read on a phone: the owner in the team's home kit, career numbers with all-time ranks and
up to five trophies, then the team's titles, Finals, all-time record, best season, leaders and Hall of Fame. A team without a past season says
"New franchise" instead.

Everything comes from `GET /public/league`. Test seasons don't count, and a renamed team keeps the history from its old names. Seasons with no
saved win-loss record are named on the graphic. There are no title rosters for Seasons 28 and 29, so those titles count only for the champion's
owner and for the Finals MVP who played for them; for anyone else on those teams, the preview tells staff it was left out.

The owner's picture is `uniforms/<TEAM>/<Roblox user id>-home-reveal.webp`, or else their normal one in uniform. Capture it as described
under "Players in uniform", named `<TEAM>-<Roblox user id>-home-reveal-<black|white>.png`. Without either, a faceless player stands in beside their headshot.

### Storylines

`server/src/storylines.js` works these out from saved games, with no AI: win and losing streaks, streaks ended, upsets, first wins,
first place, the night's and the season's series, season highs, scoring streaks, career milestones (test seasons don't count), playing a
former team, and the biggest win. When live coverage recorded the game and ends on the official score, also comebacks, scoring runs and
the winning goal.

## Beat writers

`server/src/writers.js` runs three automated writers, each with its own name, picture and voice. All are off until staff run `/writers on`,
and quiet in a test season. Nothing they write reaches the league by itself: a draft goes to a private staff channel with Post, Rewrite
(3 at most) and Skip. An unanswered draft expires after 2 days (3 for the power rankings). `writer_drafts` keeps every draft, so none posts twice.

| Writer | Covers | When |
| --- | --- | --- |
| Topper Shelf | Power rankings: this week's rank, last week's, a green or red arrow, and why | Mondays from noon Eastern |
| Penn Signwell | Signings, trades and releases of well-known or highly rated players, or a batch of 4 or more. Not draft picks, which have cards | 20 minutes after the last move, at most 2 a day |
| Hot Mike | A joke and a 24 hour poll | Tuesdays and Fridays from 3 PM Eastern |

**The ladder** (`server/src/power-rankings.js`) is saved in `power_rankings` every Monday at noon of a real season once a game has been played,
even with Topper off. It is never changed after that, so a corrected result shows up in the next one. The order comes only from a score out of 100: 50 for win
rate, 30 for average margin (10 or better is full marks) and 20 for opponents' win rate, with two even games added for every team.

**The words** come from Claude when `ANTHROPIC_API_KEY` is set (`FBL_WRITERS_MODEL`, default `claude-opus-5-6`), and from a built-in writer
without a key or with `FBL_RECAP_WRITER=template`. Claude only gets facts from the league's data. A draft with a number, a player or a link that isn't in those facts is thrown
away, and after two of those the built-in writer steps in. That check can't catch every wrong claim, which is why staff read each draft.

Commands: `/writers setup | on | off | preview | status | leave-out` (`leave-out` keeps a player out of Hot Mike's posts). The bot needs
**Manage Webhooks** in the channel they post in, because each writer posts through a webhook of its own.

## Recaps

With `ANTHROPIC_API_KEY` set, Claude (`claude-opus-5-6`) writes the headline, the recap and 2 to 4 storylines,
using only the box score and the storylines above. It is told not to invent plays. Without a key, or if the call fails, a built-in template
writes them from the same numbers, so a post always goes out. Set `FBL_RECAP_WRITER=template` to force the template.

## Running cost

Rendering uses headless Chromium (installed in the Docker image). It starts only when an image is needed, renders
one image at a time (about 250 to 400 MB of RAM for a few seconds), and closes after 3 idle minutes
(`MEDIA_BROWSER_IDLE_MS`). If Chromium is missing or crashes, a warning is logged and the preview URL answers 503.
The API and bot are unaffected. Images are cached in `media/` next to the database on the volume. The oldest are
deleted past `MEDIA_CACHE_MB` (default 100).

## By hand

    node scripts/render-media.js <gameId> ...     # one or more games
    node scripts/render-media.js week standings   # the weekly images

The templates, fonts and jerseys live in `server/media/` (the same templates as the fbl-graphics project).
Posed 3D renders in `server/media/assets/renders/<username>/` are used instead of the flat avatar when present.

## Draft night

Every pick the draft hall saves in live mode gets a card: the pick number and round, "The <team> select", the
player's name, stars and position, their all-time FBL career and honours, and a photo of the team's owner and the
player holding up the team's jersey together, made from their Roblox avatars. Practice picks never reach the server.

- Preview: `/media/draft/<season>/<overall>.png`
- Posting: `/posts on what:Draft pick cards`. In the transactions channel the card replaces the plain draft post, which comes back if the card can't be made.
  Without a choice made in Discord, it goes to `MEDIA_DRAFT_CHANNEL_ID`, or `MEDIA_CHANNEL_ID` if that's empty. Neither set = nothing is posted.
- `MEDIA_DRAFT_ROUNDS`: how many rounds get a posted card (0 or empty = every round).
- By hand: `node scripts/render-media.js pick:<season>:<overall>`

A Roblox server can't send its own screenshot out. A player's client can take one with CaptureService, but only
uploads it as a Roblox asset after the player agrees to a prompt, so the photo is recreated from the avatars instead.

## Team logos

A team's badge on every graphic is its logo if it has one, else its jersey. An owner's approved pick (`/gm logo`) wins. Otherwise it's the `logoUrl` in `media/config/teams.json`, a file in `media/assets/logos`. Only teams whose logo Erik has approved have a `logoUrl` there: so far Toronto. Draft cards still show the jersey being held up.
