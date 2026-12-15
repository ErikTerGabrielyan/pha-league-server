# PHA Front Office: going live on Railway

Already done for you:
- **PHA Front Office** bot app created (Application ID `1582544761129013261`) and added to the PHA server.
- Its role sits above **Signed Player** and **Free Agent**, so it can hand those out.
- **#link-account** channel created under Welcome and Information.
- Code is in GitHub (`ErikTerGabrielyan/pha-league-server`) with Railway build settings.
- A ready-to-paste settings file is on your PC: `Documents\Flickball\PHA League Server\railway-variables.txt`.

## Your steps (about 10 minutes)

1. **Copy the bot token.** [Developer Portal](https://discord.com/developers/applications) > PHA Front Office > **Bot** > **Reset Token** > Copy.
   Paste it after `DISCORD_TOKEN=` in `railway-variables.txt`. Never paste it in chat.
2. **Railway.** Sign up at [railway.com](https://railway.com) with GitHub and pick the **Hobby** plan ($5/month).
3. **New Project > Deploy from GitHub repo >** `pha-league-server`. If it asks, allow Railway to see that repo.
4. Click the new service > **Variables** > **Raw Editor**, paste the whole of `railway-variables.txt`, and press **Update Variables**.
5. Right-click the service on the canvas > **Attach volume** > mount path **`/data`**. (This keeps the database when it restarts.)
6. Service > **Settings** > **Networking** > **Generate Domain**. Send me the address it shows (it's not secret).
7. Press **Deploy**. In **Deploy Logs** you should see `logged in as PHA Front Office` and `welcome message posted`.

Then the welcome message appears in #getting-started, and `/link`, `/whois`, `/sign`, `/release`, `/trade`, `/roster`, `/welcome` work.

**Registering slash commands** happens once: after the first deploy, open the service's **Settings > Deploy > Custom Start Command**, set it to
`npm run register-commands && node src/index.js`, and redeploy. (You can leave it like that; registering again is harmless.)

## How the server works
- Linked players get **Free Agent** (your private channels already open for that role) and their nickname set to their Roblox name.
- `/sign` swaps Free Agent for **Signed Player** plus the team role (a role named exactly like the team). `/release` swaps back.
- Only Commissioner, Board of Directors and admins can run `/sign`, `/release` and `/trade`. Moves post in #transactions.
- Change `GAME_URL` in Railway's Variables once the game is public; the welcome message updates on the next restart.

## Updating later
Every push to the GitHub repo redeploys automatically.
