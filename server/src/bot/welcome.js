// The #getting-started welcome message (like NRBA's). One message per server: the bot remembers where it
// posted it and edits that same message on every start and on /welcome post, so it never piles up duplicates.
import { EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { config } from '../config.js';
import { theme } from './theme.js';

const SETTING_KEY = (guildId) => `welcome_message:${guildId}`;
const channelRef = (id, fallback) => (id ? `<#${id}>` : fallback);

/** Builds the welcome embed from .env settings. Exported for tests and /welcome preview. */
export function buildWelcomeEmbed(cfg = config) {
  const short = cfg.leagueShort;
  const game = cfg.gameName || `${short} game`;
  const linkChannel = channelRef(cfg.linkChannelId, cfg.linkChannelName ? `#${cfg.linkChannelName}` : 'any channel');
  const help = cfg.helpChannelId ? `Ask in <#${cfg.helpChannelId}>` : 'Ask staff';
  const ttl = Math.round(cfg.codeTtlSeconds / 60);
  const alts = cfg.maxAltsPerDiscord;
  const roles = [cfg.linkedRoleName, cfg.freeAgentRoleName].filter(Boolean).map((r) => `**${r}**`).join(' and ');

  const fields = [
    {
      name: `1️⃣  Join the ${short} group`,
      value: cfg.robloxGroupUrl
        ? `Join here: ${cfg.robloxGroupUrl}\nThis is where league ranks and team roles live.`
        : 'The group link is coming soon.',
    },
    {
      name: `2️⃣  Join the ${game}`,
      value: cfg.gameUrl
        ? `${cfg.gameUrl}\nLinking your Discord in step 3 puts you in the league. To play this season, also fill in the **Sign up** form there.`
        : 'The game link is posted here as soon as it opens.',
    },
    {
      name: '3️⃣  Link your Discord',
      value:
        `When you join the game, a card shows your **link code** (6 letters and numbers). ` +
        `Type \`/link\` followed by the code in ${linkChannel} within ${ttl} minutes. ` +
        'The card in game flips to "You\'re linked" a few seconds later.\n' +
        '**Never give out or share your code.** Anyone who has it could link your account to theirs.',
    },
    {
      name: "4️⃣  You're in",
      value:
        `You get the ${roles} role${roles.includes(' and ') ? 's' : ''}, the rest of the server unlocks, ` +
        "and your nickname here becomes your Roblox username. You're now on the league's player list as a **free agent**.",
    },
    {
      name: '5️⃣  Get signed',
      value: "When a team signs you, your team role is added by itself and the move is posted in the league's transactions.",
    },
  ];
  if (cfg.arenaUrl) {
    fields.push({
      name: '🏟️  League games',
      value: `Official games are played in the arena: ${cfg.arenaUrl}\nOwners send offers, trades and schedule requests from the ${game}.`,
    });
  }
  if (alts > 0) {
    fields.push({
      name: '👥  Alt account?',
      value:
        `You're allowed ${alts}. Link your main first, then join the game on your alt and link it to the **same Discord**. ` +
        "Your alt plays for your main's team and its stats always go to your main.",
    });
  }
  fields.push({ name: '❓  Stuck?', value: `Codes run out after ${ttl} minutes, so rejoin the game for a fresh one. Still stuck? ${help}.` });

  return new EmbedBuilder()
    .setColor(theme.accent)
    .setTitle(`🤾  Welcome to the ${cfg.leagueName}`)
    .setDescription(
      'Right now you can only see a few channels. Sign up and link your Discord to unlock the rest of the server. It takes about 5 minutes.'
    )
    .addFields(fields)
    .setFooter({ text: theme.footer });
}

async function loadRef(db, guildId) {
  const row = await db('bot_settings').where({ key: SETTING_KEY(guildId) }).first();
  return row ? JSON.parse(row.value) : null;
}

async function saveRef(db, guildId, ref) {
  const row = { key: SETTING_KEY(guildId), value: JSON.stringify(ref), updated_at: Date.now() };
  const existing = await db('bot_settings').where({ key: row.key }).first();
  if (existing) await db('bot_settings').where({ key: row.key }).update(row);
  else await db('bot_settings').insert(row);
}

/**
 * Posts the welcome message in `channel`, or edits the one already there. Returns { message, action }.
 * If the remembered message is in another channel, a fresh one is posted here and the old one is left alone.
 */
export async function upsertWelcome(db, channel, { logger = console } = {}) {
  const embed = buildWelcomeEmbed();
  const ref = await loadRef(db, channel.guildId);
  if (ref && ref.channelId === channel.id) {
    try {
      const msg = await channel.messages.fetch(ref.messageId);
      if (msg.author.id === channel.client.user.id) {
        await msg.edit({ content: null, embeds: [embed], allowedMentions: { parse: [] } });
        return { message: msg, action: 'updated' };
      }
    } catch (e) {
      logger.warn?.(`[bot] old welcome message not found (${e.message}), posting a new one`);
    }
  }
  const msg = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  await saveRef(db, channel.guildId, { channelId: channel.id, messageId: msg.id });
  return { message: msg, action: 'posted' };
}

/** On start: keep the welcome message in WELCOME_CHANNEL_ID up to date. Never throws. */
export async function syncWelcomeOnStart(client, db, logger = console) {
  if (!config.welcomeChannelId) return;
  try {
    const channel = await client.channels.fetch(config.welcomeChannelId);
    if (!channel?.isTextBased() || !channel.guildId) {
      logger.warn('[bot] WELCOME_CHANNEL_ID is not a server text channel');
      return;
    }
    const { action } = await upsertWelcome(db, channel, { logger });
    logger.log(`[bot] welcome message ${action} in #${channel.name}`);
  } catch (e) {
    logger.warn(`[bot] could not post the welcome message: ${e.message} (does the bot have View Channel, Send Messages and Embed Links there?)`);
  }
}

export async function handleWelcome(interaction, { db }) {
  const sub = interaction.options.getSubcommand();
  if (sub === 'preview') {
    return interaction.reply({ embeds: [buildWelcomeEmbed()], flags: MessageFlags.Ephemeral });
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({ content: 'Only staff with Manage Server can post the welcome message.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let channel = interaction.options.getChannel('channel');
  if (!channel && config.welcomeChannelId) channel = await interaction.client.channels.fetch(config.welcomeChannelId).catch(() => null);
  if (!channel) channel = interaction.channel;
  if (!channel?.isTextBased()) return interaction.editReply('Pick a text channel.');
  try {
    const { message, action } = await upsertWelcome(db, channel);
    return interaction.editReply(`Welcome message ${action} in <#${channel.id}>: ${message.url}`);
  } catch (e) {
    return interaction.editReply(`Couldn't post in <#${channel.id}>: ${e.message}. Give the bot View Channel, Send Messages and Embed Links there.`);
  }
}
