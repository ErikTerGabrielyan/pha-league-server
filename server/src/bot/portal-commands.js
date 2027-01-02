// The Transfer Portal in Discord: /lft for players, /lfp for teams, the buttons under each post, and /portal for staff.
// Posts go to #looking-for-team and #looking-for-players, found by name. Posts made in the hub are put there too.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags } from 'discord.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { LeagueError } from '../league.js';
import { EDITS_MAX, anyLook } from '../portal.js';
import { config } from '../config.js';
import { FILE_NEEDS } from './check-setup.js';
import { myTeam, offerOrAsk, whoIs } from './gm-commands.js';
import { plain } from './link-channel.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

export const CHANNELS = { lft: 'looking-for-team', lfp: 'looking-for-players' };
const NAMES = { ...CHANNELS, block: 'trade-block' };
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const PREVIEW_MS = 14 * 60_000; // Discord lets the bot change a private reply for 15 minutes
const REDRAWS = 5;
const SWEEP_MS = 10 * 60_000;
export const quiet = { parse: [] };
const time = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;

/** Where a kind of post goes: { channel, problem }. problem says what staff need to do, or is null. */
export function portalChannel(guild, kind) {
  const channel = guild?.channels?.cache?.find((c) => TEXT.includes(c.type) && plain(c.name) === NAMES[kind]) ?? null;
  if (!channel) return { channel, problem: `there is no #${NAMES[kind]} channel I can see` };
  const perms = channel.permissionsFor(guild.members.me);
  const lacks = FILE_NEEDS.filter(([, bit]) => !perms?.has(bit)).map(([name]) => name);
  return { channel, problem: lacks.length ? `I need ${lacks.join(', ')} in <#${channel.id}>` : null };
}

export const button = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(style);
export const row = (...b) => new ActionRowBuilder().addComponents(...b);
const downRow = (id) => row(button(`portal:down:${id}`, 'Take it down'));

const interestLabel = (count) => (count ? `I'm interested (${count})` : "I'm interested");
function postButtons(post, count = 0) {
  if (post.closed) return [row(button(`portal:closed:${post.id}`, post.closed).setDisabled(true))];
  return [row(post.kind === 'lft' ? button(`portal:offer:${post.playerId}`, 'Offer a contract', ButtonStyle.Success) : button(`portal:interest:${post.id}`, interestLabel(count), ButtonStyle.Success))];
}

const fileOf = (file, kind) => ({ attachment: file, name: `${CHANNELS[kind]}.png` });
/** The words above the picture, so a post can be searched for and read without it. */
const words = (kind, { card, team }, discordUserId) => (kind === 'lft'
  ? `**${card.name}**${discordUserId ? ` (<@${discordUserId}>)` : ''} is looking for a team · ${card.position}${card.backup ? `, backup ${card.backup}` : ''}`
  : `The **${card.teamName ?? team}** are looking for players · ${card.positions.join(', ')}`);

const quote = (post, pic) => (pic || !post.note ? '' : `\n> ${post.note}`);

