# Live coverage

`roblox/LiveCoverage.server.luau` sends FBL league games to the league server while they're played. It feeds the website's Live page,
game replays and the highlight clipper (`clipper.html` on the website).

## Putting it in the League Server place

1. Add a **Script** named `LiveCoverage` to **ServerScriptService** and paste the file in. No other script changes.
2. It reads the experience secret `fbl_game_key`, the same one `LeagueServerLink` uses.
3. For close-ups with camera directions, add a **LocalScript** named `LiveCoverageCamera` to **StarterPlayerScripts** and paste
   `roblox/LiveCoverageCamera.client.luau` in. Without it everything else still works.
4. It does nothing until `SERVER_URL` at the top is filled in.

It only listens: to BallManager's and Officiating's signals, and to the two calls GameDirector already makes to BallLog (`stat` and
`state`), which it passes straight on. If the league server is down, the game carries on.

It sends one web request a second. Scrimmages and `/testauto` matches on live servers are not sent. The league server turns down custom and past teams (the default casual match-ups): the script says so once, then stays quiet until the next match.

Around each goal it also records a close-up, 20 times a second: where everyone is and faces, jumps, where each player's camera points, and
the ball's height and speed. That is what the 3D goal replays are drawn from (`docs/LIVE-API.md`).

**Studio:** a `LeagueServerTest` StringValue in ServerStorage (Value = key, attribute `Url`) points it at a test server, like `LeagueServerLink`.

## Testing without Roblox

Needs [Lune](https://github.com/lune-org/lune) 0.11. Start a local league server (see the main README, and leave `DISCORD_TOKEN` empty), then:

```
cd live-coverage/test
lune run arena.luau http://127.0.0.1:3000 <GAME_API_KEY> 1 0.5
```

It runs the real script in a stand-in arena that plays a simple game. The last two numbers are speed and minutes per half.
At speed 20 a full game takes about a minute. Never point it at the real server.

To record one made-up goal with turning, jumping, cameras and ball physics, and see its close-up at `/public/games/<id>/clips/1`:

```
python3 play.py
lune run arena.luau http://127.0.0.1:3000 <GAME_API_KEY> 1 1 play.json
```
