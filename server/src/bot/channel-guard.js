// Command-only channels. The channels the bot posts in hold posts from the game and the bot, so a message typed there
// by anyone but league staff is deleted. Commands, buttons and threads under a post keep working.
// Taking Send Messages away would do the first part, but Discord then refuses slash commands there too.
import { ChannelType, EmbedBuilder, Events, MessageFlags, MessageType, PermissionFlagsBits as P } from 'discord.js';
import { config } from '../config.js';
import { linkChannels } from './link-channel.js';
import { isStaff } from './office-bot.js';
import { CHANNELS, portalChannel } from './portal-commands.js';
import { theme } from './theme.js';

const KEY = 'channel_lock'; // { locked: [ids staff added], open: [ids staff opened] }
export const LOCKABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const TYPED = [MessageType.Default, MessageType.Reply];
const NOTE_MS = 8_000; // how long the note stays up
const NOTE_AGAIN_MS = 10 * 60_000; // per person and channel

const WHAT = {
  lft: 'Use `/lft` to post that you need a team.',
  lfp: 'Owners and coaches: use `/lfp` to post that you need players.',
  block: 'Owners and coaches: use `/trade-block add` to list a player.',
  transactions: 'Owners and coaches: use `/gm sign`, `/gm trade` or `/gm release`.',
};

export function createChannelGuard({ settings, cfg = config, now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), logger = console }) {
  // The restore log and the staff channel are for staff to talk in. The results channel (#league-games) is where people
  // talk about games, so it stays open until staff lock it.
  const saved = async () => ({ locked: [], open: [], ...(await settings.get(KEY)) });

  /** Every locked channel, as Map(id -> { channel, kind, by }). by: 'posts' = the bot posts there, 'staff' = they locked it. */
  async function list(guild) {
    const all = guild?.channels?.cache;
    const out = new Map();
    if (!all) return out;
    const { locked, open } = await saved();
    const chat = new Set(linkChannels(guild, cfg).map((c) => c.id)); // people have to be able to talk to the bot somewhere
    const add = (id, by, kind = null) => {
      const channel = id && all.get(String(id));
      if (channel && LOCKABLE.includes(channel.type) && !chat.has(channel.id) && !open.includes(channel.id) && (by === 'staff' || !cfg.resultsChannelIds.includes(channel.id)) && !out.has(channel.id)) out.set(channel.id, { channel, kind, by });
    };
    if (cfg.lockPostChannels) {
      add(cfg.transactionsChannelId, 'posts', 'transactions');
      for (const kind of [...Object.keys(CHANNELS), 'block']) add(portalChannel(guild, kind).channel?.id, 'posts', kind);
      const media = await settings.mediaBot(), reminders = await settings.reminders();
      for (const id of [cfg.scheduleChannelId, await settings.channel('recaps'), await settings.channel('picks'), await settings.channel('devlog'), (await settings.gameTimes()).channel, media.on && media.channel, reminders.on && reminders.channel]) add(id, 'posts');
    }
    for (const id of locked) add(id, 'staff');
    return out;
  }

  const lacks = (channel, guild) => [['View Channel', P.ViewChannel], ['Send Messages', P.SendMessages], ['Manage Messages', P.ManageMessages]].filter(([, bit]) => !channel.permissionsFor(guild.members.me)?.has(bit)).map(([name]) => name);

  const noted = new Map(); // person and channel -> when they were last told
  const noteUp = new Set(); // channels with a note showing now
  let warned = 0;
  /** Deletes a typed message in a locked channel. True when it did. */
  async function check(message) {
    // Everything from the game (webhooks), from bots and from Discord itself stays. A thread has its own ID, so it stays too.
    if (!message.guild || message.webhookId || !message.author || message.author.bot || !TYPED.includes(message.type)) return false;
    const hit = (await list(message.guild)).get(message.channelId);
    if (!hit) return false;
    const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
    // Someone who can delete messages there helps run the server.
    if (!member || isStaff({ member }) || hit.channel.permissionsFor(member)?.has(P.ManageMessages)) return false;
    try {
      await message.delete();
    } catch (err) {
      if (err.code === 10008) return true; // already gone
      if (now() - warned > 3600_000) logger.warn(`[channels] could not delete a message in #${hit.channel.name}: ${err.message}`);
      warned = now();
      return false;
    }
    await tell(message, hit).catch(() => {});
    return true;
  }
  async function tell(message, { channel, kind }) {
    const key = `${message.author.id}:${channel.id}`;
    for (const [k, at] of noted) if (now() - at > NOTE_AGAIN_MS) noted.delete(k);
    if (noted.has(key) || noteUp.has(channel.id)) return;
    noted.set(key, now());
    noteUp.add(channel.id);
    try {
      const note = await channel.send({ content: `<@${message.author.id}> this channel is only for posts from the game and the bot. ${WHAT[kind] ?? 'Please chat in another channel.'}`, allowedMentions: { users: [message.author.id] } });
      await wait(NOTE_MS);
      await note.delete();
    } finally {
      noteUp.delete(channel.id);
    }
  }

  async function set(channel, lock) {
    const s = await saved();
    const without = (l) => l.filter((id) => id !== channel.id);
    await settings.set(KEY, { locked: lock ? [...without(s.locked), channel.id] : without(s.locked), open: lock ? without(s.open) : [...without(s.open), channel.id] });
  }

  return { list, lacks, check, set };
}

