# PHA Front Office (hub) API

Base URL: `https://pha-league-server-production.up.railway.app`

Every `/v1` call needs the header `X-FBL-Game-Key: <GAME_API_KEY>`. Keep the key in the place's server scripts only (for example in a server-only ModuleScript or a secret); never send it to clients. Bodies are JSON.

Only the place's server can call these endpoints, so the server trusts what it sends: `user` is the Roblox UserId of the player on whose behalf the call is made, and `staff` should be set only when the place has checked the player's group rank.

## GET /v1/hub?user=<robloxUserId>[&staff=1]

Everything one Front Office screen needs, for one player.

```jsonc
{
  "season": { "number": 0, "name": "PHA Test Season 0", "cap": 10 },
  "me": {
    "id": "123",                 // the user you asked about
    "linked": true,              // has linked Discord with /link
    "discordUsername": "erik",
    "role": "owner",             // "owner" | "coach" | "player" | "staff" | null
    "teamId": "DCP",             // team they own, coach or play for, else null
    "staff": false,
    "rating": { "stars": 3.5, "season": "Season 30", "final": false }  // or null. final: true once the board's vote for the signup season has closed
  },
  "teams": [{
    "id": "DCP", "name": "DC Phantoms", "short": "DCP", "color": "#6A2BE0",
    "ownerId": "123", "ownerName": "OwnerErik",
    "wins": 0, "losses": 0, "capUsed": 3,
    "players": [{ "id": "456", "name": "HammerHank", "role": "P", "stars": 3 }]  // role "P" | "HC" | "AHC"
  }],
  "freeAgents": [{ "id": "789", "name": "FreeAgentFred", "stars": null }],
  "schedule": [{                 // next 30 upcoming games, then the last 10 finals, this season only
    "id": 12, "at": 1767225600000,   // epoch ms
    "homeId": "DCP", "awayId": "NYH",
    "week": 3,                   // the season week, or null for a game added by hand
    "status": "scheduled",       // "scheduled" | "live" | "final"
    "homeScore": null, "awayScore": null, "venue": null,
    "primetime": false,          // a primetime game: teams may wear an alternate or color rush
    "jerseys": { "home": "home", "away": "away" },   // what each side wears: "home" | "away" | "alternate" | "color_rush". Both missing on older servers
    "move": null                 // or { "id": 7, "at": 1767312000000, "byTeamId": "NYH" } when a move request is pending.
                                 // The move also has "postpone" (true: no new time wanted, "at" is the old time) and
                                 // "instead" (the time this one answers, or null for a first request)
  }],
  "featured": null,              // this week's Game of the Week with a player from each team, see docs/MEDIA.md. Missing on older servers
  "postponed": [],               // games without a time, same shape, "at" is the old time. Missing on older servers
  "nextRelease": { "week": 4, "at": 1767830400000 },   // when the next hidden week comes out by itself, or null
  "offers": [{                   // pending offers this player can see
    "id": 7, "kind": "sign",     // "sign" | "trade" | "move" | "game"
    "text": "DC Phantoms offer FreeAgentFred a contract (1★)",
    "fromTeamId": "DCP", "toTeamId": null, "toPlayerId": "789",
    "canAnswer": true, "canWithdraw": false,
    "gameId": null, "at": null,  // for "move" and "game"
    "canCounter": false,         // true when `counter` may answer it with another time
    "expiresAt": 1767484800000
  }],
  "transactions": [{ "at": 1767225600000, "text": "DC Phantoms signed HammerHank (3★)" }],
  "signup": {
    "form": 2,                   // oldNames, Fielder and owner applications work. Missing on older servers
    "backups": true,             // a signup can name a backup position. Missing on older servers
    "open": true, "season": "Season 1", "count": 2,
    "blocked": null,             // or a sentence saying why this person can't sign up (an alt)
    "mine": { "position": "Defense", "backup": "Goalkeeper", "experience": "New", "note": null, "oldNames": ["OldName"], "at": 1767225600000 },   // or null
    "teams": ["DCP", "NYH"],     // the teams an owner application can name: every team but folded ones, whether or not it plays now
    "owner": { "mine": { "picks": ["DCP", "NYH", "BOS"], "owned": "FBL", "where": null, "why": "...", "roster": null, "at": 1767225600000 } },   // mine is null without an application. Only ever this person's own
    "rated": false,              // true once the board's star ratings for this season are final
    "players": [{ "id": "789", "name": "FreeAgentFred", "position": "Defense", "backup": null, "experience": "New", "stars": null }]   // newest first, up to 200. stars is the final rating
  },
  "ratings": {                   // the board's star vote, or null for anyone who may not vote
    "season": "Season 1", "open": true,
    "voters": 3,                 // how many people have voted
    "players": [{ "id": "789", "name": "FreeAgentFred", "position": "Defense", "backup": null, "experience": "New",
      "votes": 2, "mine": 3.5,   // this person's own vote, or null
      "self": false,             // true for their own row, which they can't rate
      "average": 3.25,           // null until they have voted or the vote has closed
      "last": 3 }]               // most recent past rating, or null
  },
  "draftTimes": {               // when the owners can draft, or null: only owners and the board get it, once staff ask
    "open": true, "at": null,   // at: the draft time staff picked
    "days": ["2027-01-04"],     // the days asked about, as calendar days in each owner's own time zone
    "from": 1001804, "length": 388,   // the half hours covered: the first one (since 1970) and how many
    "hours": 2,                 // how long the draft takes
    "me": "123",                // the owner this person is, or null for a board member who only looks
    "owners": [{ "id": "123", "name": "OwnerErik", "team": "DC Phantoms", "teamId": "DCP", "color": "#6A2BE0", "free": "0110..." }],   // one 0 or 1 per half hour, or null before they answer
    "best": [{ "at": 1767225600000, "until": 1767236400000, "free": 4, "missing": ["HammerHank"] }]   // up to 3
  },
  "history": {                  // stats from an old Roblox account
    "aka": ["OldName"],         // old names already counted for this account
    "request": { "oldName": "OtherOld", "status": "pending", "at": 1767225600000 }   // "pending" | "declined", or null
  },
  "venues": { "next": 12, "arenas": [], "facilities": [] },  // open servers and team facilities, see VENUES-API.md
  "portal": {                   // the Transfer Portal. Missing on older servers
    "lft": [{ "id": 3, "at": 1767225600000, "until": 1768435200000, "mine": false, "note": "Backup goalie looking to learn",
      "playerId": "789", "name": "FreeAgentFred", "position": "Goalkeeper", "backup": "Defense", "stars": 3,
      "stats": { "title": "Career", "side": "4 seasons", "cells": [["48", "Games"], ["210", "Saves"]], "lines": [], "honors": "2x champion" } }],  // cells, or lines when there are no numbers to show
    "lfp": [{ "id": 4, "at": 1767225600000, "until": 1767830400000, "mine": true, "note": "", "teamId": "DCP", "positions": ["Goalkeeper"],
      "record": "5-2", "place": "2nd", "placeOf": "of 6 teams",   // place is null before a team's first result
      "owner": { "id": "123", "name": "OwnerErik" }, "people": [{ "id": "456", "name": "HammerHank", "stars": 3 }],
      "count": 1, "interested": false,
      "who": [{ "id": "789", "name": "FreeAgentFred", "stars": 3, "at": 1767225600000 }] }],  // only for the people who run that team
    "me": { "lft": { "can": false, "why": "You can post once a week. ...", "nextAt": 1767830400000, "postId": 3, "editsLeft": 5, "backUntil": 1767226200000 }, "lfp": { "can": true, "postId": null, "editsLeft": 0, "backUntil": null } }   // editsLeft: changes left to the post they wrote. backUntil: taking it down before this gives the post back, or null
  },
  "tradeBlock": [{ "playerId": "456", "teamId": "DCP", "at": 1767225600000, "note": "Looking for a goalie" }],  // players teams are open to trading, newest first. Names and stars are in teams[].players. Missing on older servers
  "signRelease": true,          // offer_sign takes releaseIds. Missing on older servers
  "stats": true                 // player pages, leaders and award races are at /v1/stats, see STATS-API.md
}
```

