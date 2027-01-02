# Arenas and team facilities

Which servers are open right now, who is in them, and who may go into a team's own facility. Same address, `X-FBL-Game-Key` header and error format as [HUB-API.md](HUB-API.md). Only a place's server script may call these.

Scheduled games have their own servers and routes: [ARENA-API.md](ARENA-API.md).

Nothing here touches standings, the schedule or the media bot: it only lists servers. Everything played in a facility is marked as a scrimmage.

## How a facility works
- Each active team has one, with one Roblox reserved-server ID for each place, and it never changes. A new facility place gets new IDs by itself. New teams get one by themselves.
- The team's owner, coaches and rostered players can always join, and lose that when they leave the roster (their commands go off within 20 seconds). A linked alt counts as its main account. League staff can always join.
- `status` decides about everyone else: `private` (invited guests only), `scrim` (anyone on a league team) or `open` (everyone).

| role | who | in the facility |
|---|---|---|
| `boss` | owner, HC, AHC, league staff | every command, and can kick teammates |
| `player` | on the roster | every command except kicking teammates |
| `guest` | let in by the status or an invite | plays, no commands |
| `null` | not let in | sent back to the hub. Someone already inside stays as a guest until they leave |

## POST /v1/venues/enter
The hub, when someone presses Join on a facility. Body `{ "user", "teamId", "staff"?, "place"? }`. `place` is the facility place ID the hub is about to teleport to. Always send it: without it every place gets the same older ID for that team.
Answers `{ "serverId": "<guid>", "team": "DCP", "name": "DC Phantoms" }`. Put `serverId` in `TeleportOptions.ReservedServerId`. `403 forbidden` with a sentence to show when they can't join.

## POST /v1/venues/claim
A facility server, when its first player arrives. Body `{ "psid": game.PrivateServerId, "user" }`.
Answers `{ "id", "name", "color", "color2", "logo" }`, the team it belongs to (`logo`: its Roblox image ID or null, shown in its arena). The server must not take this from teleport data, which a player can fake. `403 forbidden` when that player didn't come from the hub.

## POST /v1/venues/beat
Every arena and facility server, every 20 seconds, and at once when someone joins or leaves. A server that is silent for 65 seconds drops off the list.

```jsonc
{
  "job": "<game.JobId>", "kind": "arena",          // or "facility", with "team": "DCP"
  "place": "81668714713302", "max": 40,
  "players": [{ "id": "456", "name": "HammerHank", "staff": false }],
  "game": { "live": true, "scrimmage": false, "home": "DC Phantoms", "away": "New York Hammers",
            "homeScore": 3, "awayScore": 2, "clock": "P2 4:10",
            "scheduleId": "S1W3G2",   // the schedule game it was set up from, or "" (scrimmage, set up by hand)
            "reserved": true              // it runs in that game's own server, which can't be joined by job ID. The hub's list leaves it out. game is null without teams
  "closing": true                                  // only when the server shuts down
}
```

Answers `{ "ok": true }`. A facility also hears `status`, `roles` (`{ "<user id>": { "role", "team" } }`) and `message`, the sentence for anyone whose role is null. For its panel it gets:

```jsonc
"guests": [{ "id": "999", "name": "Newbie", "minutes": 720 }],        // minutes left on the invite
"teams": [{ "id": "NYH", "name": "New York Hammers", "status": "scrim", "online": 4, "scrim": "asked_you" }]
```

`scrim` is what there is between the two teams, seen from this one: `asked_you`, `waiting` (this team asked), `go` (they said yes, this team may visit), `coming` (this team said yes) or null.

## Challenges
Through `POST /v1/hub/action`, by anyone on the team: `facility_challenge` `{ "otherTeamId" }` and `facility_answer` `{ "otherTeamId", "accept" }`. A challenge waits 15 minutes. After a no, the same team can ask again 5 minutes later. A yes lets the team that asked into the other's facility as guests for 2 hours, even while it's private. Two challenges that cross count as a yes. They are kept in memory, so a restart forgets them.

## In GET /v1/hub
```jsonc
"venues": {
  "next": 12,                       // the next scheduled game's id, or null
  "arenas": [{ "job", "place", "online": 9, "max": 40, "players": ["HammerHank"], "since": 1767225600000, "game": {} }],
  "facilities": [{ "teamId": "DCP", "status": "scrim", "mine": true, "canJoin": true,
                   "online": 4, "max": 30, "players": [], "since": null, "game": null }]   // one per active team
}
```

The list of open servers is kept in memory. After a restart it fills again within 20 seconds.

## GET /public/board
For a game's main menu. No key, so places without the league key can read it, and no player names. Kept for 5 seconds.

```jsonc
{
  "now": 1767225600000,
  "season": { "name": "Season 1", "started": true },   // started: false before the season: games is empty and arenas don't say who plays
  "games": [{ "id": "S1W3G2", "at": 1767225600000, "week": 3,
              "home": { "id": "DCP", "name": "DC Phantoms", "short": "DCP", "color": "#6A2BE0", "color2": null, "logo": null }, "away": {},
              "live": true, "homeScore": 3, "awayScore": 2, "clock": "2nd half",
              "opensAt": 1767222000000,             // when people can join
              "arena": { "job": "<job>", "online": 9, "max": 40 } }],   // the open arena hosting it, or null. job is null for a game's own server. Next 20, soonest first. A late game stays for 3 hours
  "nextRelease": { "week": 4, "at": 1767830400000 },   // or null
  "arenas": [{ "job", "place", "online": 9, "max": 40, "gameId": "S1W3G2", "game": {} }]   // game as in the report, or null
}
```

An arena hosts the game whose ID it reports as `scheduleId`. Without one, it's the game between the same two teams within 12 hours of now.
