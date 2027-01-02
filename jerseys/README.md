# League jerseys (league arena)

In a league game each side wears what the schedule says, and nobody can change it. In a primetime game a team can also pick its alternate or color rush. The season "Scrimmage" is free, and each new scrimmage starts in home against away.

- The league server sends `primetime` (true or false) and `jerseys: {home, away}` with each game: `home`, `away`, `alternate` or `color_rush`. Without them it's home and away.
- `ScheduledGames` publishes them as `JerseyHome`, `JerseyAway` and `Primetime` on `ReplicatedStorage.LeagueSetup`. `LeagueSetup` enforces them, also for games set up by hand. `LeagueSetupUI` only offers what is allowed.
- `alternate` is the style `nightlights` in `GameDirector.Jerseys`. A color rush is used once a team has the style `colorrush` there.
- `alike` (optional) lists this game's pairs that look alike, home first: `[["alternate", "away"]]`. In a primetime game a team can't pick into one of them. Home and away jerseys against each other are always allowed, also when they are on the list.
- The old chat commands (`Workspace.JerseyCommands`: `!home`, `!away` and the old teams) can't change a player on Home or Away in a league game: `LeagueSetup` puts the uniform back. Fans and scrimmages can still use them.
- A team without the jersey it's given wears the normal one of its side.

`rules.luau` holds the changes, on top of scheduled games and scrimmages.

```
lune run build.luau <arena> <out> <scrimmages build on top of scheduled games>
lune run test/run.luau <arena> <out> <the same build>
cd ../scheduled-games && lune run test/run.luau <arena> <jerseys out>   # the scheduled games tests with the rule in
```
