# FBL league server: going live on Railway

FBL runs the same code as PHA, as its own Railway service with its own database, game key and bot. PHA's service is not touched.

## Steps for Erik

### 1. Discord Developer Portal
The bot made in December was deleted, so this one replaces it.
1. In the [Developer Portal](https://discord.com/developers/applications), press **New Application** and name it `FBL League Office`.
2. On its **Bot** page, make sure **Public Bot** is on (so FBL's owner can add it), and turn on **Message Content Intent** (so it can read #league-games). Save.
3. **Reset Token**, copy it, and paste it after `DISCORD_TOKEN=` in `Documents\Flickball\FBL League Server\railway-variables.txt`. Never paste it in chat.

Done: the new bot's Application ID is `1588051526574809237`.

### 2. Railway
1. In a project, **Create > GitHub Repo > `pha-league-server`**. This adds a second service. Leave the PHA one alone.
2. New service > **Settings > Source**: set the branch to `claude/project-thread-ehv0ps`. Once the pull request is merged, change it to `main`.
3. **Variables > Raw Editor**: paste the whole of `railway-variables.txt`.
4. Right-click the service > **Attach volume** > mount path **`/data`**. The Free plan allows one volume in total, and PHA already uses it, so this needs the **Hobby** plan ($5 a month).
5. **Settings > Networking > Generate Domain**, then **Deploy**. The address isn't secret.

### 3. Adding the bot to the FBL Discord
Only someone with Manage Server can do this. Send them this link:

<https://discord.com/oauth2/authorize?client_id=1588051526574809237&scope=bot+applications.commands&permissions=268553216>

It asks for Manage Roles, View Channels, Send Messages, Embed Links, Attach Files and Read Message History. It does not ask for Administrator.

### 4. In the FBL Discord
1. **Server Settings > Roles**: drag the bot's role above the team roles.
2. Let the bot see and post in #transactions and #schedule, and see #league-games.
3. Give the bot's role **Attach Files**, which the score graphics need. The first invite link didn't include it.
4. Run `/check-setup`. It lists anything still missing.
5. Run `/import-results channel:#league-games` once to load the games played since the seed. Running it twice never double counts.

### 5. In the Roblox game
Add an experience secret named `fbl_game_key` holding the `GAME_API_KEY` value from `railway-variables.txt`, and put the Railway address in the hub's and arena's server setting.

## What is loaded on first start
- Every team in the league's history, the Season 30 data and earlier seasons, Test Season 0 with its 14 games up to December 12, and current rosters.
- Six active teams. Winnipeg Snowpiercers is folded (#transactions, December 20). Its history is kept.
- Northern Nightmares has the two players posted in #transactions on December 15.
- Team owners come from the owner spot on each roster. Change one with `/team-owner`, which also moves the team's Discord role.
- Team roles follow the league: whoever is on a team or owns it has its role, and loses it when they leave. This needs a linked Discord account and the bot's role above the team roles.

## How it differs from PHA
- Bloxlink gives verified players the **Flickballers** role on `/verify`, so the bot doesn't hand it out. There is no Free Agent or Signed Player role; set `FREE_AGENT_ROLE_NAME` or `SIGNED_ROLE_NAME` if FBL adds them.
- `/link` gives a player who is on a roster their team role. Bloxlink keeps setting nicknames.
- The bot never creates roles on start (`CREATE_TEAM_ROLES=false`), and posts no welcome message.
- League Administrators, Board of Directors and server admins can sign, release and trade. They can also use `/import-results`, `/new-season`, `/delete-season`, `/team`, `/team-owner` and `/owner-reveal`, which PHA keeps for server admins (`STAFF_RUN_LEAGUE=true`).
- It refuses commands from any Discord server other than FBL's.
- A game only counts when both teams are in the league now. Casual matches between past or made-up teams aren't saved. If a team comes back, run `/team add` first; games it already played can then be loaded with `/import-results`.

## Admin cheat sheet
| To... | Use |
|---|---|
| See what's still missing | `/check-setup` |
| Link an account | `/link code` in #bot-commands, with the code shown in the game. It shows the Roblox account and asks "Is this yours?" before it links |
| Undo a bad link | `/unlink` |
| Use our own verification instead of Bloxlink | `/verification on role:@Flickballers` (see below) |
| Get your roles back after leaving and rejoining | `/myroles` (anyone) |
| Sign, release, trade | `/sign`, `/release`, `/trade` |
| Set a team's owner | `/team-owner team:TOR member:@someone` |
| Reveal a new owner | `/owner-reveal add team:TOR member:@someone`, then **Reveal now** when it's time |
| Bring back an old team | `/team add code:WPG` |
| Rate a player | `/rate stars:3 member:@someone` |
| Schedule games | `/schedule add`, `/schedule move`, `/schedule cancel` |
| Build a whole season | `/schedule build start:2027-02-05 nights:Fri 8pm, Sat 8pm` (see below) |
| Take back a built season's unplayed games | `/schedule clear` |
| Release the next week of games | `/schedule weeks` |
| Release each week by itself | `/schedule auto-release when:Mon 6pm` (`off` to stop) |
| Postpone a game | `/schedule postpone` |
| Switch home and away, or make a game primetime | `/schedule edit` |
| See if home, away and primetime are even | `/schedule balance` |
| Post new times and tip-off graphics | `/game-times on channel:#game-times` (then `/game-times preview`) |
| Ping teams before games, with check-in | `/reminders on channel:#...` (then `/reminders status`) |
| See who's coming, or who didn't show | `/reminders checkins` |
| Load past results | `/import-results channel:#league-games` |
| Start a real season | `/new-season`. Leave `number` empty: the history already has a season 1, and used numbers are refused. `clear_owners:true` starts with no team owners. Last season's team roles come off in Discord, and the reply lists anyone who hasn't linked |
| Keep a channel for posts from the game and the bot | `/channel-lock lock` (`status` lists them, `unlock` opens one). See below |
| Delete a finished test season | `/delete-season`, after `/new-season`. It shows what goes and what stays, and deletes only when you press the button. It saves a full copy first. Real seasons and the current one are refused |
| Approve a team's new name, colours or logo | `/gm offers` (or the buttons in the staff channel, if `STAFF_CHANNEL_ID` is set) |
| Let owners pick their team's logo | `/logos open` with a private staff channel. `/logos close` stops it |
| Save a copy of the league | `/backup now` |
| Go back to a saved copy | `/backup restore` |

| See what the bot posts and where | `/posts status` |
| See the graphics without posting them | `/posts preview` |
| Post score graphics and recaps | `/posts on what:Score graphics and recaps channel:#...` |
| Have the bot cover season games by itself | `/media on channel:#...` (then `/media status`) |
| See what the media bot would post | `/media preview` |
| Set up the beat writers (drafts wait for staff) | Give the bot **Manage Webhooks** in the news channel, then `/writers setup`, `/writers preview` and `/writers on` |
| Choose the Game of the Week yourself (the bot picks one every Monday) | `/media feature` |
| Post draft pick cards | `/posts on what:Draft pick cards channel:#transactions` |
| Stop either one | `/posts off` |
| Put a picture bar on every move in #transactions | `/move-bars on` (add `signups:False` to leave out new sign-ups) |
| See which backgrounds each kind of move picks from | `/move-bars status` |
| Add a background to a group | `/move-bars add move:... background:...` or attach your own `image` (1200 by 240 fits best). It takes the team's colors unless you set `keep_colors:True` |
| Take one out, or go back to the ones it came with | `/move-bars remove move:... background:...`, `/move-bars reset` |
| See sample bars without posting them | `/move-bars preview` (add `move:` to see that kind's whole group) |
| Go back to plain move posts | `/move-bars off` |
| Open season signups | `/signups open` |
| See who signed up | `/signups list` |
| Read who applied to own a team | `/signups owners`, and `/signups owners player:` for one in full |
| Empty the signup list and start over | `/signups clear`. It shows how many it covers and asks whether to clear the owner applications too |
| Put back the list you cleared last | `/signups undo-clear` |
| See how the board's star vote is going | `/star-votes status` |
| Ask owners when they can draft | `/draft-time open`. They mark their free hours in the hub's Draft time tab |
| See the times owners share | `/draft-time status` |
| Tell owners when the draft is | `/draft-time close time:2027-01-09 8:00 pm` (Eastern) |
| End the star vote | `/star-votes close` (see below) |
| Close signups and draft from that list | `/signups close` |
| Check requests to count an old Roblox account's stats | `/history list`, then `/history approve` or `/history decline` (add `old-name` if they named more than one) |
| Separate two accounts again | `/history undo` |
| Choose who can be drafted | `/draft-pool` |
| Log every game an official restores in the arena | `/posts on what:Restored games channel:` a staff channel |
| Read, edit and post the next dev log | `/devlog` (first time: `/devlog channel:#game-update-log`) |

Score graphics, recaps, draft cards, the log of restored games and the dev log are all off until staff turn them on. The game already posts scores in #league-games, so the graphics need another channel, and the bot refuses that one. In #transactions, a draft card takes the place of the plain draft post. The bars are off until staff turn them on too, and a pick that gets a card there never also gets a bar. The bot needs Attach Files in #transactions; if a bar can't be drawn, the plain post stays.


### Our own verification

A `/link` code is only shown to a player inside Roblox, so using one proves the account is theirs. With `/verification on` the bot also gives the verified role and sets the nickname to the Roblox name, which is what Bloxlink does today. It's off until staff turn it on. To switch over:

1. In Bloxlink's settings, write down which roles and nicknames it gives. Group rank roles and its nickname style are not copied: ours gives one role and the plain Roblox name.
2. Run `/verification on role:@Flickballers`. If Bloxlink gives new members an "Unverified" role, add it as `remove:`. The reply lists anything in the way. New members must be able to see and use #bot-commands before they're verified.
3. Run `/verification catch-up`. Everyone who linked before gets the role. Their nicknames stay as they are.
4. Have someone who isn't verified link, and check their role and nickname.
5. Then remove Bloxlink. Until then both bots can run side by side.

People Bloxlink verified who never used `/link` keep their role, because our bot never takes it away. `/unlink` leaves it on too. Someone who leaves the server and comes back uses `/myroles`, since a linked account gets no new code. If Roblox won't let an account link, staff give the role by hand. `/verification off` stops it all.

### Locked channels

In a locked channel the bot deletes what people type and shows them a short note, which goes away after 8 seconds. Posts from the game, webhooks and bots stay, and so does anything league staff write. Commands, buttons and threads keep working. Don't take Send Messages away instead: Discord then refuses slash commands there.

The transactions, schedule, #looking-for-team, #looking-for-players and #trade-block channels are locked from the start, and so is any channel staff choose for graphics, draft cards, the dev log, game times, the media bot or reminders. #league-games, #bot-commands and staff channels stay open. Staff can lock #league-games or any other text channel.

The bot needs Manage Messages in each one, next to View Channel and Send Messages. `/check-setup` says where it's missing.

### Old offers

When an offer ends, its Discord message says why and loses its buttons, and it leaves the hub. That happens when the player signs somewhere, a team takes it back, it runs out, or a player in a trade leaves that team. An offer that doesn't fit under the star cap any more says it's on hold, and opens again once there's room.

### Posting limits

A player can post with `/lft` once a week, and an owner or coach with `/lfp` once a day, in Discord and the hub together. Only a post that went up counts. Using the command again changes a post that's up, up to 5 times. Taken down within 10 minutes, a post doesn't count: twice a week for players, twice a day for owners and coaches. The trade block has no limit, but one player gets one post a day.

## Star ratings
The Board of Directors role and every role above it, plus server admins, rate everyone who signed up in the Front Office game, from 0 to 5 in half stars. `/star-votes status` lists the roles that count, so check it once.

- Votes can be changed until `/star-votes close`. Nobody can rate themselves, and nobody sees who voted what.
- Closing takes each player's average to the nearest half star. It shows staff the exact average too.
- Those become the ratings for the season with the same name as the signups. Start it with `/new-season name:Season 1`, spelled the same, and rosters, free agents, trades and the draft use them from the first minute. The test season keeps its own.
- `/rate` changes one afterwards. `/star-votes reopen` lets the board vote again.

## Building a season
`/schedule build` makes a draft only you can see. Nothing is added or posted until you press a button, and you can shuffle it or build again as often as you like.

| To get... | Fill in |
|---|---|
| Everyone plays everyone twice | `times_each:2` |
| A set number of games, whatever the number of teams | `games_per_team:10` |
| Only some teams | `teams:PHI TOR NOR KYO` |
| Divisions | `teams:PHI TOR NOR / KYO PHX NYK times_each:2 times_other:1` |
| Three games in a row against the same team | `series:3 times_each:3` and three start times on the night |
| More games each week | `per_week:2`, and `per_night:2` if both can be on one night |
| A limit on games at the same time | `at_once:2` |
| Weeks off | `skip:2027-02-14, 2027-03-07` |
| Your own primetime slot | `primetime:Sat 9pm`, one or more of the times in `nights` |
| More primetime games | `primetime_per_week:2` |

Games go into the current season, so run `/new-season` first. Built games are ordinary `/schedule` games: staff can move or cancel them, and teams can ask to.

**Home and away.** Every team gets as many home as away games, or one apart when the number is odd. Games already on the schedule count, so a season built in parts stays even.

**Primetime.** One game a week is primetime, and every team gets at least one a season. Primetime is the start time nearest 8 PM on each game night unless you choose. A game keeps its primetime when it moves. The draft says so if there aren't enough primetime slots for everyone.

**Jerseys.** The home team wears home and the away team wears away. In a primetime game, owners and coaches can pick their alternate or color rush with `/gm jersey` until game time. A jersey the arena doesn't have, or that looks too much like the other team's, is refused. The list is in [docs/JERSEYS.md](docs/JERSEYS.md).

**Changing it later.** `/schedule balance` shows every team's home, away and primetime games. Adding, cancelling or editing a game warns you when a team is no longer even or loses its primetime game. `/schedule edit` switches home and away, until the arena opens, or makes another game primetime.

**Week by week.** Press **Save and release week by week** on the draft and only staff see the games. `/schedule weeks` lists the hidden weeks with a button to release the next one, and `/schedule auto-release when:Mon 6pm` does it every week. A released week is posted in #schedule and shows in the Front Office. Owners and players see nothing of later weeks.

**New times.** Once a game is out, either team's owner or coaches can offer a new time or ask to postpone it, in the Front Office or with `/gm move` (leave `when` empty to postpone). The other team accepts, declines or offers another time, for as many rounds as it takes. When both agree, the new time shows everywhere. A postponed game stays on the list until the teams agree on a time.

## Game times and tip-off posts
Off until `/game-times on channel:#game-times`. The bot needs to see, post, embed and attach files there, and to be allowed to mention roles for the ping. That channel then gets:
- new times, postponements, cancelled games and extra games two teams agree on, which go to #schedule while this is off
- the day's games at 10 AM Eastern
- a graphic 15 minutes before each game, pinging the two teams. `minutes` changes the time and `ping:False` turns the ping off
- a second graphic when the game starts, without a ping. `at_tipoff:False` turns it off

The daily list and tip-off posts stay quiet in a test season. `/game-times preview` shows the next one only to you, and `at_tipoff:True` shows the second one. #schedule keeps the season, the weekly releases and games staff add. With `/reminders` on too, teams also get its check-in and last call, so raise or turn off the last call if that's too many pings.

## Game reminders
Off until `/reminders on`, and quiet in a test season. Each game on `/schedule` gets one message that pings both teams, with **I'm in** and **Can't make it** buttons, 6 hours before. 30 minutes before, players who haven't answered get a last call. Both times can be changed.

- It pings a team's role if the bot may (the role allows mentions, or the bot has Mention Everyone). Otherwise it pings that team's linked players.
- Only players on the two rosters with a linked account can check in.
- A game that moves gets a new check-in. A cancelled one is marked on the old message.
- After the game, `/reminders checkins` lists anyone who said they'd play but isn't in the box score.

## For owners and coaches
| To... | Use |
|---|---|
| Answer or withdraw offers | `/gm offers` |
| Offer a free agent a contract | `/gm sign`, and pick from the free agents |
| Offer a trade (up to three players each way) | `/gm trade team:`, then pick the players from menus |
| Send a schedule request | `/gm game` |
| Offer a new time, or ask to postpone | `/gm move` |
| Wear an alternate or color rush in primetime | `/gm jersey` |
| Release a player | `/gm release` |
| Ask for a new team name, colours or logo | `/gm team` |
| Pick the team's logo, once staff open it | `/gm logo` |

They need a linked Roblox account. Offers can be answered in Discord or in the hub, whichever is easier.

## Backups
The server copies the league database before every update and once a day, into `backups/` next to the database on the Railway volume. It keeps the last 10 update copies, 14 daily ones, 10 made with `/backup now` and 5 from before a season was deleted. `/backup restore` saves the league as it is first, so a restore can be undone. The copies sit on the same volume, so download one with `/backup now` now and then to keep it somewhere else.
