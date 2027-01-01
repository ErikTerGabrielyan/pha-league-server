# Game saves

Saves every league game in the arena while it's played, so an official can bring it back after a crash, or go back to before an
exploiter spoiled it. **Only installed in private test copies of the League Server so far.** `install.lua` refuses to run in the live place.

## Commands

For players on the Refs team. In Studio, anyone.

| Command | What |
|---|---|
| `/saves` | The latest games and their codes |
| `/saves FBL-7K3Q` | That game's saves, with score, clock and number |
| `/restore FBL-7K3Q` | Its newest save |
| `/restore FBL-7K3Q 12:30` | The last save at or before 12:30 on the clock |
| `/restore FBL-7K3Q #41` | That exact save |
| `/resume` | Start play once everyone is back (10 second countdown) |
| `/cancelrestore` | Put it away. It can be restored again |

The person who restored a game can go back to their own team before `/resume` or `/cancelrestore`. Everything else needs the Refs team.

Officials see the game's code in their chat when it starts. If a game is being played here, or was still running elsewhere in the last
45 seconds, `/restore` says what it goes back to and has to be typed twice. Right after a game ends, `/restore` waits until the results are
off the screen.

## What comes back

Score, half, clock, Last Attack and overtime, timeouts, violations, both rosters, lineups, managers, and every player's stats. Players who
join later go back to their team and box. Play restarts with a tip-off. In a Last Attack, or overtime with a team behind, the right
team's keeper gets the ball instead.

Not kept: where the ball and players were, hot and cold rings, and captain scrimmages. Live coverage keeps
goals that were undone in the same server, so recaps leave out comebacks and runs for those games. It starts at a tip-off, so a game
restored in a new server during a Last Attack isn't on the website's Live page.

## How it stays safe

- It saves every 10 seconds, and after every goal, timeout, new half and official takeover. A crash loses 10 seconds at most while Roblox's data stores work.
- A normal shutdown or update saves once more at the end, with the managers and lineups from just before everyone left.
- A save is never written over. The newest 30 automatic ones stay, then one a minute. Goals and other moments all stay. Games older than 14 days, or past the newest 40, are deleted.
- After going back, the save that was picked becomes the newest, so another crash can't bring the spoiled one back. The spoiled ones stay listed.
- Only the server script reads or writes saves. Players' games have no remote for it.
- One server owns a game. Restoring moves it: the old server stops and can't send a result. A finished game can't be restored. So nothing counts twice.
- If data stores are down when a game ends, the result waits about 5 minutes for the ownership check, then is sent anyway. That is the one case where two servers could both send one.
- If the server crashes in the moment between a game being marked finished and its result being sent, that result is lost and the game can't
  be restored. Enter it by hand.
- If GameSaves is missing or fails to start, the arena plays as before.

Saves are in the data store `FBL_GameSaves_v1` (`FBL_GameSaves_v1_StudioTest` in Studio). They don't go through the league server.

## Discord log

Each restore is sent once to `POST /v1/restores` (see `docs/GAME-SAVES.md`), only where `LeagueServerLink` is installed and set up.
Staff pick the channel with `/posts on what:Restored games channel:#your-channel`. It's off until then.

## Installing in a test copy

Open the place in Studio's Edit mode, run `install.lua` once in the command bar, then publish. It checks every script first and changes
nothing if one isn't what it expects. It adds `GameDirector.GameSaves` and changes a few lines of `Main`, `LeagueClipboard` and, if
it's there, `LeagueServerLink` (see `patches.luau`). The originals go in `ServerStorage.GameDirectorBackups`, ending in
`_before_GameSaves_2027-01-01`.

With "Enable Studio Access to API Services" off, saves in Studio only last until you press Stop, so only going back within one test
can be tried there. The published game doesn't need that setting.

## Trying it with two people

A league game in the published game needs full line-ups. `small-games.lua`, run once in a test copy's command bar, allows 1 a side in that
place only, and running it again takes it out. Then follow `two-person-test.md`.

## Testing outside Studio

Needs [Lune](https://github.com/lune-org/lune) 0.11 and the arena's exported scripts, which aren't in this repository.

```
cd game-saves
mkdir -p out
lune run build.luau <arena source folder> out
lune run test/run.luau <arena source folder> out
lune run test/install.luau <arena source folder> out
```

The tests run the arena's real `Main`, `TeamManager`, `LeagueSetup` and `LeagueClipboard` on several pretend servers that share one
data store. The ball and the referee's calls are stand-ins. `install.lua` here was built from version 44 of the private test copy.
