// Brand for Discord embeds. Change these to restyle every bot message.
import { config } from '../config.js';

const PHA = config.leagueShort.toUpperCase() === 'PHA';
export const theme = {
  accent: PHA ? 0x0084ff : 0x2ee6d6, // PHA logo blue / FBL electric teal
  success: 0x3ddc97,
  warning: 0xffb547,
  danger: 0xff5c7a,
  muted: 0x2b2f3a,
  navy: 0x0a2647,
  brand: config.leagueName.toUpperCase(),
  footer: `${config.leagueShort} · Front Office`,
};

export async function robloxHeadshot(robloxUserId) {
  try {
    const ctrl = AbortSignal.timeout(2500);
    const res = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${encodeURIComponent(robloxUserId)}&size=150x150&format=Png&isCircular=false`,
      { signal: ctrl }
    );
    if (!res.ok) return null;
    const json = await res.json();
    return json?.data?.[0]?.imageUrl ?? null;
  } catch {
    return null;
  }
}

export const profileUrl = (id) => `https://www.roblox.com/users/${id}/profile`;