export function createPortalBot({ client, portal, office, linking, media, logger = console, guildId = config.discordGuildId }) {
  const drafts = new Map(); // key -> a preview waiting for its player to press a button
  const drop = (file) => file && fs.rmSync(file, { force: true });
  function forget(key) {
    const d = drafts.get(key);
    if (!d) return;
    clearTimeout(d.timer);
    drafts.delete(key);
    drop(d.file);
  }

  /** The post's picture, or null if it can't be drawn: a post matters more than its picture, so it then goes up as words. */
  const draw = (post) => media.renderPortal({ kind: post.kind, team: post.team, note: post.note, background: post.background, card: post.card ?? post })
    .catch((err) => void logger.warn(`[portal] no picture: ${err.message}`) ?? null);
  const leagueGuild = async (given = null) => given ?? (guildId ? await client.guilds.fetch(guildId).catch(() => null) : null);

  /** Put a post in its channel. Returns the message, or throws. */
  async function publish(post, { guild, file = null }) {
    const { channel, problem } = portalChannel(guild, post.kind);
    if (problem) throw new Error(problem);
    let drawn = null;
    try {
      const pic = file ?? (drawn = await draw(post));
      const who = post.kind === 'lft' ? (await linking.getLinkByRoblox(post.playerId))?.discordUserId : null;
      const msg = await channel.send({ content: words(post.kind, { card: post, team: post.team }, who) + quote(post, pic), files: pic ? [fileOf(pic, post.kind)] : [], components: postButtons(post), allowedMentions: quiet });
      await portal.posted(post.id, { channelId: channel.id, messageId: msg.id });
      const now = await portal.byId(post.id); // it may have been taken down while the picture was drawn
      if (now?.closed) await msg.edit({ components: postButtons(now) }).catch(() => {});
      return msg;
    } finally {
      drop(drawn);
    }
  }

  /** Changes the message of a post that's up, or puts it up if Discord doesn't have it. */
  async function republish(post, { guild, file = null, count = 0 }) {
    const old = post.messageId && (await client.channels.fetch(post.channelId).then((c) => c.messages.fetch(post.messageId)).catch(() => null));
    if (!old) return publish(post, { guild, file });
    let drawn = null;
    try {
      const pic = file ?? (drawn = await draw(post));
      const who = post.kind === 'lft' ? (await linking.getLinkByRoblox(post.playerId))?.discordUserId : null;
      return await old.edit({ content: words(post.kind, { card: post, team: post.team }, who) + quote(post, pic), files: pic ? [fileOf(pic, post.kind)] : [], attachments: [], components: postButtons(post, count), allowedMentions: quiet });
    } finally {
      drop(drawn);
    }
  }

  async function redoButtons(post, count) {
    const p = (await portal.byId(post.id)) ?? post;
    if (!p.messageId) return;
    const channel = await client.channels.fetch(p.channelId);
    const msg = await channel.messages.fetch(p.messageId);
    await msg.edit({ components: postButtons(p, count) });
  }

  async function unpublish(post) {
    const p = (await portal.byId(post.id)) ?? post;
    if (p.messageId) await (await (await client.channels.fetch(p.channelId)).messages.fetch(p.messageId)).delete();
  }

  async function tellTeam({ post, player }) {
    const ids = await Promise.all((await office.managersOf(post.team)).map(async (rid) => (await linking.getLinkByRoblox(rid))?.discordUserId));
    const embed = new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  TRANSFER PORTAL` }).setTitle(`${player.name} wants to join the ${post.teamName}`)
      .setDescription(`<@${player.discordUserId}> pressed "I'm interested" on your post.`).setFooter({ text: theme.footer });
    for (const id of new Set(ids.filter(Boolean))) {
      try {
        await (await client.users.fetch(id)).send({ embeds: [embed], components: [row(button(`portal:offer:${player.id}`, 'Offer a contract', ButtonStyle.Success))] });
      } catch {
        /* DMs closed: the hub lists everyone who is interested */
      }
    }
  }

  office.events.on('portal', (ev) => {
    (async () => {
      if (ev.action === 'posted' && !ev.sent) await publish(ev.post, { guild: await leagueGuild() });
      if (ev.action === 'edited' && !ev.sent) await republish(ev.post, { guild: await leagueGuild(), count: ev.count });
      // A post that didn't count goes away, so a mistake doesn't stay in the channel.
      if (ev.action === 'closed') await (ev.post.givenBack ? unpublish(ev.post) : redoButtons(ev.post));
      if (ev.action === 'interest') {
        if (!ev.off && !ev.again) await tellTeam(ev);
        await redoButtons(ev.post, ev.count);
      }
    })().catch((err) => logger.warn(`[portal] ${ev.action} ${ev.post.id}: ${err.message}`));
  });
  // Posts that run out, and players signed by staff, are noticed here.
  const timer = setInterval(() => portal.open().catch((err) => logger.warn(`[portal] ${err.message}`)), SWEEP_MS);
  timer.unref?.();

  // ---------------------------------------------------------------- /lft and /lfp
  const previewButtons = (key, d) => [row(button(`portal:post:${key}`, d.draft.edit ? 'Change my post' : 'Post it', ButtonStyle.Success), ...(d.redraws < REDRAWS ? [button(`portal:again:${key}`, 'Different background', ButtonStyle.Primary)] : []), button(`portal:cancel:${key}`, 'Cancel'), ...(d.draft.edit ? [button(`portal:down:${d.draft.edit}`, 'Take my post down', ButtonStyle.Danger)] : []))];
  const preview = (key, d) => ({
    content: `${d.draft.edit ? `You have a post up in <#${d.channelId}>. This is how it will look after the change, which doesn't count as a new post.` : `This is how your post will look in <#${d.channelId}>. ${d.draft.kind === 'lft' ? 'Players can post once a week.' : 'Each owner and coach can post once a day.'} It only counts once you press Post it.`}${d.file ? '' : `\nI can't draw the picture right now, so it would go up as words:\n\n${words(d.draft.kind, d.draft)}${quote(d.draft, null)}`}`,
    files: d.file ? [fileOf(d.file, d.draft.kind)] : [], attachments: [], components: previewButtons(key, d), allowedMentions: quiet,
  });

  async function command(interaction) {
    const kind = interaction.commandName;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const say = (content, extra = {}) => interaction.editReply({ content, allowedMentions: quiet, ...extra });
    let actor;
    try {
      const { channel, problem } = portalChannel(interaction.guild, kind);
      if (problem) return say(`I can't post yet: ${problem}. Ask league staff to fix that.`);
      actor = await whoIs(interaction, linking);
      const opt = (n) => interaction.options.getString(n);
      const input = { user: actor.robloxUserId, note: opt('message') };
      if (kind === 'lft') Object.assign(input, { position: opt('position'), backup: opt('backup'), show: opt('show') ?? undefined });
      else Object.assign(input, { team: await myTeam(interaction, office, actor), positions: ['need', 'need2', 'need3'].map(opt).filter(Boolean) });
      const draft = await portal.prepare(kind, input).catch(async (err) => {
        // Too soon for a new one: with a post still up, this changes it.
        if (err.code !== 'too_soon') throw err;
        return portal.prepare(kind, { ...input, edit: true }).catch((e) => { throw e.code === 'no_offer' || e.code === 'too_many' ? Object.assign(err, { changes: e.code === 'too_many' }) : e; });
      });
      for (const [k, d] of drafts) if (d.userId === interaction.user.id) forget(k); // one preview each
      const key = crypto.randomUUID().slice(0, 8);
      const d = { draft, userId: interaction.user.id, channelId: channel.id, redraws: 0, file: null };
      d.file = await draw(draft);
      d.timer = setTimeout(() => forget(key), PREVIEW_MS);
      d.timer.unref?.();
      drafts.set(key, d);
      return await interaction.editReply(preview(key, d));
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      if (err.code !== 'too_soon') return say(err.message);
      const mine = (await portal.open()).find((p) => p.kind === kind && p.author === actor.robloxUserId);
      const link = mine?.messageId ? ` [Your post](https://discord.com/channels/${interaction.guildId}/${mine.channelId}/${mine.messageId}) is still up.` : '';
      return say(`You can post once ${kind === 'lft' ? 'a week' : 'a day'}. Your next one can go up ${time(err.nextAt, 'F')}, ${time(err.nextAt, 'R')}.${link}${err.changes ? ` You've changed it ${EDITS_MAX} times, which is the most.` : ''}`, { components: mine ? [downRow(mine.id)] : [] });
    }
  }

  async function previewButton(interaction, what, key) {
    const d = drafts.get(key);
    if (!d || d.userId !== interaction.user.id) return interaction.update({ content: 'That preview has run out. Use the command again.', components: [], files: [], attachments: [] });
    if (what === 'cancel') {
      forget(key);
      return interaction.update({ content: 'Nothing was posted.', components: [], files: [], attachments: [] });
    }
    if (d.busy) return interaction.deferUpdate();
    d.busy = true;
    await interaction.deferUpdate();
    try {
      if (what === 'again') {
        d.draft.background = anyLook(d.draft.kind, d.draft.background);
        const file = await draw(d.draft);
        drop(d.file);
        Object.assign(d, { file, redraws: d.redraws + 1 });
        return await interaction.editReply(preview(key, d));
      }
      let msg;
      const send = async (p, count) => {
        try {
          msg = await (d.draft.edit ? republish(p, { guild: interaction.guild, file: d.file, count }) : publish(p, { guild: interaction.guild, file: d.file }));
        } catch (err) {
          logger.warn(`[portal] could not post: ${err.message}`);
          throw new LeagueError('not_sent', "I couldn't post that in the channel. Nothing was used up, so try again in a few minutes.");
        }
      };
      const post = await (d.draft.edit ? portal.change(d.draft, { send }) : portal.post(d.draft, { send }));
      const back = await portal.backUntil(post);
      const fix = [`Made a mistake? Use \`/${d.draft.kind}\` again to change it.`, ...(back ? [`Take it down before ${time(back, 't')} and it doesn't count, so you can post again.`] : [])].join(' ');
      await interaction.editReply({ content: `${d.draft.edit ? 'Changed' : 'Posted'}${msg?.url ? `: ${msg.url}` : '.'}\nIt is in the game's Transfer Portal too, and stays up until ${time(post.until, 'D')}.\n${fix}`, files: [], attachments: [], components: [downRow(post.id)] });
      forget(key);
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      forget(key);
      await interaction.editReply({ content: err.message, files: [], attachments: [], components: [] });
    } finally {
      d.busy = false;
    }
  }

  // ---------------------------------------------------------------- the buttons under a post
  async function buttons(interaction) {
    const [, what, id, team] = interaction.customId.split(':');
    if (['post', 'again', 'cancel'].includes(what)) return previewButton(interaction, what, id);
    const say = (content, extra = {}) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: quiet, ...extra });
    try {
      const actor = await whoIs(interaction, linking);
      if (what === 'down') {
        const { givenBack } = await portal.takeDown({ id, user: actor.robloxUserId, staff: isStaff(interaction) });
        return await interaction.update({ content: givenBack ? "The post is down. It didn't count, so you can post again." : 'The post is down.', components: [], files: [], attachments: [] });
      }
      if (what === 'interest') {
        const { post } = await portal.interest({ id, user: actor.robloxUserId });
        return await say(`The **${post.teamName}** now know you're interested. If they want you, you'll get a contract offer here in your DMs.`, { components: [row(button(`portal:back:${id}`, 'Take it back'))] });
      }
      if (what === 'back') {
        const { post } = await portal.interest({ id, user: actor.robloxUserId, off: true });
        return await interaction.update({ content: `You're no longer on the list of the **${post.teamName}**.`, components: [] });
      }
      if (what === 'offer') {
        const mine = await office.teamsManagedBy(actor);
        if (!mine.length) throw new LeagueError('forbidden', "Only a team's owner, head coach or assistant coach can offer a contract.");
        const names = Object.fromEntries((await office.teamsWithRosters()).teams.map((t) => [t.code, t.name]));
        return await say(`Offer **${(await office.nameOf(id)) ?? 'this player'}** a contract? They get a DM and have 3 days to answer.`, { components: [row(...mine.slice(0, 5).map((t) => button(`portal:send:${id}:${t}`, `Offer from the ${names[t] ?? t}`, ButtonStyle.Success)))] });
      }
      if (what === 'send') {
        return await interaction.update({ ...(await offerOrAsk(office, { team, robloxUserId: id, actor })), allowedMentions: quiet });
      }
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return say(err.message);
    }
  }

  // ---------------------------------------------------------------- /portal, for staff
  const label = (p) => (p.kind === 'lft' ? `LFT: ${p.name}` : `LFP: ${p.teamName}`);
  async function staff(interaction) {
    const only = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: quiet });
    if (!isStaff(interaction)) return only(`Only ${config.transactionRoleNames.join(' or ')} can use /portal.`);
    if (interaction.options.getSubcommand() === 'remove') {
      try {
        const p = await portal.takeDown({ id: interaction.options.getString('post', true), staff: true });
        const msg = p.messageId && (await client.channels.fetch(p.channelId).then((c) => c.messages.fetch(p.messageId)).catch(() => null));
        const gone = msg ? await msg.delete().then(() => true, () => false) : true;
        return only(`${label(p)} is taken down in the game${gone ? ' and in Discord' : ", but I couldn't delete the message in Discord"}.`);
      } catch (err) {
        if (!(err instanceof LeagueError)) throw err;
        return only(err.message);
      }
    }
    const up = await portal.open();
    const lines = Object.keys(CHANNELS).map((kind) => {
      const { channel, problem } = portalChannel(interaction.guild, kind);
      return `**/${kind}**: ${problem ? `not ready, ${problem}` : `<#${channel.id}>`} · ${up.filter((p) => p.kind === kind).length} up`;
    });
    return only(lines.join('\n'));
  }
  async function autocomplete(interaction) {
    const q = String(interaction.options.getFocused() ?? '').toLowerCase();
    return interaction.respond(isStaff(interaction) ? (await portal.open()).map((p) => ({ name: label(p), value: String(p.id) })).filter((c) => c.name.toLowerCase().includes(q)).slice(0, 25) : []);
  }

  return { command, buttons, staff, autocomplete, stop: () => { clearInterval(timer); for (const k of [...drafts.keys()]) forget(k); } };
}
