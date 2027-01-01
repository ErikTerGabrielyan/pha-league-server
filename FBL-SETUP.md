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
- Team owners come from the owner spot on each roster. Change one with `/team-owner`.

## How it differs from PHA
- Bloxlink gives verified players the **Flickballers** role on `/verify`, so the bot doesn't hand it out. There is no Free Agent or Signed Player role; set `FREE_AGENT_ROLE_NAME` or `SIGNED_ROLE_NAME` if FBL adds them.
- `/link` gives a player who is on a roster their team role. Bloxlink keeps setting nicknames.
- The bot never creates roles on start (`CREATE_TEAM_ROLES=false`), and posts no welcome message.
- League Administrators, Board of Directors and server admins can sign, release and trade. They can also use `/import-results`, `/new-season`, `/team` and `/team-owner`, which PHA keeps for server admins (`STAFF_RUN_LEAGUE=true`).
- It refuses commands from any Discord server other than FBL's.
- A game only counts when both teams are in the league now. Casual matches between past or made-up teams aren't saved. If a team comes back, run `/team add` first; games it already played can then be loaded with `/import-results`.

## Admin cheat sheet
| To... | Use |
|---|---|
| See what's still missing | `/check-setup` |
| Link an account | `/link code` with the code shown in the game |
| Undo a bad link | `/unlink` |
| Sign, release, trade | `/sign`, `/release`, `/trade` |
| Set a team's owner | `/team-owner team:TOR member:@someone` |
| Bring back an old team | `/team add code:WPG` |
| Rate a player | `/rate stars:3 member:@someone` |
| Schedule games | `/schedule add`, `/schedule move`, `/schedule cancel` |
| Load past results | `/import-results channel:#league-games` |
| Start a real season | `/new-season` |
| Approve a team's new name, colours or logo | `/gm offers` (or the buttons in the staff channel, if `STAFF_CHANNEL_ID` is set) |
| Save a copy of the league | `/backup now` |
| Go back to a saved copy | `/backup restore` |

| See what the bot posts and where | `/posts status` |
| See the graphics without posting them | `/posts preview` |
| Post score graphics and recaps | `/posts on what:Score graphics and recaps channel:#...` |
| Have the bot cover season games by itself | `/media on channel:#...` (then `/media status`) |
| See what the media bot would post | `/media preview` |
| Post draft pick cards | `/posts on what:Draft pick cards channel:#transactions` |
| Stop either one | `/posts off` |
| Open season signups | `/signups open` |
| See who signed up | `/signups list` |
| Close signups and draft from that list | `/signups close` |
| Check requests to count an old Roblox account's stats | `/history list`, then `/history approve` or `/history decline` |
| Separate two accounts again | `/history undo` |
| Choose who can be drafted | `/draft-pool` |
| Read, edit and post the next dev log | `/devlog` (first time: `/devlog channel:#game-update-log`) |

Score graphics, recaps, draft cards and the dev log are all off until staff turn them on. The game already posts scores in #league-games, so the graphics need another channel, and the bot refuses that one. In #transactions, a draft card takes the place of the plain draft post.

## For owners and coaches
| To... | Use |
|---|---|
| Answer or withdraw offers | `/gm offers` |
| Offer a free agent a contract | `/gm sign` |
| Offer a trade (up to three players each way) | `/gm trade` |
| Ask another team for a game | `/gm game` |
| Ask to move a game | `/gm move` |
| Release a player | `/gm release` |
| Ask for a new team name, colours or logo | `/gm team` |

They need a linked Roblox account. Offers can be answered in Discord or in the hub, whichever is easier.

## Backups
The server copies the league database before every update and once a day, into `backups/` next to the database on the Railway volume. It keeps the last 10 update copies, 14 daily ones and 10 made with `/backup now`. `/backup restore` saves the league as it is first, so a restore can be undone. The copies sit on the same volume, so download one with `/backup now` now and then to keep it somewhere else.
