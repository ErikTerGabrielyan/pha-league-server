# Draft hall API

What the FBL draft hall (`draft-hall/`) calls. Every call needs the header `X-FBL-Game-Key: <GAME_API_KEY>`, from server scripts only. `user` is the Roblox user ID the call is made for, and `staff` is set only when the place has checked that person is an admin. Errors are `{ "error": "<code>", "message": "..." }`, and the message can be shown as is.

## GET /v1/draft

```jsonc
{
  "season": { "number": 0, "name": "Test Season 0", "cap": 25, "test": true },
  "teams": [{ "id": "WPG", "name": "Winnipeg Snowpiercers", "city": "Winnipeg", "nick": "Snowpiercers",
              "color": "#0C3D7D", "color2": "#00A6FF", "logo": null, "ownerId": "123", "ownerName": "Voccid", "capUsed": 5,
              "players": [{ "id": "456", "name": "Someone", "role": "P", "stars": 3.5 }] }],
  "prospects": [{ "id": "789", "name": "FreeAgent", "stars": null, "position": "Defense", "registered": true }],
  "pool": "any",
  "fullPool": true,
  "standings": ["TOR", "KYO"],   // active teams, best first, from the newest season with games
  "picks": [{ "overall": 1, "round": 1, "teamId": "WPG", "playerId": "789", "name": "FreeAgent", "stars": 4, "at": 1767225600000 }]
}
```

Only active teams are listed. `prospects` is everyone who can be drafted: linked free agents (`registered: true`), plus people without a team who played in the last three numbered seasons or were on a roster. Current owners and alt accounts are left out. `stars` is this season's rating, or their last known one. `position` is null until they choose.

Staff can change who can be drafted with `/draft-pool` in Discord. `pool` is `any` (the default, as above plus anyone who signed up), `linked` or `signups`. With `linked`, `prospects` holds only linked free agents and a pick of anyone else is refused with `not_linked`. With `signups`, it holds only people who signed up for the season in the Front Office game, and a pick of anyone else is refused with `409 not_signed_up`. `/signups close` switches to `signups`. Someone on a roster is never listed. `experience` (`New`, `Some`, `Veteran` or null) comes from the signup. `backup` is the second position a signed-up player chose, left out if there is none.

## GET /v1/draft/profile?id=&lt;robloxUserId&gt;&amp;name=&lt;username&gt;

One player's preferred `position`, what they usually play (`plays`: `Goalkeeper`, `Field` or `Both`), all-time totals, ranks, awards, titles and seasons. `404 no_player` if the league has no history for them. Test seasons are listed but not counted in totals.

## POST /v1/draft/pick

`{ "user", "staff", "overall", "round", "teamId", "playerId", "name", "stars", "override", "season" }`

Puts the player on the roster, logs a DRAFT transaction, and has the bot post it and give the team role. `stars` is the rating on the hall's board, which only admins can change; without one the player joins unrated. `override` (go over the cap) only counts for staff. Answers `{ ok, pick, already, season, cap, capUsed }`.

Sending the same pick twice is safe: the second answer has `already: true` and nothing changes. `409 pick_taken` means that pick number is saved as someone else; `409 on_team` means the player is already on a roster. `season` is optional: when it is sent and the league has moved to another season, the pick is refused with `409 season_changed`.

## POST /v1/draft/position

`{ "playerId", "position" }`. Saves the position a player prefers. The hall only sends a player's own choice. Answers `{ ok, position }`.

## POST /v1/draft/undo

`{ "user", "staff": true, "overall" }`. Staff only. Removes the pick, the roster spot and the transaction. Refused if the player has moved since. Answers `{ ok, undone }`.