Who manages a team: its owner (set in Discord with `/team-owner`) and its HC/AHC.

## POST /v1/hub/action

Body: `{ "user": "<robloxUserId>", "action": "<name>", "staff"?: true, ...fields }`

Success: `200 { "ok": true, "message": "..." }`, a sentence to show the player.
Failure: `4xx { "error": "<code>", "message": "..." }`, where the message is readable and can be shown as is.

| action | fields | who | what happens |
|---|---|---|---|
| `offer_sign` | `playerId`, `stars`? (staff only; owners' offers use the player's rating), `role`? (`P`/`HC`/`AHC`), `releaseIds[]`?, `fromTeamId`? | owner/coach, staff | Pending offer; the bot DMs the player Accept/Decline buttons. `409 over_cap` if the team would be over the star cap, unless `releaseIds` names enough of its own players to make room. They're released in the same step as the signing, only once the player accepts and only as many as are still needed. Only the team sees who. |
| `release` | `playerId` | owner/coach of that team, staff | Released right away; posts to #transactions. |
| `offer_trade` | `teamId`, `giveIds[]`, `getIds[]`, `fromTeamId`? | owner/coach, staff | Pending offer for the other team's owner/coaches. Refused with `over_cap` if either team would be over the star cap afterwards. |
| `offer_move` | `gameId`, `at` or `postpone: true`, `fromTeamId`? | owner/coach of either team, staff | Pending request for the other team. `postpone` asks to put the game off without a new time. For a postponed game, `at` offers its new time. If the other team already asked, this answers them with another time. |
| `counter` | `offerId`, `at` or `postpone: true` | whoever has `canAnswer` on a move or game request | Answers with another time. The old request closes and a new one goes the other way, as many rounds as it takes. |
| `offer_game` | `teamId`, `at`, `venue`?, `fromTeamId`? | owner/coach, staff | Pending request for the other team. Accepting puts the game on the schedule, at home for the team that is short of home games. When that's equal, the asking team is at home. |
| `team_edit` | any of `name`, `color`, `color2` (`#RRGGBB`), `logo` (Roblox image ID or link), `fromTeamId`? | owner/coach, staff | Pending request that only league staff can answer. Accepting changes the team everywhere and renames its Discord role. |
| `answer` | `offerId`, `accept` (bool) | whoever has `canAnswer` | Accepting carries it out and posts to Discord (#transactions, or for moves #game-times, or #schedule while no game times channel is set). |
| `withdraw` | `offerId` | the sender (`canWithdraw`) | Offer withdrawn. |
| `signup` | `name` (the Roblox username), `position` (`Goalkeeper`/`Fielder`/`Offense`/`Defense`/`Anywhere`), `backup`? (the same list without `Anywhere`, and different from `position`; left out = unchanged, `""` or `null` = none), `experience` (`New`/`Some`/`Veteran`), `oldNames`? (up to 5 usernames; left out = unchanged, `[]` = none), `note`? (up to 100 characters, already filtered by the game) | anyone who linked their Discord, but not alts, while signups are open | Signed up for the season. Sending it again updates it. `409 signups_closed` when closed, `404 not_linked` without a link. An old name with league history also becomes a request in `/history`. Rosters aren't touched. |
| `owner_apply` | `name`, `picks` (3 different team codes, best first), `owned` (`No`/`FBL`/`Other`/`Both`), `where`? (up to 100), `why` (up to 300), `roster`? (up to 300). The game filters the text first | anyone signed up as a player, while signups are open | Application to own a team, for staff only. Sending it again replaces it. `409 not_signed_up` without a player signup. |
| `owner_withdraw` | | the player | Application taken back. The player signup stays. |
| `rate` | `playerId`, `stars` (a number, 0 to 5 in half stars) | the Board of Directors and up, as Discord says | Their vote on a signed-up player. Sending it again changes it, until staff close the vote. Nobody can rate themselves. |
| `draft_times` | `from`, `free` (as in `draftTimes`) | team owners, while staff are asking | The half hours they're free. Sending it again replaces it. `409 not_open` when staff aren't asking, `409 season_changed` if the days changed meanwhile. |
| `claim_history` | `name` (the Roblox username), `oldName` (typed) | anyone | Asks staff to count an old account's stats, awards and titles for this one. Sending again replaces it. If the old account sends one naming the new account back, that confirms the request instead. |
| `claim_withdraw` | | the player | Request taken back. |
| `signup_withdraw` | | the player | Taken off the list, and any owner application with it. |
| `facility_status` | `status` (`private`/`scrim`/`open`), `teamId`? | anyone on that team, staff | Who may join the team's facility. |
| `facility_invite` | `guestId`, `name`, `teamId`? | anyone on that team, staff | That player can join for 12 hours. |
| `lft_post` | `position`, `backup`?, `show`? (`season`/`career`/`best`/`awards`), `note`? (up to 120 characters, no links) | linked free agents who run no team | Post in the Transfer Portal and in #looking-for-team. Once in 7 days per person, up for 14 days. `409 too_soon` before that. |
| `lfp_post` | `positions[]` (`Goalkeeper`/`Fielder`/`Offense`/`Defense`), `note`?, `fromTeamId`? | owner/coach | The same for a team, in #looking-for-players. Once in 24 hours per person, up for 7 days. Takes the place of the team's last post. |
| `lft_edit`, `lfp_edit` | the same as `lft_post` and `lfp_post` | whoever wrote the post that's up | Changes that post in the hub and in Discord. Doesn't count as a new post. Up to 5 changes per post, then `409 too_many`. `404 no_offer` with no post up. |
| `portal_close` | `postId` | whoever posted it, the team's owner/coaches, staff | Post taken down. Within 10 minutes of posting it doesn't count, and they can post again: up to 2 times a week for a player, a day for an owner or coach. `message` says which. After that the limit still counts. |
| `interest`, `interest_withdraw` | `postId` of a team's post | linked free agents who run no team | The team's owner and coaches see who it is and get a DM the first time. To answer, they use `offer_sign`. |
| `block_add` | `playerId`, `note`? (up to 120 characters, no links) | owner/coach of that player's team, staff | On the trade block, and posted in #trade-block. They come off by themselves when they leave the team. Owners can't be listed. |
| `block_remove` | `playerId` | the same | Off the trade block. |
| `facility_uninvite` | `guestId`, `teamId`? | anyone on that team, staff | Invite taken back. |

`fromTeamId` is only needed when someone manages more than one team, or for staff acting for a team.

`at` accepts epoch ms, epoch seconds, an ISO time with zone, or `"YYYY-MM-DD HH:MM"` (optional `am`/`pm`) in league time (America/New_York).

Offers expire after 3 days (`team_edit` after 14). `teams[]` also carries `color2` and `logo` (a Roblox image ID, or null). `/public/league` teams with a logo also get `logoUrl`, a picture address, once Roblox has approved the image. A team's owner can't be traded, and only staff can release one. A team can have 10 requests waiting at once. A move request also expires when the game starts. Signing a player in any way (an accepted offer, the draft or staff) voids their other sign offers. A trade offer ends as soon as a player in it leaves that team. An offer that no longer fits under the star cap stays open with `held: true` (and says so in its text) until there's room, or it runs out. Every acceptance re-checks the cap and roster rules at that moment.

Error codes: `bad_request` 400 (also the default for rule errors such as cap or roster limits), `unauthorized` 401, `forbidden` 403, `no_offer`/`no_team`/`no_game` 404, `offer_closed`/`duplicate`/`game_started`/`game_final` 409. Always show `message`.

## Test posts (Erik only)

Made-up transactions sent to Discord, to see how they look and that the game reaches it. They run through the real drawing and posting code, save nothing, ping nobody, are marked TEST POST, and have their buttons switched off. Only the Roblox IDs in `TEST_PANEL_USERS` may use these (FBL's default is Erik); anyone else gets 403. For them, `GET /v1/hub` also answers `testPanel: true`.

- `GET /v1/test-posts?user=` → `{ online, kinds: [{ key, label, needs, usual }], channels: [{ id, name, private, problem }], teams: [{ id, name }] }`. `usual` is the channel that kind really posts in, or null. `problem` says why the bot can't post there, or null.
- `POST /v1/test-posts` `{ user, name, kind, channel, team?, toTeam?, player? }` → `{ ok: true, channel, posts, picture, url, ms, message }` once Discord has it, or `{ ok: false, message }`. `channel` is an id from the list or `"usual"`. `recap` and `weekly` use made-up games while there are no finished ones. Allow about 40 seconds.
- `POST /v1/test-posts/delete` `{ user }` → `{ ok, deleted, message }`. Finds test posts by their mark in the newest 100 messages of each channel.

`message` is always plain words to show as is.

## Discord side
- `/gm offers|sign|trade|game|move|release|team` does the same things as the actions above for owners and coaches. Trade, game and move requests are also sent to the other team's owner and coaches as a DM with Accept/Decline buttons, and whoever asked hears the answer.
- Team change requests go to `STAFF_CHANNEL_ID` (or the link log) with buttons for staff; staff also see them in `/gm offers`.
- `/gm logo` lets a team's owner (not its coaches) pick one of the designs in `media/assets/logo-designs` or attach their own picture (PNG, JPG or WebP, 128 to 4096 pixels a side, up to 4 MB; it is drawn again at 512 by 512). Off until staff run `/logos open`. Each pick goes to the private channel named there with the picture, and can only be accepted in Discord: here it shows with `canAnswer: false`. `/logos choose` does the same for any team, for staff.
- An approved logo shows at once in the Discord graphics that have logos. The hub, the draft hall and the website show `logo` and `logoUrl`, so it also has to be on Roblox, which moderates it. With `ROBLOX_ASSETS_KEY` and `ROBLOX_ASSETS_CREATOR` set the server uploads it. Without them staff get the file to upload, and link it with `/logos roblox team image`. Until then `logo` is null.
- `/schedule list [team]`, `/schedule add home away when [venue]`, `/schedule move game when`, `/schedule postpone game`, `/schedule cancel game`, `/schedule edit game [swap_sides] [primetime]`, `/schedule jersey game team jersey`, `/schedule balance` (changes are staff only). Owners and coaches pick their own jersey with `/gm jersey`. `/public/live` games have `primetime` and `jerseys` too.
- Weeks built with "Save and release week by week" are hidden here, in `/public/live` and from `/schedule list` until staff release them (`/schedule weeks` or `/schedule auto-release`). `games.status` is `planned` until then.
- `/team-owner team member|roblox_id` (admin only).
- `/team add|edit|remove` manages teams (admin). New teams show up in `teams` right away.
- `/rate stars member|player` sets a player's star rating for the season (staff). Free agents show it in `freeAgents[].stars`.
- `/history list|approve|decline|undo` decides requests to count an old account's history (staff). Approved links are applied when the feed is built, so `undo` puts everything back.
- `/signups list|open|close|remove|owners|clear|undo-clear` runs season signups (staff). `clear` empties the current list after a confirm button, with or without the owner applications, and `undo-clear` puts back the last cleared one. Closing makes the list the draft pool. `owners` reads the applications to own a team.
- `/draft-time open|status|close` asks the team owners when they can draft (staff).
- `/star-votes status|close|reopen` runs the board's star vote (staff). Closing it makes each average, to the nearest half star, that player's rating for the season.
- `/lft` and `/lfp` show a preview with a random background and post it in the channels named `#looking-for-team` and `#looking-for-players` (the bot needs View Channel, Send Messages, Embed Links and Attach Files there). Posts made in the hub go there too. Notes written in Discord haven't been through Roblox's text filter, so a Roblox place must filter every `note` before showing it. A post comes down by itself when the player joins a team.
- `/trade-block add|remove|list` is the same trade block. Each player gets a post in the channel named `#trade-block` (same permissions as above), with a button that offers a trade for them. Its notes need Roblox's text filter too. Putting a player back on within a day changes their last post and sends no new one.
- `/portal status|remove` shows where posts go and takes one down (staff). `/check-setup` checks these channels.
- `/cap stars` sets every team's star cap for the current season (staff).

Only players who linked Discord with `/link` appear in `freeAgents` and can be offered contracts.
- `/sign`, `/release`, `/trade`, `/roster` work as before and show up in the hub at once.

Free agency after the draft and waivers for late joiners add `freeAgency` to the view and the `waiver_claim` and `waiver_unclaim` actions: see [FREE-AGENCY.md](FREE-AGENCY.md).
