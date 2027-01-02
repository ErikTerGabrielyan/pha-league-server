// Where /link may be used. PHA sets LINK_CHANNEL_ID; FBL's channel is found by its name (#bot-commands).
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { config } from '../config.js';

const NEEDS = [P.ViewChannel, P.SendMessages, P.UseApplicationCommands];
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
/** "🤖│Bot-Commands" and "bot-commands" are the same channel; "staff-bot-commands" is another one. */
export const plain = (name) => String(name ?? '').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** The channels /link is kept to. Empty when there is none, and then /link works everywhere. */
export function linkChannels(guild, cfg = config) {
  const all = guild?.channels?.cache;
  if (!all) return [];
  if (cfg.linkChannelId) return [all.get(cfg.linkChannelId)].filter(Boolean);
  const want = plain(cfg.linkChannelName);
  return want ? [...all.filter((c) => TEXT.includes(c.type) && plain(c.name) === want).values()] : [];
}

/** The channel to send someone to, or null if they may use /link right here. Nobody is sent to a channel they can't use. */
export function linkElsewhere(interaction, cfg = config) {
  const open = linkChannels(interaction.guild, cfg);
  const here = [interaction.channelId, interaction.channel?.isThread?.() ? interaction.channel.parentId : null];
  if (open.some((c) => here.includes(c.id))) return null;
  return open.find((c) => c.permissionsFor(interaction.member)?.has(NEEDS)) ?? null;
}
