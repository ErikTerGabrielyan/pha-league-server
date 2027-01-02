// Who may rate players, as Discord sees it, and /star-votes for staff. The voting itself is in the hub (src/star-votes.js).
import { AttachmentBuilder, MessageFlags, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { isStaff } from './office-bot.js';

/** The Board of Directors role and every role above it. Bot roles and the roles players get don't count, wherever they sit. */
export async function votingRoles(guild, league) {
  const roles = [...guild.roles.cache.values()];
  const board = roles.find((r) => config.transactionRoleNames.includes(r.name) && /board/i.test(r.name));
  if (!board) return [];
  const player = new Set([config.linkedRoleName, config.signedRoleName, config.freeAgentRoleName, ...(await league.listTeams(undefined, { all: true })).map((t) => t.name)]);
  return roles.filter((r) => r.position >= board.position && !r.managed && r.id !== guild.id && !player.has(r.name)).sort((a, b) => b.position - a.position);
}

export async function mayRate(client, league, discordUserId) {
  const guild = client.guilds.cache.get(config.discordGuildId) ?? (await client.guilds.fetch(config.discordGuildId));
  let member;
  try {
    member = await guild.members.fetch({ user: discordUserId, force: true }); // the bot isn't told about role changes
  } catch (err) {
    if (err?.code === 10007 || err?.code === 10013) return false; // not in the server
    throw err;
  }
  if (member.id === guild.ownerId || member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const ids = new Set((await votingRoles(guild, league)).map((r) => r.id));
  return member.roles.cache.some((r) => ids.has(r.id));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const line = (p) => `${p.name} ${p.stars}★ (average ${p.exact.toFixed(2)}, ${plural(p.votes, 'vote')})`;

export async function handleStarVotes(interaction, { stars, league }) {
  if (!isStaff(interaction)) return interaction.reply({ content: `Only ${config.transactionRoleNames.join(' or ')} can use /star-votes.`, flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (m) => interaction.editReply({ allowedMentions: { parse: [] }, ...(typeof m === 'string' ? { content: m } : m) });
  const withList = (head, players) => {
    const text = players.map(line).join('\n');
    const shown = `${head}\n${escapeMarkdown(text)}`;
    return say(shown.length < 1900 ? shown : { content: head, files: [new AttachmentBuilder(Buffer.from(text), { name: 'star-ratings.txt' })] });
  };
  try {
    const sub = interaction.options.getSubcommand();
    if (sub === 'reopen') return say(`The star vote for **${escapeMarkdown(await stars.reopen())}** is open again, with every vote kept. Ratings already in use stay until you close it.`);
    if (sub === 'close') {
      const r = await stars.close();
      return withList([
        `The star vote for **${escapeMarkdown(r.season)}** is closed. ${r.applied ? 'These are their ratings now.' : `These become their ratings when \`/new-season name:${escapeMarkdown(r.season)}\` starts it.`} \`/rate\` changes one, \`/star-votes reopen\` opens the vote again.`,
        r.unrated.length && `Not rated by anyone: ${r.unrated.slice(0, 20).map(escapeMarkdown).join(', ')}${r.unrated.length > 20 ? ` and ${r.unrated.length - 20} more` : ''}.`,
        r.signupsOpen && "Signups are still open, so anyone who signs up from now on won't have a rating.",
      ].filter(Boolean).join('\n'), r.players);
    }
    const s = await stars.status();
    if (s.final) return withList(`The star vote for **${escapeMarkdown(s.season)}** is closed.`, s.final.players);
    const roles = interaction.guild ? await votingRoles(interaction.guild, league) : [];
    const none = s.players.filter((p) => !p.votes);
    return say([
      `The star vote for **${escapeMarkdown(s.season)}** is open in the Front Office game.`,
      roles.length ? `**Who votes:** ${roles.map((r) => escapeMarkdown(r.name)).join(', ')}, and server admins` : '**Who votes:** only server admins, because I found no Board of Directors role.',
      `**So far:** ${plural(s.voters, 'person').replace('persons', 'people')} voted, and ${s.players.length - none.length} of ${plural(s.players.length, 'player')} have a vote.`,
      none.length && `**No votes yet:** ${none.slice(0, 40).map((p) => escapeMarkdown(p.name)).join(', ')}${none.length > 40 ? ` and ${none.length - 40} more` : ''}`,
    ].filter(Boolean).join('\n').slice(0, 1990));
  } catch (err) {
    if (!(err instanceof LeagueError)) throw err;
    return say(err.message);
  }
}
