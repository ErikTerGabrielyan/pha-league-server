// /signups: staff open, close, read and tidy the season signups players send from the Front Office game.
import { AttachmentBuilder, MessageFlags, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { isStaff } from './office-bot.js';

export async function handleSignups(interaction, { signups, settings, league, db }) {
  const say = (m) => interaction.reply({ ...(typeof m === 'string' ? { content: m } : m), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return say(`Only ${config.transactionRoleNames.join(' or ')} can use /signups.`);
  const sub = interaction.options.getSubcommand();
  if (sub === 'open') {
    const { season } = await signups.setOpen(true, interaction.options.getString('season'));
    return say(`Signups for **${escapeMarkdown(season)}** are open in the Front Office game.`);
  }
  if (sub === 'close') {
    const { season } = await signups.setOpen(false);
    const count = (await signups.rows(season)).length;
    // Closing means the list is final, so the draft uses it. With nobody on it, that would leave the draft hall empty.
    if (count) await settings.setDraftPool('signups');
    return say(`Signups for **${escapeMarkdown(season)}** are closed with ${count} player${count === 1 ? '' : 's'}.${count ? ' Only they can be drafted now. `/draft-pool` changes that.' : ''}`);
  }
  const { season, open } = await signups.round();
  const rows = await signups.rows(season);
  if (sub === 'remove') {
    const name = interaction.options.getString('player', true).trim().toLowerCase();
    const row = rows.find((r) => r.player_name.toLowerCase() === name);
    if (!row) return say(`${escapeMarkdown(name)} isn't signed up for ${escapeMarkdown(season)}.`);
    await signups.remove(row.roblox_user_id);
    return say(`Removed ${escapeMarkdown(row.player_name)} from the ${escapeMarkdown(season)} signups.`);
  }

  const { number } = await league.currentSeason();
  const teamOf = Object.fromEntries((await db('roster').where({ season: number }).whereNull('left_at').whereNotNull('roblox_user_id')).map((r) => [String(r.roblox_user_id), r.team]));
  const linked = new Set((await db('account_links').select('roblox_user_id')).map((r) => String(r.roblox_user_id)));
  const onTeam = rows.filter((r) => teamOf[r.roblox_user_id]).length;
  const line = (r) => [r.player_name, r.position, r.experience, linked.has(r.roblox_user_id) ? 'Discord linked' : 'not linked', teamOf[r.roblox_user_id] && `on ${teamOf[r.roblox_user_id]}`, r.note && `"${r.note}"`].filter(Boolean).join(' · ');
  const head = `**${escapeMarkdown(season)}** signups are ${open ? 'open' : 'closed'}: ${rows.length} player${rows.length === 1 ? '' : 's'}.${onTeam ? ` ${onTeam} can't be drafted yet because they're on a roster now.` : ''}`;
  const list = rows.map((r) => escapeMarkdown(line(r))).join('\n');
  if (head.length + list.length < 1900) return say(`${head}\n${list}`.trim());
  return say({ content: head, files: [new AttachmentBuilder(Buffer.from(rows.map(line).join('\n')), { name: 'signups.txt' })] });
}
