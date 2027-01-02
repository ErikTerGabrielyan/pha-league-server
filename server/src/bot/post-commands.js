// /posts: staff choose where score graphics, recaps and draft pick cards go, or turn them off. Everything starts off.
// /draft-pool: who can be drafted.
import { EmbedBuilder, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { gameMessage, pickMessage } from '../media.js';
import { DRAFT_POOLS, POST_KINDS } from '../settings.js';
import { CHANNEL_NEEDS, FILE_NEEDS } from './check-setup.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

/** Names of the permissions the bot is missing in a channel. */
export function lacking(channel, me, files) {
  const perms = channel.permissionsFor?.(me);
  return (files ? FILE_NEEDS : CHANNEL_NEEDS).filter(([, bit]) => !perms?.has(bit)).map(([name]) => name);
}

const only = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const staffOnly = (i) => only(i, `Only ${config.transactionRoleNames.join(' or ')} can use /${i.commandName}.`);

export async function handlePosts(interaction, { settings, media, db }) {
  if (!isStaff(interaction)) return staffOnly(interaction);
  const sub = interaction.options.getSubcommand();
  if (sub === 'preview') return preview(interaction, { media, db });
  if (sub === 'on') {
    const kind = interaction.options.getString('what', true);
    const channel = interaction.options.getChannel('channel', true);
    if (kind === 'recaps' && config.resultsChannelIds.includes(channel.id)) {
      return only(interaction, `The game already posts every score in <#${channel.id}>, so each game would show up twice. Pick another channel for the graphics.`);
    }
    const lacks = lacking(channel, interaction.guild.members.me, POST_KINDS[kind].files);
    if (lacks.length) return only(interaction, `I can't post in <#${channel.id}> yet. Give me ${lacks.join(', ')} there, then try again.`);
    await settings.setChannel(kind, channel.id);
    return only(interaction, `${POST_KINDS[kind].label} will post in <#${channel.id}> from now on. Nothing old gets posted.${kind === 'picks' && channel.id === config.transactionsChannelId ? ' The card takes the place of the plain draft post there.' : ''}`);
  }
  if (sub === 'off') {
    const kind = interaction.options.getString('what', true);
    await settings.setChannel(kind, '');
    return only(interaction, `${POST_KINDS[kind].label}: off.`);
  }
  const lines = [];
  for (const [kind, { label }] of Object.entries(POST_KINDS)) {
    const id = await settings.channel(kind);
    lines.push(`**${label}**: ${id ? `<#${id}>` : 'off'}`);
  }
  lines.push(`**Who can be drafted**: ${DRAFT_POOLS[await settings.draftPool()]}`);
  return interaction.reply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  POSTS` }).setDescription(lines.join('\n')).setFooter({ text: theme.footer })], flags: MessageFlags.Ephemeral });
}

/** Show staff what a post looks like, using the newest game or pick, without posting it. */
async function preview(interaction, { media, db }) {
  const kind = interaction.options.getString('what', true);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!media) return interaction.editReply('Graphics are off on this server.');
  try {
    if (kind === 'picks') {
      const p = await db('draft_picks').orderBy('created_at', 'desc').orderBy('overall', 'desc').first();
      const out = p && (await media.renderPick(p.season, p.overall));
      return interaction.editReply(out ? pickMessage(out.data ? out : { ...out, data: await media.pickData(p.season, p.overall) }) : 'No draft picks are saved yet, so there is nothing to show.');
    }
    // A forfeit has no box score to draw, so try the few newest.
    for (const g of await db('games').where({ status: 'final' }).orderBy('starts_at', 'desc').limit(5)) {
      const out = await media.renderGame(g.id);
      if (out) return interaction.editReply(gameMessage(out));
    }
    return interaction.editReply('No finished games are saved yet, so there is nothing to show.');
  } catch (err) {
    return interaction.editReply(`Couldn't make the graphics: ${err.message}`);
  }
}

export async function handleDraftPool(interaction, { settings }) {
  if (!isStaff(interaction)) return staffOnly(interaction);
  const who = interaction.options.getString('who');
  if (who) await settings.setDraftPool(who);
  return only(interaction, `${who ? 'Saved. Teams can now draft' : 'Teams can draft'} ${DRAFT_POOLS[who ?? (await settings.draftPool())]}.`);
}
