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
2. **Railway.** Sign up at [railway.com](https://railway.com) with GitHub. Stay on the **Free** plan (no card) to test; upgrade to **Hobby** ($5/month) later from the same project, nothing moves.
3. **New Project > Deploy from GitHub repo >** `pha-league-server`. If it asks, allow Railway to see that repo.
4. Click the new service > **Variables** > **Raw Editor**, paste the whole of `railway-variables.txt`, and press **Update Variables**.
5. Right-click the service on the canvas > **Attach volume** > mount path **`/data`**. (This keeps the database when it restarts.)
6. Service > **Settings** > **Networking** > **Generate Domain**. Send me the address it shows (it's not secret).
7. Press **Deploy**. In **Deploy Logs** you should see `logged in as PHA Front Office` and `welcome message posted`.

Then the welcome message appears in #getting-started, and `/link`, `/whois`, `/sign`, `/release`, `/trade`, `/roster`, `/schedule`, `/team-owner`, `/welcome` work.

Slash commands register themselves every time it starts.

## How the server works
- Linked players get **Free Agent** (your private channels already open for that role) and their nickname set to their Roblox name.
- `/sign` swaps Free Agent for **Signed Player** plus the team role (a role named exactly like the team). `/release` swaps back.
- Only Commissioner, Board of Directors and admins can run `/sign`, `/release` and `/trade`. Moves post in #transactions.
- `/schedule list|add|move|cancel` manages games (staff only to change). Changes post in #schedule once `SCHEDULE_CHANNEL_ID=1582532604563955762` is in Railway's Variables.
- `/team-owner team member` makes someone a team's owner. Owners and head coaches can send sign offers, trade offers and game-move requests from the Front Office place. The other side accepts in the place or, for sign offers, with the buttons the bot DMs them. Offers expire after 3 days.
- `/rate` gives a player a star rating (staff only). Sign offers from owners use that rating, so owners can't lowball stars to fit under the cap. `/cap` changes the team star cap.
- `DEFAULT_STARS=1` gives new signings a star rating when none is given.
- The Front Office place talks to the server through `/v1/hub`; see `docs/HUB-API.md`.
- Change `GAME_URL` in Railway's Variables once the game is public; the welcome message updates on the next restart.

## Admin cheat sheet (all in Discord)
| To... | Use |
|---|---|
| Add a team | `/team add code:NYH name:New York Hammers color:#C8102E` (also makes the Discord role) |
| Rename or recolour a team | `/team edit team:NYH name:... color:...` (renames the role too) |
| Remove a team | `/team remove team:NYH` (roster must be empty; history is kept) |
| Set a team's owner | `/team-owner team:NYH member:@someone` |
| Rate a player | `/rate stars:3 member:@someone` |
| Change the star cap | `/cap stars:25` |
| Sign, release, trade | `/sign`, `/release`, `/trade` (or owners send offers in the Front Office) |
| See a roster | `/roster team:NYH` |
| Schedule games | `/schedule add`, `/schedule move`, `/schedule cancel` |
| Undo a bad link | `/unlink` |
| Start a new season | `/new-season` |

## Updating later
Every push to the GitHub repo redeploys automatically.
