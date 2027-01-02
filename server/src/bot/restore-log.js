// The arena tells the league server when an official restores a saved game, and staff see it in the channel they picked with
// /posts on. It's only a log line: nothing is stored, and no score, stat or result changes here (see docs/GAME-SAVES.md).
import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { LeagueError } from '../league.js';
import { profileUrl, theme } from './theme.js';

const clockText = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The arena's message, checked. */
export function readRestore(b) {
  const bad = (what) => { throw new LeagueError('bad_request', `Bad restore: ${what}.`); };
  const num = (v, what, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : bad(what));
  const text = (v, what) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : bad(what));
  if (!b || typeof b !== 'object') bad('no body');
  const id = String(b.by?.id ?? '');
  return {
    code: /^FBL-[A-Z2-9]{4}$/.test(b.code ?? '') ? b.code : bad('code'),
    save: num(b.save, 'save', 1e6),
    home: text(b.home, 'home'),
    away: text(b.away, 'away'),
    homeScore: num(b.homeScore, 'homeScore', 999),
    awayScore: num(b.awayScore, 'awayScore', 999),
    period: b.period === 1 || b.period === 2 ? b.period : bad('period'),
    clock: num(b.clock, 'clock', 86400),
    savedAt: num(b.savedAt, 'savedAt', 1e11),
    by: { id: /^[1-9]\d{0,19}$/.test(id) ? id : bad('by.id'), name: text(b.by?.name, 'by.name') },
    sameServer: b.sameServer === true,
  };
}

export function restoreEmbed(r) {
  return new EmbedBuilder()
    .setColor(theme.warning)
    .setAuthor({ name: `${theme.brand}  ·  GAME RESTORED` })
    .setTitle(`${r.home} ${r.homeScore} - ${r.awayScore} ${r.away}`.slice(0, 256))
    .setDescription(
      `**${escapeMarkdown(r.by.name)}** ([profile](${profileUrl(r.by.id)})) went back to ${r.period === 1 ? '1st' : '2nd'} half ${clockText(r.clock)}, saved <t:${r.savedAt}:R>.\n`
      + `${r.sameServer ? 'Same server, back to an earlier moment.' : 'In a new server.'}  Game \`${r.code}\`, save #${r.save}.`
    )
    .setFooter({ text: theme.footer })
    .setTimestamp();
}

/** True when it was posted. A Discord problem never reaches the arena. */
export async function postRestore(client, settings, r, logger = console) {
  try {
    const id = client && (await settings.channel('restores'));
    if (!id) return false;
    const ch = await client.channels.fetch(id);
    if (!ch?.isTextBased()) return false;
    await ch.send({ embeds: [restoreEmbed(r)], allowedMentions: { parse: [] } });
    return true;
  } catch (err) {
    logger.warn(`[bot] could not log a restore: ${err.message}`);
    return false;
  }
}
