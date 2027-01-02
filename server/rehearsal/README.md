# Season rehearsal

Plays a made-up season on a local copy: the real server code, a throwaway database and a stand-in for Discord. `preload.mjs` blocks every connection that isn't local, so nothing reaches the real Discord, league or Roblox. Posts that would go out are captured and printed.

```
cd server
node rehearsal/season.mjs     # signups, teams, draft, free agency, signing a free agent
node rehearsal/games.mjs      # two games at once, servers, delays, results, standings
node rehearsal/moves.mjs      # offers, trades, releases, late joiners, week 10 claims
node rehearsal/arena.mjs <lune> <arena source> <empty out folder>   # the arena's own scripts against that server
```
