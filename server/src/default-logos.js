// Roblox image IDs of the team logos Erik approved, by team code. The hub, the draft hall and the website feed use them
// until a team gets a logo of its own (an owner's pick, or /team edit). Discord graphics have theirs in media/config/teams.json.
import { config } from './config.js';

const FBL = {
  TOR: '94617180172418', // Tower Staff. Without the ribbon, for very small spots: 115299461032883
};

/** The Roblox image for a row of the teams table, or null. A picked logo that isn't on Roblox yet has none. */
export const robloxLogo = (t) => t.logo_asset_id ?? (t.logo_picture_id || config.leagueShort !== 'FBL' ? null : FBL[t.code] ?? null);
