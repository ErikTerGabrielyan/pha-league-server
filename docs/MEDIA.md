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
| `/media/week.png` | Players of the Week (cached for an hour) |
| `/media/standings.png` | Current standings (cached for an hour) |

The first request for a game renders it (a few seconds). After that, the images come from the cache.

## Posting to Discord (off until a channel is set)

Staff turn it on with `/posts on` in Discord and off with `/posts off`; `/posts preview` shows one without posting it. What they choose there wins over
`MEDIA_CHANNEL_ID`, which also works. `/posts on` refuses the results channel (#league-games), where the game posts scores itself. The bot then posts one message per game: the recap as an embed, with the
final score image, plus the box score and POTG attached. It posts only the first time a game becomes final. It
never posts for `/import-results` backfills. A corrected or re-sent result refreshes the cached images but doesn't
post again. The bot needs Send Messages, Embed Links and Attach Files in that channel.

## Recaps

With `ANTHROPIC_API_KEY` set, Claude (`claude-opus-5-6`) writes the headline, the recap and 2 to 4 storylines,
using only the box score. It is told not to invent plays. Without a key, or if the call fails, a built-in template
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

Teams with a `logoUrl` in `server/media/config/teams.json` show that logo as their badge (files in `server/media/assets/logos/`). Every
other team shows its jersey. The player in a draft card always holds the jersey.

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
