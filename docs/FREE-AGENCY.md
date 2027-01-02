# Free agency and waivers

Code: `server/src/free-agency.js`, `server/src/bot/free-agency-commands.js`.

## The season, step by step
1. **Before the draft.** From `/new-season` on, teams can't offer contracts in a season people sign up for. Staff can still use `/sign`. This needs the signup list and the season to have the same name ("Season 1"). Test seasons, and leagues that never open signups, aren't held.
2. **After the last pick: `/free-agency open`.** It shows who would be released, then a button does it. Everyone who signed up before the last pick and isn't on a team can sign anywhere. If `/draft-pool` isn't "only players who signed up", so can everyone who had linked Discord by then. Signups open again for late joiners. `/free-agency close` undoes it until waivers open.
3. **Late joiners.** Whoever signs up after the last pick is on waivers: no contract offers, no `/lft`, and not in the free agent lists. That counts from the last pick, not from the command. Staff can let one through with `/waivers clear` or `/sign skip_waivers:True`.
4. **Week 10.** Claims open at noon Eastern on the Monday of the first week 10 game and stay open 48 hours. `/waivers open` starts them by hand, and `/waivers settings` changes the week and the hours. Without a game in week 10 or later on the schedule, they only open by hand.
5. **Claims.** `/gm claim` (player, choice, who to release for cap room) and `/gm claims`. Other teams don't see them.
6. **Settling.** The worst record goes first and gets its highest claim that works, then the next team. After the best team it starts again from the worst. Order is wins minus losses, then goal difference, as on the website's standings. Teams still level get a fixed order drawn per season. A claim that would break the star cap fails. The player joins the team without having to accept.
7. **After that.** Whoever nobody claimed is a free agent. Somebody who joins later still gets their own 48 hours on waivers.

## Storage
`free_agency_pool` (who may sign this season), `waiver_claims`, and in `bot_settings` `free_agency:<season number>` and `waivers` (week and hours). Who is on waivers is worked out: signed up, not in the pool, and not on a team this season. So `signups.created_at` must be kept when signups are restored.

## Hub
`GET /v1/hub` has
```jsonc
"freeAgency": {
  "state": "none",            // none | held (before /free-agency open) | open
  "waivers": {
    "open": false, "week": 10,
    "order": ["KYO", "TOR"],  // worst record first
    "players": [{ "id": "789", "name": "LateLarry", "position": "Defense", "backup": null, "experience": "New", "stars": null, "closesAt": null }],
    "claims": [{ "teamId": "TOR", "claims": [{ "playerId": "789", "name": "LateLarry", "choice": 1, "release": null }] }]  // only teams this user runs
  }
}
```
Actions: `waiver_claim` (`playerId`, `choice`?, `releaseId`?, `fromTeamId`?) and `waiver_unclaim` (`playerId`, `fromTeamId`?). `offer_sign` is refused with `not_open`, `on_waivers` or `not_signed_up`. A late `signup` says so in its message.
