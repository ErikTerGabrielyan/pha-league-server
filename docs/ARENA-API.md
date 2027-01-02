# Scheduled games in the arena

What the league arena uses to load a scheduled game in one tap, to send everyone for a game to that game's own server, and to delay or postpone it from inside. Same address, `X-FBL-Game-Key` header and error format as [HUB-API.md](HUB-API.md). Only the arena's server scripts may call these. Code: `server/src/arena-games.js`; the arena's side is in `scheduled-games/`.

All routes are `POST` with a JSON body. `gameId` is the schedule's own ID, the same as `schedule[].id` in `GET /v1/hub`, always a string. Times are in milliseconds. `staff` is set by the arena's server, never by a player's device.

## /v1/arena/games
No body. This season's games that still have to be played, soonest first, up to 20: from 6 hours ago to two weeks ahead.

```jsonc
{ "now": 1798900000000, "openMinutes": 60,
  "season": { "number": 31, "name": "Season 1", "test": false, "label": "Season 1" },   // label: what the arena files results under
  "games": [{ "id": "S1-DCP-NYH-abc", "at": 1798903600000, "opensAt": 1798900000000, "week": 3, "status": "scheduled",
              "primetime": false, "jerseys": { "home": "home", "away": "away" }, "alike": [["alternate", "away"]],
              "home": { "code": "DCP", "name": "DC Phantoms", "names": ["dc phantoms", "old name"] }, "away": {} }] }
```

`label` is the season's name, never its number: the history already has seasons 1 to 30, so "Season 1" is number 31. A result with that label counts for the current season.

`names` holds every name the arena may know the team by, in small letters.

`jerseys` is what each side wears: `home`, `away`, `alternate` or `color_rush`, by side. Follow it exactly and lock it. It can be something else than home and away in a normal game too, when the two would look alike. In a `primetime` game each side may also change to its own alternate or color rush in the arena until the game starts. `alike` lists this game's pairs that are too hard to tell apart, as `[homeJersey, awayJersey]`: refuse a pick that would make one. It can be empty. A missing field means home and away, not primetime. See [JERSEYS.md](JERSEYS.md).

## /v1/arena/game
`{ "gameId" }`. Answers `{ now, season, delays, game }`. `game` is the row above plus:
- `home.people` and `away.people`: `[{ "id", "name", "rank", "alts" }]`, best rank first. 1 owner, 2 head coach, 3 assistant coach, 4 player. The owner is there even when they aren't on the roster. `id` is null for someone signed before their Roblox ID was known: match them by name.
- `over`: it has a result.
- `move`: the request that waits for an answer, `{ "id", "by", "to", "at", "postpone" }`, or null.

## /v1/arena/enter
`{ "gameId", "place", "staff"? }`. Answers `{ "gameId", "serverId", "opensAt" }`. Put `serverId` in `TeleportOptions.ReservedServerId`. Every game has one ID for each place, made once, so everybody lands in the same server and two games at the same time are in two servers. Roblox starts the server when the first person arrives. If it closes, the same ID starts a new one.

Opens 60 minutes before game time (`/schedule join-opens`) and stays open until there's a result. Staff can go in any time. Otherwise `409` with a sentence to show.

## /v1/arena/claim
`{ "psid": game.PrivateServerId }`. A server asks which game it was started for. Answers like `/v1/arena/game`, or `404` when it wasn't made for one. The server must not take this from teleport data, which a player can fake.

## /v1/arena/time
`{ "user", "gameId", "staff"?, "action", "minutes"?, "offerId"? }`. Answers like `/v1/arena/game`, with `ok` and `message`.
- `delay` with `minutes` 5, 10, 15 or 30, and `postpone`. An owner or coach of one of the teams asks the other team. It's the same request as in the hub and `/gm move`, so it can be answered there too. When both ask for the same delay, it's agreed. League staff who don't run one of the teams change the time at once.
- `accept`, `decline` and `withdraw` with `offerId`. Staff may answer for a team.

A game that's late is delayed from now. An agreed change reaches the hub, the website and #game-times like any other.
