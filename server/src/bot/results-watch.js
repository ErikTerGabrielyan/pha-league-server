// Watches #league-games for "FBL League Results" posts and saves each game, so the website updates on its own.
import { Events, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { parseResultEmbed } from '../results-parser.js';

async function resultsSeason(league) {
  if (config.resultsSeason != null) return config.resultsSeason;
  return (await league.currentSeason()).number;
}

/** Save every result embed in one message. Returns how many games were saved. */
export async function ingestMessage(message, league, logger = console, onFinal = () => {}) {
  // Our own recaps name the score and game ID too. They come from saved games, so never read them back in.
  if (message.author?.id && message.author.id === message.client?.user?.id) return 0;
  let saved = 0;
  for (const embed of message.embeds ?? []) {
    const parsed = parseResultEmbed(embed);
    if (!parsed?.gameId) continue;
    parsed.postedAt = message.createdTimestamp;
    // Use each team's Discord role color (a role named exactly like the team), if there is one.
    const teamColors = {};
    for (const name of parsed.teams) {
      const role = message.guild?.roles?.cache?.find((r) => r.name.toLowerCase() === name.toLowerCase() && r.color);
      if (role) teamColors[name] = { primary: role.hexColor.toUpperCase() };
    }
    try {
      const r = await league.ingestResult(parsed, {
        season: await resultsSeason(league),
        teamColors,
        seasonName: parsed.seasonLabel ? (/^\d+$/.test(parsed.seasonLabel) ? `Season ${parsed.seasonLabel}` : parsed.seasonLabel) : undefined,
      });
      saved++;
      if (!r.kept) onFinal(r);
      logger.log(`[results] ${r.created ? 'saved' : 'updated'} game ${r.id}: ${r.home} vs ${r.away} (season ${r.season})`);
    } catch (err) {
      logger.warn(`[results] couldn't save a result in message ${message.id}: ${err.message}`);
    }
  }
  return saved;
}

export function watchResults(client, league, logger = console, onFinal = () => {}) {
  if (config.resultsChannelIds.length === 0) return;
  const watched = (m) => m.channelId && config.resultsChannelIds.includes(m.channelId);
  client.on(Events.MessageCreate, (m) => {
    if (watched(m)) ingestMessage(m, league, logger, onFinal);
  });
  client.on(Events.MessageUpdate, async (_old, m) => {
    if (!watched(m)) return;
    try {
      if (m.partial) m = await m.fetch();
      await ingestMessage(m, league, logger, onFinal);
    } catch {
      /* deleted before we could read it */
    }
  });
  logger.log(`[results] watching ${config.resultsChannelIds.length} channel(s) for league results`);
}

/** /import-results channel [limit]: read past posts (newest first, 100 at a time). */
export async function handleImportResults(interaction, { league, onFinal = () => {} }) {
  const channel = interaction.options.getChannel('channel', true);
  const limit = interaction.options.getInteger('limit') ?? 500;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!channel.isTextBased?.() || !channel.messages) {
    return interaction.editReply('That channel has no messages I can read.');
  }
  let before;
  let read = 0;
  let saved = 0;
  try {
    while (read < limit) {
      const batch = await channel.messages.fetch({ limit: Math.min(100, limit - read), ...(before ? { before } : {}) });
      if (batch.size === 0) break;
      for (const m of batch.values()) saved += await ingestMessage(m, league, console, onFinal);
      read += batch.size;
      before = batch.last().id;
    }
  } catch (err) {
    return interaction.editReply(`Stopped after ${read} messages: ${err.message}. Check that I can view the channel and read its history.`);
  }
  const hint =
    saved === 0 && config.resultsChannelIds.length === 0
      ? ' If that channel does have result posts, set RESULTS_CHANNEL_IDS in .env and turn on "Message Content Intent" for the bot, so I can see what\'s inside them.'
      : '';
  return interaction.editReply(`Read ${read} messages and saved ${saved} game${saved === 1 ? '' : 's'}. They're on the website feeds now.${hint}`);
}
