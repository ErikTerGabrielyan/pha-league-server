# League Server door (off)

`LeagueDoor.server.luau` goes in `ServerScriptService` of the League Server, next to `ArenaReport` (it uses its `VenueLink`). It does nothing until `ON` at the top is `true`. It replaces the old rank script, which stays off.

With it on, these people can be in the League Server:
- anyone with group rank 3 or higher (today: Team Owners and staff)
- in a scheduled game's own server: both rosters, with linked alts
- in the normal arena: the rosters of the games on the schedule (next two weeks), because JOIN goes through there
- the user IDs in `INVITED`

If the league server doesn't answer, only the rank and `INVITED` count. Nothing a player brings along is used.

Test: `cd arena-door; lune run test/run.luau`
