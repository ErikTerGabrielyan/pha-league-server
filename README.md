# FBL League Server: phase 1 (account linking)

This is the league's backend. It has three parts that work together:

| Part | Folder | What it does |
|---|---|---|
| League server | `server/` | Node.js app holding the database and a small API for Roblox game servers |
| Discord bot | `server/src/bot/` | Runs inside the league server. Handles `/link`, `/whois` and `/unlink` |
| Roblox scripts | `roblox/` | Ask the league server for a code, show it on a sleek card, and flip to "Linked" when you're done |

**How linking works:** you join the Roblox place, and the game server (never your client) asks the league server for a 6-character code tied to your Roblox user ID. The card shows the code. You run `/link K7QX2M` in Discord, the bot shows the Roblox account and asks if it is yours, and when you say yes it links the two accounts, gives you the **Registered** and **Free Agent** roles, and sets your nickname to your Roblox username. Within about 3 seconds the card in game flips to "You're linked". Codes expire after 10 minutes and work once. Each Discord account can hold one main and one alt.

To put it online, see [FBL-SETUP.md](FBL-SETUP.md) for FBL and [PHA-SETUP.md](PHA-SETUP.md) for PHA.

Everything below runs on **your own PC, in your own test Discord server and a private Roblox place**. Nothing is hosted and nothing costs money.

---

## 1. Run the league server on your PC (5 minutes)