const isLocked = async (interaction, guard) => (await guard?.list(interaction.guild))?.has(interaction.channelId) ?? false;
/** In a locked channel an answer like a roster only shows to whoever asked, so it stays clear too. */
export const quietHere = async (interaction, guard) => ((await isLocked(interaction, guard)) && !isStaff(interaction) ? { flags: MessageFlags.Ephemeral } : {});

/** /channel-lock */
export async function handleChannelLock(interaction, { guard }) {
  const say = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return say(`Only ${config.transactionRoleNames.join(' or ')} can use /channel-lock.`);
  const { guild } = interaction;
  const sub = interaction.options.getSubcommand();
  if (sub === 'status') {
    const all = [...(await guard.list(guild)).values()];
    const WHY = { posts: 'the bot posts there', staff: 'locked by staff' };
    const lines = all.map(({ channel, by }) => {
      const need = guard.lacks(channel, guild);
      return need.length ? `⚠️ <#${channel.id}> · not working yet: I need ${need.join(', ')} there` : `🔒 <#${channel.id}> · ${WHY[by]}`;
    });
    const text = [lines.length ? lines.join('\n') : 'No channel is locked.', '', 'Messages typed there are deleted, unless staff wrote them. Commands, buttons and threads still work.'].join('\n');
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  LOCKED CHANNELS` }).setDescription(text.slice(0, 4000)).setFooter({ text: theme.footer })], flags: MessageFlags.Ephemeral });
  }
  const channel = interaction.options.getChannel('channel', true);
  if (sub === 'unlock') {
    await guard.set(channel, false);
    return say(`<#${channel.id}> is open. Anyone who can write there can chat there.`);
  }
  if (linkChannels(guild).some((c) => c.id === channel.id)) return say(`<#${channel.id}> stays open, because people use /link and the other commands there.`);
  await guard.set(channel, true);
  const need = guard.lacks(guild.channels.cache.get(channel.id) ?? channel, guild);
  return say(`<#${channel.id}> is locked. Messages typed there are deleted, unless staff wrote them.${need.length ? ` It starts working once I have ${need.join(', ')} there.` : ''}`);
}

export function watchChannels(client, guard, logger = console) {
  client.on(Events.MessageCreate, (m) => guard.check(m).catch((err) => logger.warn(`[channels] ${err.message}`)));
}
