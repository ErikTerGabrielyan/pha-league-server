// /new-season, /delete-season and /export-history.
import fs from 'node:fs';
import path from 'node:path';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { config } from '../config.js';
import { isStaff } from './office-bot.js';
import { syncTeamRoles } from './team-roles.js';
import { theme } from './theme.js';

export async function handleNewSeason(interaction, { league, linking = null }) {
  const name = interaction.options.getString('name', true);
  const number = interaction.options.getInteger('number') ?? undefined;
  const cap = interaction.options.getNumber('cap') ?? undefined;
  const copy = interaction.options.getBoolean('copy_rosters') ?? false;
  const test = interaction.options.getBoolean('test') ?? undefined;
  const short = interaction.options.getString('short') ?? undefined;
  const clearOwners = interaction.options.getBoolean('clear_owners') ?? false;
  const cur = await league.currentSeason();
  const r = await league.startSeason({ name, number, cap, short, test, copyRostersFrom: copy ? cur.number : undefined, clearOwners });
  const count = r.owners.length === 1 ? '1 team' : `${r.owners.length} teams`;
  const embed = new EmbedBuilder()
    .setColor(theme.accent)
    .setTitle(`${r.name} is now the current season`)
    .setDescription(
      [
        `Season number **${r.number}** · star cap **${r.cap}★**${r.test ? ' · test season (kept out of career totals)' : ''}`,
        copy ? `Copied **${r.copied}** roster spots from Season ${r.previous}.` : 'Rosters start empty. Use /sign and /trade, or the transactions reader, to fill them.',
        ...(r.rated ? [`The board's star ratings are in for **${r.rated}** players.`] : []),
        ...(r.owners.length && !r.ownersCleared ? [`**${count}** kept their owner from before. Change one with \`/team-owner\`.`] : []),
        ...(r.owners.length && r.ownersCleared ? [`**${count}** had an owner, and now none do. Set the new ones with \`/team-owner\`. They were: ${r.owners.map((o) => `${o.team} (Roblox ID ${o.id})`).join(', ')}.`] : []),
        ...(r.offersWithdrawn ? [`Open contract and trade offers withdrawn: **${r.offersWithdrawn}**.`] : []),
        `Season ${r.previous} and older stay in the history on the website.`,
      ].join('\n'),
    );
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  if (!linking || !interaction.guild) return;

  // Last season's players and owners lose the roles of teams they aren't on any more.
  const people = [...r.roster, ...r.owners.filter((o) => !r.roster.some((p) => p.robloxUserId === o.id)).map((o) => ({ robloxUserId: o.id, name: null }))];
  const notes = new Set(), unlinked = [];
  let changed = 0;
  for (const p of people) {
    const done = await syncTeamRoles(interaction.guild, { league, linking }, p).catch(() => ({ notes: [`I couldn't change the roles of ${p.name ?? p.robloxUserId}`], changed: 0, linked: true }));
    if (!done.linked) unlinked.push(p.name ?? `Roblox user ${p.robloxUserId}`);
    if (done.changed) changed++;
    for (const n of done.notes) notes.add(n);
  }
  const text = [
    `Team roles now match the new season. Changed for **${changed}** ${changed === 1 ? 'person' : 'people'}.`,
    ...(unlinked.length ? [`These haven't linked Discord, so check their team roles by hand: ${unlinked.join(', ')}`] : []),
    ...[...notes].map((n) => `• ${n}`),
  ].join('\n');
  return interaction.followUp({ content: text.slice(0, 1990), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

const some = (n, one, many = `${one}s`) => `**${n}** ${n === 1 ? one : many}`;
// The same people who may run /new-season. Buttons don't go through Discord's command permissions, so they ask here.
const mayDelete = (i) => (config.staffRunLeague ? isStaff(i) : !!i.memberPermissions?.has(PermissionFlagsBits.Administrator));

/** /delete-season: shows what would go, with a button. Nothing is deleted yet. */
export async function handleDeleteSeason(interaction, { seasonDelete }) {
  if (!mayDelete(interaction)) return interaction.reply({ content: "You can't delete a season.", flags: MessageFlags.Ephemeral });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let p;
  try {
    p = await seasonDelete.preview(interaction.options.getInteger('season', true));
  } catch (err) {
    if (!err.code) throw err;
    return interaction.editReply(err.message);
  }
  const c = p.counts;
  const embed = new EmbedBuilder()
    .setColor(theme.accent)
    .setTitle(`Delete ${p.name} for good?`)
    .setDescription(
      [
        `**Goes:** ${[some(c.games, 'game'), some(c.statLines, 'stat line'), some(c.players, 'player on its rosters', 'players on its rosters'), some(c.transactions, 'transaction'), some(c.offers, 'offer'), some(c.ratings, 'star rating'), some(c.portal + c.block, 'portal and trade block post')].join(', ')}, and its news, replays, draft picks and schedule.`,
        '**Stays:** every other season, linked accounts, signups and the star vote, teams, logos, facilities and settings. Posts already in Discord stay too.',
        'I save a full copy of the league first. `/backup restore` can bring it back, but that also undoes everything done after the copy.',
        ...(p.owners.length ? [`**Still have an owner:** ${p.owners.join(', ')}. Owners belong to the team, so deleting the season doesn't remove them. Use \`/team-owner\` for any left over from testing.`] : []),
      ].join('\n\n'),
    );
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`delseason:${p.number}`).setLabel('Delete it').setStyle(ButtonStyle.Danger));
  return interaction.editReply({ embeds: [embed], components: [row] });
}

export async function handleDeleteSeasonButton(interaction, { seasonDelete, portal = null, block = null }) {
  if (!mayDelete(interaction)) return interaction.reply({ content: "You can't delete a season.", flags: MessageFlags.Ephemeral });
  await interaction.update({ content: 'Saving a copy, then deleting. One moment.', embeds: [], components: [] });
  try {
    // Posts left over from the season are closed first, so their messages in Discord stop offering buttons.
    await portal?.open();
    await block?.list();
    const r = await seasonDelete.remove(Number(interaction.customId.split(':')[1]), { actor: `discord:${interaction.user.id}` });
    return await interaction.editReply(`Deleted. ${some(r.counts.games, 'game')}, ${some(r.counts.roster, 'roster spot')} and ${some(r.counts.transactions, 'transaction')} are gone.\nThe copy from just before is \`${r.backup.name}\`. The website can take a minute to catch up.`);
  } catch (err) {
    if (!err.code) console.error('[bot] deleting a season failed', err);
    return interaction.editReply(`Nothing was deleted: ${err.message}`);
  }
}

export async function deleteSeasonAutocomplete(interaction, { seasonDelete }) {
  return interaction.respond((await seasonDelete.choices()).slice(0, 25).map((s) => ({ name: s.name, value: s.number })));
}

function toPlain(m) {
  return {
    id: m.id,
    at: new Date(m.createdTimestamp).toISOString(),
    edited: m.editedTimestamp ? new Date(m.editedTimestamp).toISOString() : null,
    author: { id: m.author?.id, name: m.author?.username, display: m.member?.displayName ?? m.author?.globalName ?? null, bot: !!m.author?.bot },
    content: m.content,
    embeds: (m.embeds ?? []).map((e) => ({
      title: e.title ?? null,
      description: e.description ?? null,
      author: e.author?.name ?? null,
      footer: e.footer?.text ?? null,
      color: e.color ?? null,
      fields: (e.fields ?? []).map((f) => ({ name: f.name, value: f.value, inline: !!f.inline })),
      image: e.image?.url ?? null,
      thumbnail: e.thumbnail?.url ?? null,
    })),
    attachments: [...(m.attachments?.values?.() ?? [])].map((a) => ({ name: a.name, url: a.url })),
    mentions: { users: [...(m.mentions?.users?.values?.() ?? [])].map((u) => ({ id: u.id, name: u.username })), roles: [...(m.mentions?.roles?.values?.() ?? [])].map((r) => r.name) },
  };
}

/** /export-history channel [limit]: saves a channel's messages, oldest first, to server/exports and attaches the file. */
export async function handleExportHistory(interaction) {
  const channel = interaction.options.getChannel('channel', true);
  const limit = interaction.options.getInteger('limit') ?? 5000;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!channel.isTextBased?.() || !channel.messages) return interaction.editReply('That channel has no messages I can read.');
  const out = [];
  let before;
  try {
    while (out.length < limit) {
      const batch = await channel.messages.fetch({ limit: Math.min(100, limit - out.length), ...(before ? { before } : {}) });
      if (batch.size === 0) break;
      for (const m of batch.values()) out.push(toPlain(m));
      before = batch.last().id;
    }
  } catch (err) {
    if (out.length === 0) return interaction.editReply(`Couldn't read that channel: ${err.message}. Check that I can view it and read its history.`);
  }
  out.reverse();
  const dir = path.resolve('exports');
  fs.mkdirSync(dir, { recursive: true });
  const safe = String(channel.name || channel.id).replace(/[^a-z0-9_-]+/gi, '-');
  const file = path.join(dir, `${safe}-${new Date().toISOString().slice(0, 10)}.json`);
  const json = JSON.stringify({ channel: { id: channel.id, name: channel.name, guild: interaction.guild?.name }, exportedAt: new Date().toISOString(), count: out.length, messages: out }, null, 2);
  fs.writeFileSync(file, json);
  const empty = out.length > 0 && out.every((m) => !m.content && m.embeds.length === 0 && m.attachments.length === 0);
  const hint = empty || (!config.readMessages && config.resultsChannelIds.length === 0)
    ? '\nIf the messages look empty, set READ_MESSAGES=true in .env, switch on "Message Content Intent" for the bot, and restart.'
    : '';
  const reply = { content: `Saved ${out.length} messages from #${channel.name} to \`exports/${path.basename(file)}\` on the league server.${hint}` };
  if (Buffer.byteLength(json) < 8 * 1024 * 1024) reply.files = [new AttachmentBuilder(Buffer.from(json), { name: path.basename(file) })];
  return interaction.editReply(reply);
}
