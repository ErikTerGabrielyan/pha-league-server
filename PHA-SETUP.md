# PHA Front Office bot: setup

This is the same league server and bot as FBL's, set up for the PHA. It runs **next to** the FBL one on your PC
(port 3001, its own database `data/pha.sqlite`), with its own Discord bot so FBL keeps working.

What it does today:
- Posts the **#getting-started** welcome message, and keeps it up to date (it edits the same message every time it starts).
- **Account linking:** players get a code in the PHA game and type `/link CODE` in #link-account. The bot gives
  **Registered** and **Free Agent**, sets their nickname to their Roblox name, and that role unlocks the server.
- `/whois`, `/unlink`, `/sign`, `/release`, `/trade`, `/roster`, `/new-season` exactly like FBL.

## 1. Make the bot (5 minutes)
1. [Discord Developer Portal](https://discord.com/developers/applications) > **New Application** > name it **PHA Front Office**.
   On **General Information**, upload `PHA-Discord-Server-Icon.png` as the icon and copy the **Application ID**.
2. **Bot** tab > **Reset Token** > copy it. Keep the Privileged Gateway Intents off.
3. Open this link with your Application ID in place of `APP_ID`, and add the bot to the PHA server:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=402738176`
   (View Channels, Send Messages, Embed Links, Read Message History, Manage Roles, Manage Nicknames.)

## 2. Roles and channels in the PHA server (5 minutes)
1. **Server Settings > Roles:** create **Registered** and **Free Agent**. Drag the **PHA Front Office** role above both
   (and above team roles later).
2. **#getting-started:** @everyone can View Channel and Read Message History, but not Send Messages.
3. **#link-account:** @everyone can View and Send Messages. Slow mode of 10 seconds helps.
4. **Every other category:** @everyone **View Channel off**, Registered **View Channel on**. That's what makes linking
   unlock the server. Staff and admins see everything anyway.
5. Optional: a private **#link-log** for staff and a **#help** channel.

## 3. Start it on your PC
In this folder's `server` folder:
```
copy .env.pha.example .env
npm.cmd install --ignore-scripts
node scripts/new-key.js
```
Open `.env` and fill in: `GAME_API_KEY` (the key just printed), `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`,
`DISCORD_GUILD_ID` (right-click the PHA server icon > Copy Server ID), `WELCOME_CHANNEL_ID` (#getting-started),
`LINK_CHANNEL_ID` (#link-account), and optionally `LINK_LOG_CHANNEL_ID` and `HELP_CHANNEL_ID`.
Right-click a channel > **Copy Channel ID** (needs User Settings > Advanced > Developer Mode).

```
npm.cmd run register-commands
npm.cmd start
```
You should see `PHA league server listening on http://localhost:3001`, `logged in as PHA Front Office#…`
and `welcome message posted in #getting-started`.

Change a link (for example `GAME_URL` once the game is public) and restart, and the post updates in place.
`/welcome preview` shows it only to you; `/welcome post` posts or refreshes it by hand.

## 4. The game side
The link card scripts in `roblox/` go into the PHA game. In `Config`, set `BaseUrl` to `http://localhost:3001` for
Studio tests and put the PHA `GAME_API_KEY` in `StudioFallbackKey`. Live servers need a public address
(a Cloudflare tunnel, or hosting), covered in README.md section 4.

## Coming next
- Accept Roblox group join requests and set group ranks automatically after linking (needs an Open Cloud key with group permissions).
- Transactions channel posts, scheduling, game result posts and media graphics.
