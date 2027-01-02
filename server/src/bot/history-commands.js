// /history: staff check requests to count an old Roblox account's stats toward a player's new account.
import { MessageFlags, escapeMarkdown as esc } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { isStaff } from './office-bot.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function handleHistory(interaction, { history }) {
  const say = (content) => interaction.editReply({ content: content.slice(0, 1990), allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return interaction.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /history.`, flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const sub = interaction.options.getSubcommand();
  const by = `discord:${interaction.user.id}`;
  try {
    if (sub === 'approve') {
      const r = await history.approve(interaction.options.getString('player', true), by, interaction.options.getString('old-name'));
      return say(`Done. ${esc(r.old_name)}'s stats, awards and titles now count for **${esc(r.player_name)}**. \`/history undo\` puts them back.`);
    }
    if (sub === 'decline') {
      const r = await history.decline(interaction.options.getString('player', true), by, interaction.options.getString('old-name'));
      return say(`Declined ${esc(r.player_name)}'s request for ${esc(r.old_name)}. They'll see that in the Front Office.`);
    }
    if (sub === 'undo') {
      const r = await history.undo(interaction.options.getString('old-name', true), by);
      return say(`Undone. ${esc(r.old_name)} and ${esc(r.player_name)} are separate again.`);
    }
    const open = (await history.pending()).map((c) => {
      const proof = [c.bothSaid && 'both accounts say so', c.sameDiscord && 'same Discord account'].filter(Boolean);
      const watch = [c.onTeam && `old account is on ${c.onTeam}`, c.owns && `old account owns the ${c.owns}`, c.rivals.length && `also claimed by ${c.rivals.map(esc).join(', ')}`].filter(Boolean);
      return `**${esc(c.player_name)}** says they were **${esc(c.old_name)}** (${plural(c.seasons, 'season')}, ${plural(c.points, 'point')}, ${plural(c.saves, 'save')}, ${plural(c.awards, 'award')})\n${proof.length ? `✅ ${proof.join(', ')}` : '❔ No proof yet, so ask them'}${watch.length ? `\n⚠️ ${watch.join('; ')}` : ''}`;
    });
    const done = (await history.approved()).map((l) => `${esc(l.old_name)} → ${esc(l.player_name)}`);
    return say([open.length ? open.join('\n\n') : 'No open requests.', done.length && `**Approved**\n${done.join('\n')}`].filter(Boolean).join('\n\n'));
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return say(err.message);
  }
}