You need [Node.js 20 or newer](https://nodejs.org) (the LTS installer is fine).

```bash
cd server
npm install
cp .env.example .env          # on Windows: copy .env.example .env
node scripts/new-key.js       # prints a long random key
```

Open `.env` and paste that key after `GAME_API_KEY=`. Then start it:

```bash
npm start
```

> **Windows PowerShell says "running scripts is disabled"?** Type `npm.cmd` instead of `npm` (for example `npm.cmd install`, `npm.cmd start`), or use Command Prompt instead of PowerShell. `node` commands work as they are.
> If `npm install` fails with **"Could not find any Visual Studio installation"**, run `npm.cmd install --ignore-scripts` instead. The database package already includes a ready-made Windows version, so nothing needs compiling.

You should see `FBL league server listening on http://localhost:3000` and `DISCORD_TOKEN not set, running the API only`. The database is a file at `server/data/fbl.sqlite` and is created automatically.

**Quick check without Roblox or Discord:** in a second terminal run `npm run simulate-game -- 12345 SomeName`. It pretends to be a game server and prints a code.

## 2. Make the Discord bot for your test server (10 minutes)

1. Make a Discord server just for testing (the **+** button in Discord > Create My Own).
2. Go to the [Discord Developer Portal](https://discord.com/developers/applications) > **New Application**, name it "FBL League Office".
3. **Bot** tab: click **Reset Token**, copy it, and paste it after `DISCORD_TOKEN=` in `.env`. Leave all the "Privileged Gateway Intents" off; the bot doesn't need them.
4. **General Information** tab: copy the **Application ID** into `DISCORD_CLIENT_ID=`.
5. **OAuth2 > URL Generator**: tick `bot` and `applications.commands`. Under Bot Permissions tick **Manage Roles**, **Manage Nicknames**, **Send Messages** and **Embed Links**. Open the URL at the bottom and add the bot to your test server.
6. In Discord, turn on **User Settings > Advanced > Developer Mode**, then right-click your test server's icon > **Copy Server ID** and paste it after `DISCORD_GUILD_ID=`.
7. In your test server, **Server Settings > Roles**: create roles named **Registered** and **Free Agent**, then drag the bot's own role **above** them (Discord only lets a bot give roles below its own).
8. Register the slash commands and restart the server:

```bash
npm run register-commands
npm start
```

You should now also see `[bot] logged in as FBL League Office#1234`.

Test it without Roblox: run `npm run simulate-game -- 12345 SomeName` in a second terminal, then type `/link CODE` in your test server. The terminal prints "Linked" a few seconds later. Try `/whois` too.

> Discord never lets a bot rename the **server owner**, so on your own test server the nickname step is skipped for you. Use an alt Discord account to see it work.

## 3. Add the scripts to a private Roblox place (10 minutes)

1. In Roblox Studio, open a new **Baseplate** and publish it to your own account as a private place (File > Publish to Roblox).
2. **File > Experience Settings > Security**: turn on **Allow HTTP Requests**.
3. In **ServerScriptService**, create a **Folder** named `FBLLink`. Inside it create:
   - a **ModuleScript** named `Config`, and paste in `roblox/ServerScriptService/FBLLink/Config.luau`
   - a **ModuleScript** named `LeagueApi`, and paste in `LeagueApi.luau`
   - a **Script** named `LinkServer`, and paste in `LinkServer.server.luau`
4. In **StarterPlayer > StarterPlayerScripts**, create a **LocalScript** named `FBLLinkCard` and paste in `roblox/StarterPlayer/StarterPlayerScripts/FBLLinkCard.client.luau`.
5. For a Studio play-test, open `Config` and paste your `GAME_API_KEY` into `StudioFallbackKey`. (Studio play-tests can't read real secrets. The fallback is ignored in live servers, but clear it before you publish anyway.)
6. Make sure `npm start` is running, then press **Play**. The card pops up with your code. Run `/link CODE` in your test Discord and watch it flip to "You're linked".

Other scripts can check a player's link at any time:

```lua
player:GetAttribute("FBLLinked")   -- true / false
player:GetAttribute("FBLDiscord")  -- Discord username
player:GetAttribute("FBLLinkType") -- "main" or "alt"
```

## 4. Testing in a live private server (later)

A Studio play-test runs on your PC, so it can reach `http://localhost:3000`. A real Roblox server can't, so it needs the league server at a public https address. There are two ways to get one:

- **Free, temporary:** run a [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) on your PC (`cloudflared tunnel --url http://localhost:3000`). It prints a `https://….trycloudflare.com` address that works while your PC is on. No account needed.
- **Always on:** host it (the report suggests Railway at about $5 a month, with a free Supabase Postgres database). Claude will ask before setting this up.

Then:
1. Put the public address in `Config.BaseUrl`.
2. **Experience Settings > Security > Secrets**: add a secret named `fbl_game_key` with your `GAME_API_KEY` as the value and your server's host name (for example `xyz.trycloudflare.com`) as the domain.
3. Clear `StudioFallbackKey` and publish.

To switch to Postgres, put its connection string in `DATABASE_URL`. Tables are created automatically on start.

## Commands

| Command | Who | What |
|---|---|---|
| `/link code` | Anyone | Links the Roblox account that showed this code |
| `/whois [member]` | Anyone | Shows a member's linked main and alt (only you see the reply) |
| `/unlink roblox_id` or `/unlink member` | Staff with Manage Roles | Removes a link. Unlinking a main promotes their alt |
| `/sign team member\|roblox [stars] [role] [override_cap]` | Commissioner, Board, admins | Signs a free agent or hires a coach. Checks the 25★ cap |
| `/release player` | Commissioner, Board, admins | Releases a player to free agency |
| `/trade player for_player` or `/trade player to_team` | Commissioner, Board, admins | Swaps two players, or moves one. Checks the cap for both teams |
| `/roster team` | Anyone | Shows a team's roster and how much of the cap it uses |
| `/import-results channel [limit]` | Staff with Manage Server | Reads past "FBL League Results" posts from a channel into the stats |
| `/check-setup` | Staff with Manage Roles | Lists the permissions, roles and channels the bot still needs |
| `/new-season name [number] [test] [short] [cap] [copy_rosters] [clear_owners]` | Administrators | Starts a season and makes it the one the website shows. Leave `number` empty for the next free one; a number already in the history is refused. Teams keep their owners unless `clear_owners:true`, which also withdraws open contract and trade offers. `test:true` keeps its stats out of career totals. The seed already starts "FBL Test Season 0" (season 0) |
| `/export-history channel [limit]` | Staff with Manage Server | Saves a channel's messages to a JSON file in `server/exports` and attaches it. Needs `READ_MESSAGES=true` and Message Content Intent |

Team and player names autocomplete as you type. When a moved player has linked their Discord, the bot also swaps their team role (a role named exactly like the team, e.g. "Philadelphia Phantoms") and their Free Agent role.

## The website

Every signing, release, trade and official game shows up on the FBL stats website, because the site reads two public feeds from this server:

- `GET /public/league`: teams, seasons, standings, player totals, awards, the current rosters and all transactions (the site's `data/league.json` shape)
- `GET /public/live`: games with box scores, current rosters, recent transactions and stories (the site's `data/live-sample.json` shape)

On first start the server loads `seed/league.json` (seasons 1-30 from the spreadsheet, plus the Season 30 rosters), so the feeds match the site from day one. Run `npm run import-league -- --force` to reload it.

To point the site at this server, set `leagueUrl` and `liveUrl` in the site's `config.js` to `https://<league server>/public/league` and `/public/live`. While testing on your PC that's `http://localhost:3000/public/...`.

### Reading the league's own result posts

FBL already logs every game in #league-games ("FBL League Results" posts with a box score and a Game ID). The bot can read those posts and save each game, so standings, player totals, box scores and a short recap appear on the website automatically.

1. Developer Portal > your bot > **Bot** > turn on **Message Content Intent** and save.
2. Put the channel's ID in `RESULTS_CHANNEL_IDS` in `.env` and restart. New posts and edits are read as they arrive.
3. Run `/import-results` on that channel once to catch up on earlier games. Reading the same post twice never double counts.

The bot has to be in the server that has the channel. Until it's in the main FBL Discord, you can **Follow** an Announcement channel into FBL Test and point `RESULTS_CHANNEL_IDS` at the followed copy (new posts only). Games from "Season Test Season" are filed as the season after the current one (31) so Season 30's history stays clean; change that with `RESULTS_SEASON`. Teams the server doesn't know yet (like Northern Nightmares) are added automatically.

The arena reports official games with `POST /v1/games`, `/v1/games/:id/live` and `/v1/games/:id/final` (game key required). Final box scores add onto that season's standings and player totals, except in a season marked `fromGames` in the seed (FBL Test Season 0), whose totals are always counted from its games.

## Defaults picked (all easy to change)

| Decision | Default | Where to change it |
|---|---|---|
| Who owns the experience | Your own private test place for now. The scripts move to the FBL group's game unchanged | n/a |
| Alts | 1 alt per Discord, stats credited to the main (NRBA's rule) | `LINK_MAX_ALTS` |
| Roles after linking | Registered, plus Free Agent for mains | `LINKED_ROLE_NAME`, `FREE_AGENT_ROLE_NAME` |
| Nickname | Set to the Roblox username | `SET_NICKNAME=false` to turn off |
| Code rules | 6 characters, 10 minutes, single use, 5 wrong tries per 10 minutes per Discord user | `LINK_*` settings in `.env` |
| How the game learns about a link | It checks every 3 seconds, in one request for all waiting players. This needs no Open Cloud key. Instant push via MessagingService can come later | `Config.PollSeconds` |
| Database | SQLite file locally, Postgres when hosted | `DATABASE_URL` |
| Official stats | Not needed yet. The `players`, `teams`, `seasons` and `roster_spots` tables are ready for the spreadsheet import, and stat tables come with the arena work | `server/src/db/schema.js` |

## For developers

- `npm test` runs the tests on an in-memory SQLite database. Set `TEST_DATABASE_URL=postgres://...` to run the same tests on Postgres.
- API (all `/v1` routes need the `X-FBL-Game-Key` header):
  - `POST /v1/link/code` with `{ robloxUserId, robloxUsername }` returns `{ status: "code", code, expiresAt, ttlSeconds }` or `{ status: "linked", link }`
  - `GET /v1/link/status?ids=1,2,3` returns `{ statuses: { "1": { linked, discordUsername, linkType } } }`
  - `GET /v1/link/status/:robloxUserId`
  - `GET /health` needs no key. It also says whether the database is on a Railway volume (`storage`) and whether the bot is online and in the league's Discord
- The bot and the API share one process and one database, so there's only one thing to host.
- In-game UI follows Roblox's 2026 rule: it says "the league Discord server" but never shows an invite link.
