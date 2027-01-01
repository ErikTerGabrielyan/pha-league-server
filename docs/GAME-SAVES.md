# Restored games (arena → league server → Discord)

The arena saves its own games (`game-saves/`). When an official restores one, it tells the league server, which posts one line for staff.
Nothing is stored here, and no game, stat or result changes. Results still come only from `POST /v1/results`.

## `POST /v1/restores`

Needs `X-FBL-Game-Key`.

```json
{
  "code": "FBL-7K3Q", "save": 41,
  "home": "Philadelphia Phantoms", "away": "Northern Nightmares", "homeScore": 3, "awayScore": 1,
  "period": 2, "clock": 750, "savedAt": 1798800000,
  "by": { "id": 123456, "name": "RefOne" }, "sameServer": false
}
```

`clock` is the clock players see, in seconds (750 is 12:30). `savedAt` is when that save was made, in Unix seconds.
Answers `{ "ok": true, "posted": true }`. `posted` is false when no channel is set or Discord is having trouble.

Staff pick the channel with `/posts on what:Restored games channel:#your-channel`, and stop it with `/posts off`.
