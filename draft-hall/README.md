# FBL draft hall

A draft night place for Roblox: a hall with a 182-stud main screen, 2,100 seats and a floor section for each of up to 12 teams. Owners scout and pick from their own screen, admins run the show from a control panel, and every pick is revealed with the player's avatar, all-time stats and awards. It runs on its own, and can save picks to the league server.

## Open it

Open `FBL Draft Hall.rbxl` in Studio and press Play. In Studio everyone is an admin. Press **P** or **Draft controls** for the panel, and **Screens** for a clear view of the big screens.

To put it in another place, insert `FBL Draft Hall.rbxm`. It has three pieces. Move each to the service in its name, then rename all three to `DraftHall`.

Saved drafts need a published place with **Game Settings > Security > Enable Studio Access to API Services** on to test them in Studio. The hall works without it, it just starts fresh each time.

## The building

It follows FBL's first draft and awards hall, only much larger. Players arrive outside on the red carpet and walk in the way they used to: red glass doors, the brick and tile lobby with the gift shop, the red stairs (now with every champion's banner), the hallway of statues, and out at the top of the theater, looking down at the stage.

- **The Hall of Fame** has a stand for each of the league's 24 members, in the jersey of the team they went in with, holding the ball. The list is `ServerScriptService.DraftHall.Data.HallOfFame`. Their titles, awards and numbers come from the all-time stats.
- **Five screens**: the main one and four side screens. Each has its own view, set in `Config.Screen` or live on the admin panel's Screen tab.
- **Screens** is a button for everyone: a still view of all five, then tap one (or its name) to fill the picture with it, and **Back to the hall** to return to your character. Windows stay open over it, so an owner can still make a pick. It's the `ScreenView` module.
- **Take a seat** puts anyone without a team section in a good free seat, so nobody has to do the whole walk. Owners, coaches and players have "Go to your section".

- **The player list** puts everyone on their FBL team in its color, with their role: Owner, Head coach, Coach, Player, or Pick 7 for someone just drafted. Players still in the draft are under Free agents and everyone else is the Crowd. It follows the league server, changes as soon as a pick is revealed, and goes back if the pick is undone (`ServerScriptService.DraftHall.Roles`). Discord team roles come from the league server, for picks made in live mode.

The stage, sections and lights are in `build/hall.luau` and the building is in `build/building.luau`.

## Change it

Both files are in `ReplicatedStorage > DraftHall`.

- **Config**: who the admins and hosts are, rounds, seconds per pick, order, star cap, effects, screens, colors, sounds, and the league server.
- **Teams**: names, colors, logos, jerseys and owners. Paste a Roblox image ID in `Logo` and it replaces the lettered crest everywhere.
- **The look**: the screens are styled like a sports broadcast: warm white pages, charcoal bars, FBL yellow blocks, red for live tags, and team colors as solid blocks. `Config.Theme` has those colors and the two fonts (Oswald for headlines, Roboto Condensed for the rest). The FBL ball is drawn in code; paste a Roblox image ID in `Config.Event.Logo` to use the real logo on the screens. The carpet runner, sign boards, signs and champion banners are in `build/arena.luau`, and the list of champions is `build/champions.luau`: add a season there and rebuild.
- **Scenes**: one module per screen view. Copy one to add your own; the panel lists it by itself.

Change `SaveName` in Config for each new draft.

| Role | Can do |
|---|---|
| Admin | Everything |
| Host | Change the screens and reveal picks |
| Team owner or coach | Pick while their team is on the clock, and hand out jerseys |
| Anyone | Scout players and save a private list; prospects can set the position they prefer |

## The admin commands

