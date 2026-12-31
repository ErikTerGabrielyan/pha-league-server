# FBL league server: going live on Railway

FBL runs the same code as PHA, as its own Railway service with its own database, game key and bot. PHA's service is not touched.

## Steps for Erik

### 1. Discord Developer Portal
The bot made in December was deleted, so FBL needs a new one.
1. In the [Developer Portal](https://discord.com/developers/applications), press **New Application** and name it `FBL League Office`.
2. On its **Bot** page, make sure **Public Bot** is on (so FBL's owner can add it), and turn on **Message Content Intent** (so it can read #league-games). Save.
3. **Reset Token**, copy it, and paste it after `DISCORD_TOKEN=` in `Documents\Flickball\FBL League Server\railway-variables.txt`. Never paste it in chat.
4. Copy the **Application ID** from **General Information**. It isn't secret, and the invite link needs it.

### 2. Railway
1. In a project, **Create > GitHub Repo > `pha-league-server`**. This adds a second service. Leave the PHA one alone.
2. New service > **Settings > Source**: set the branch to `claude/project-thread-ehv0ps`. Once the pull request is merged, change it to `main`.
3. **Variables > Raw Editor**: paste the whole of `railway-variables.txt`.
4. Right-click the service > **Attach volume** > mount path **`/data`**. The Free plan allows one volume in total, and PHA already uses it, so this needs the **Hobby** plan ($5 a month).
5. **Settings > Networking > Generate Domain**, then **Deploy**. The address isn't secret.

### 3. Adding the bot to the FBL Discord
Only someone with Manage Server can do this. Put the Application ID in this link and send it to them:

<https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=268520448>

It asks for Manage Roles, View Channels, Send Messages, Embed Links and Read Message History. It does not ask for Administrator.

### 4. In the FBL Discord
1. **Server Settings > Roles**: drag the bot's role above the team roles.
2. Let the bot see and post in #transactions and #schedule, and see #league-games.
3. Run `/check-setup`. It lists anything still missing.
4. Run `/import-results channel:#league-games` once to load the games played since the seed. Running it twice never double counts.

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
