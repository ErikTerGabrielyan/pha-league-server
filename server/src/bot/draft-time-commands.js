// /draft-time for staff: ask the team owners when they're free, see where that overlaps, and say when the draft is.
// The owners answer in the hub (src/draft-times.js).
import { MessageFlags, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { parseLeagueTime } from '../office.js';
import { isStaff } from './office-bot.js';

const when = (ms, style = 'F') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const names = (list) => list.map(escapeMarkdown).join(', ');
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

export function describe(s) {
  const some = s.owners.length > 0;
  const nobody = "**Nobody can answer yet.** It asks each team's owner. While the league is on a test season, that's only owners you've posted with `/owner-reveal`.";
  if (!s.asked) return ["Owners haven't been asked when they can draft. `/draft-time open` puts a week in the Front Office for them.", !some && nobody].filter(Boolean).join('\n');
  const done = s.owners.filter((o) => o.free);
  const waiting = s.owners.filter((o) => !o.free);
  const [a, b] = [s.daysList[0], s.daysList.at(-1)];
  return [
    s.open ? `Team owners are being asked when they can draft, in the **Draft time** tab of the Front Office game: ${dayName(a)}${a === b ? '' : ` to ${dayName(b)}`}, for a draft of ${s.hours} hour${s.hours === 1 ? '' : 's'}.` : 'Owners can no longer change their draft times.',
    s.at && `**The draft is** ${when(s.at)}. The Front Office shows it to the owners. I haven't posted it anywhere.`,
    some ? `**Answered:** ${done.length} of ${s.owners.length}${waiting.length ? `. Waiting for ${names(waiting.map((o) => o.name))}` : ''}` : nobody,
    s.best.length > 0 && `**Best times:**\n${s.best.map((t) => `${when(t.at)} to ${when(t.until, 't')}: ${t.free} of ${done.length} free${t.missing.length ? `, not ${names(t.missing)}` : ''}`).join('\n')}`,
    done.length > 0 && !s.best.length && 'No time works for anybody for that long.',
  ].filter(Boolean).join('\n').slice(0, 1990);
}

export async function handleDraftTime(interaction, { draftTimes }) {
  if (!isStaff(interaction)) return interaction.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /draft-time.`, flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content) => interaction.editReply({ content, allowedMentions: { parse: [] } });
  const o = interaction.options;
  try {
    const sub = o.getSubcommand();
    if (sub === 'open') return say(describe(await draftTimes.open({ first: o.getString('first-day'), days: o.getInteger('days'), hours: o.getInteger('hours') })));
    if (sub === 'close') {
      const text = o.getString('time');
      const at = text ? parseLeagueTime(text) : null;
      if (text && !at) throw new LeagueError('bad_time', 'Give the time as YYYY-MM-DD HH:MM in league time (Eastern), like 2027-01-09 8:00 pm.');
      return say(describe(await draftTimes.close({ at })));
    }
    return say(describe(await draftTimes.status()));
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return say(err.message);
  }
}