The league's own admin system, Adonis, is in `ServerScriptService > Adonis_Loader`, with the admin list from the league server (`Config > Settings`, under Ranks). Admins type `:cmds` in chat for the list, or press `'` for the console. Anyone at level 200 or higher there also gets the draft controls (`Access.CommandLevel` in Config), including people made admin in the game. `Access.Admins` still works on its own, so the draft controls don't depend on Adonis loading.

Two settings differ from the league server, because this place is public: `CreatorPowers` (gives Adonis's maker full admin) and `CodeExecution` (commands that run scripts) are off. It saves its data with its own key. The key isn't in git: to rebuild without losing the admins and bans saved in the game, first copy `settings.DataStoreKey` from the last hall file to `admin/datastore-key.txt`. Adonis loads its code from Roblox asset 7510592873 whenever a server starts, as it does in the league server.

## The door

An invisible door a few steps past the top of the stairs (`HallDoor` in the building) lets in owners, coaches, players, everyone on the draft board, admins, hosts and league staff. Everyone else stays at the top of the stairs, sees how to sign up, and is let in as soon as the league server has them, without rejoining. The server decides, and takes back anyone it finds on the far side.

- The panel's **Doors** tab switches it on or off, lists who isn't on the list, and lets in a guest by name. Guests are remembered until they're removed. Choosing someone for the lottery lets them in too.
- If the league server can't be reached when a server starts, the door opens by itself after `Doors.OpenAfterSeconds`. If it goes away later, the last list is used.
- League staff are `Doors.StaffRank` and up in the group, and the user IDs in `Doors.Staff` (the Board of Directors list from the league server).

## On draft night

- **Scouting** is on everyone's button bar. It searches the players still on the board and updates as picks are made. Starred players go on a private list that is saved between visits. Anyone who gets taken stays on the list, marked with who took them.
- When a team is on the clock, the same window opens by itself for its owner and coaches, starting on their list. Picking takes two presses.
- **Top 3 teams**: players can rank the three teams they'd most like to be drafted by. Whoever runs a team sees that in the same window: a tag on players who chose them, all three teams on the player's page, and a **Want us** filter with first choices first. Only owners, coaches and admins are sent this; fans and other players never are. It comes from `wants` on each prospect from the league server. Until the league has answers, a practice draft shows made-up ones marked SAMPLE (`Draft.SampleChoices`).
- Owners come from the league server once it's connected. Until then they come from `Owners` in Teams and the last league rosters.
- Each team gets a section with its sign, both jerseys hanging next to it, a walnut and marble owner's table for three, and one big walnut table for eight drafted players behind it, lit by gold candelabras. Only the team can sit there (`Sections.TeamSeatsOnly`).
- The furniture (tables, chairs, hosts' desk, podium) is plain Roblox parts, so it can be recolored in Studio. To change every table at once, edit `build/furniture.luau` and rebuild. The logo in the table, the lamps, the trim, the carpet, the seat backs and the tablets follow whichever team has the section.
- Players on a team walk into one of its jerseys to put it on. It goes over their own look, and anyone who isn't on the team can't wear it.
- Owners can also hand one over: they hold the prompt under their sign to take a jersey, then click next to one of their players to hand it over. That player wears it, also after respawning.
- A drafted player who is in the server gets a welcome with buttons to go on stage or sit with their team.

- When a pick is in, the team's owner walks up the stage steps to the podium at center stage. When the name is out, they walk around to the front of it, the drafted player comes up too, and the two hold up the team's jersey together, still and facing the crowd for `Reveal.PhotoSeconds`. If the player isn't in the server, their avatar stands in. Everyone goes back to their seat once the player's card comes down. If the owner isn't in the server, a coach goes. Teams with no jersey picture get one drawn in their colors. They still pick from their table. Turn it off with **Owner on stage for their pick** (panel, Screen tab) or `Reveal.OwnerOnStage`.
- The drafted player shows on the big screen and the stage in 3D, wearing the team's jersey in one of six poses (arms crossed, hands on hips, a raised fist, open arms and so on). Each player always gets the same one. If their avatar can't load, the screen keeps their normal Roblox picture. `Reveal.AvatarBody` switches between R15 and R6 bodies.
- **Worst first** (panel, Order tab) sets the order straight from the standings.
- **Call the pick**: while a team is on the clock, anyone else can choose a player in Scouting and press **Call this pick**. The clock screen shows who the crowd expects, as percentages. Nobody sees who called what. Right calls count up on the **Top callers** side screen, and an undone pick doesn't count.
- A trade (panel, Order tab) takes over the big screen for a few seconds, stays in the ticker, and the board marks the pick with the team it came from.
- After the last pick of a round, the round's picks are shown for `Reveal.ShowRoundSeconds` before the next clock.
- **At 0:00** (panel, Order tab) sets what happens when a team runs out of time: wait, skip them, or pick for them. Picking for them takes the top player left on the owner's saved list who fits the cap, then a coach's list, then the best rated player. It also works on a clock an admin has taken down to 0:00. The card says it was an auto pick.
- On a phone the scouting window has bigger buttons, with the list and the player on separate pages.
- When the last pick is in, the screen shows a recap with every team's picks, the highest rated player and the steal of the draft.
- If Roblox opens a second server, it shows the same draft a second or two behind. Admins, hosts, teams and players on the board are moved to the main one, and the second takes over if the main one closes.

## The lottery

An admin runs it from the panel's Lottery tab, before the draft starts.

1. Set the odds: **−** and **+** change how many balls a team has in the bowl (1 to 10, one each to start with), and the chance is next to it. A team's other balls come out once it's drawn.
2. Press **Bring out the bowl**. The glass bowl appears on the stage and the big screen follows along.
3. Press **Choose** next to anyone in the server. They're taken to the bowl and get a private screen: they close their eyes, feel around in the dark for a ball and click to take it. Everyone else sees them blindfolded with their arm in the bowl, moving as they move.
4. The rest is automatic: the lights go down, the ball comes apart, and they pull out a long roll of paper. They stretch it out, the pick first, then the team's name, then its jersey, and hold it over their head. Only then does the same banner roll out across the big screen, and the team and pick are read out loud. The banner is set down in its place at the back of the stage. The same person goes again until you choose someone else.
5. After the last ball, the draft order is set. The snake setting turns it around every other round, as usual.

Anyone in the crowd can press **Watch the bowl** for a close-up. The paper opens in front of their face, over the rim of the bowl, and goes up over their head, whatever size their avatar is; somebody small gets a box to stand on. Someone who waits too long gets a ball taken for them, someone who leaves or passes hands the turn back to you, and **Draw the rest by itself** finishes it with nobody at the bowl. Which team is in which ball stays on the server until its paper unrolls. The banner's design is in the `LotteryBanner` module.

`Draft.Lottery` in Config has the timings, the voice, and whether the first ball is pick 1 or the last pick (also a button on the tab).

Changing the order, rounds or snake setting before the draft starts clears any traded picks.

## The league server

The hall reads owners, rosters, free agents and all-time stats from FBL's league database. To switch that on:

1. On the Creator Dashboard, open the experience that holds the hall and add a secret named `fbl_game_key` with the league server's `GAME_API_KEY`. Never paste it in a script.
   Set the secret's domain to `pha-league-server-production-19293b7d.up.railway.app`.
2. Turn on **Allow HTTP Requests** in the experience's security settings.
3. Publish, then join the published game.

Studio doesn't see the dashboard's secrets when you press Play. To connect there too, add the same name, key and domain in Studio under **File > Experience Settings > Security > Local Secrets**.

If it isn't connected, the panel's Draft tab says why in red, and the hall tries again every 20 seconds.

`Backend.Mode` in Config decides what happens to picks:

- `"practice"` (how it ships): reads the real league but can't change it. The screens say PRACTICE. Testing in Studio is always practice.
- `"live"`: draft night. Each revealed pick goes to the database, Discord and the website right away. If the server is down, picks wait and are sent when it's back.

Practice drafts are saved apart from the live one, so draft night starts clean. Scouting lists carry over.

**Before draft night:** picks go to whichever season the league is on, and that season's name shows on the admin panel. Start the new season first (`/new-season` in Discord), or the picks land in the current one and count against its rosters and star cap. Then set the mode to `"live"`, publish, and check that the panel says LIVE with the right season.

Without the key, the hall runs on the league data it was built with. The calls are in [docs/DRAFT-API.md](../docs/DRAFT-API.md).

## Build and test

Needs [Lune](https://github.com/lune-org/lune) 0.11. From this folder:

```
lune run build/build.luau dist
lune run test/sim.luau "dist/FBL Draft Hall.rbxl"
```

To draft against a real league server on this machine, start one with an empty `SQLITE_FILE` and run the `league` part (it refuses any address that isn't localhost):

```
FBL_SERVER=http://localhost:8787 FBL_KEY=<its GAME_API_KEY> lune run test/sim.luau "dist/FBL Draft Hall.rbxl" /tmp league
```

The test runs the real scripts through whole drafts against a stand-in for Roblox (`test/mock.luau`). It can't check lighting, physics or how avatars load, so look at those in Studio. `node build/gen-data.mjs` refreshes the stats that ship with the hall.
