// /check-setup: tells staff what is still missing in this Discord server, so nobody has to read the server's logs.
import { memoryLimitMb } from '../media.js';
import { EmbedBuilder, GatewayIntentBits, MessageFlags, PermissionFlagsBits as P } from 'discord.js';
import { config } from '../config.js';
import { theme } from './theme.js';
import { createChannelGuard } from './channel-guard.js';
import { linkChannels } from './link-channel.js';
import { checkVerification } from './verification.js';
import { POST_KINDS } from '../settings.js';
import { CHANNELS, portalChannel } from './portal-commands.js';

export const CHANNEL_NEEDS = [
  ['View Channel', P.ViewChannel],
  ['Send Messages', P.SendMessages],
  ['Embed Links', P.EmbedLinks],
];

export const FILE_NEEDS = [...CHANNEL_NEEDS, ['Attach Files', P.AttachFiles]];

/** Where the database lives: 'postgres', 'volume' (survives restarts), 'temporary' (wiped on every deploy) or 'local'. */
export function storageKind(cfg = config, env = process.env) {
  if (cfg.databaseUrl) return 'postgres';
  if (!env.RAILWAY_ENVIRONMENT_ID) return 'local';
  const mount = env.RAILWAY_VOLUME_MOUNT_PATH;
  return mount && cfg.sqliteFile.startsWith(mount.replace(/\/?$/, '/')) ? 'volume' : 'temporary';
}

/** What /health says about the running server. Nothing private: no IDs, names or paths. */
export function healthStatus(client, { cfg = config, env = process.env, backups = null } = {}) {
  const online = !!client?.isReady?.();
  return {
    league: cfg.leagueShort,
    storage: storageKind(cfg, env),
    ...(backups?.enabled ? { backups: backups.list().length, lastBackupAt: backups.list()[0]?.at ?? null } : {}),
    memoryMb: memoryLimitMb(),
    bot: !cfg.discordToken ? 'off' : online ? 'online' : 'offline',
    ...(online ? { inLeagueDiscord: client.guilds.cache.has(cfg.discordGuildId), readsResultPosts: client.options.intents.has(GatewayIntentBits.MessageContent) } : {}),
  };
}

/** Returns a list of { ok, text }. Only reads; changes nothing. */
export async function checkSetup(guild, { league, settings = null, cfg = config, env = process.env }) {
  const out = [];
  const add = (ok, text) => out.push({ ok, text });
  const me = guild.members.me ?? (await guild.members.fetchMe());

  add(me.permissions.has(P.ManageRoles), 'Manage Roles permission');
  if (cfg.setNickname) add(me.permissions.has(P.ManageNicknames), 'Manage Nicknames permission');

  const teams = await league.listTeams();
  const names = [...teams.map((t) => t.name), cfg.linkedRoleName, cfg.freeAgentRoleName, cfg.signedRoleName].filter(Boolean);
  const missing = [], tooHigh = [];
  for (const name of names) {
    const role = guild.roles.cache.find((r) => r.name === name);
    if (!role) missing.push(name);
    else if (role.position >= me.roles.highest.position) tooHigh.push(name);
  }
  add(!missing.length, missing.length ? `Roles that don't exist: ${missing.join(', ')}` : `All ${names.length} roles exist`);
  add(!tooHigh.length, tooHigh.length ? `Move my role above: ${tooHigh.join(', ')}` : 'My role is above the ones I give out');
  const staff = cfg.transactionRoleNames.filter((n) => guild.roles.cache.some((r) => r.name === n));
  add(staff.length > 0, staff.length ? `Staff roles for signings: ${staff.join(', ')}` : `No staff role found (looked for ${cfg.transactionRoleNames.join(', ')})`);

  const channels = [
    ['Transactions', cfg.transactionsChannelId, (await settings?.moveBars())?.on ? FILE_NEEDS : CHANNEL_NEEDS],
    ['Schedule', cfg.scheduleChannelId, CHANNEL_NEEDS],
    ['Staff requests', cfg.staffChannelId, CHANNEL_NEEDS],
    ['Link log', cfg.logChannelId, CHANNEL_NEEDS],
    ...cfg.resultsChannelIds.map((id) => ['Results', id, [CHANNEL_NEEDS[0], ['Read Message History', P.ReadMessageHistory]]]),
  ].filter(([, id]) => id);
  for (const [kind, { label, files }] of Object.entries(settings ? POST_KINDS : {})) {
    const id = await settings.channel(kind);
    if (id) channels.push([label, id, files ? FILE_NEEDS : CHANNEL_NEEDS]);
  }
  const desk = settings ? await settings.mediaBot() : null;
  if (desk?.on) channels.push(['Media bot', desk.channel, FILE_NEEDS]);
  const w = settings ? await settings.writers() : null;
  if (w && Object.values(w.on).some(Boolean)) channels.push(['Writers', w.channel, [...FILE_NEEDS, ['Manage Webhooks', P.ManageWebhooks]]], ['Writer drafts', w.staff, FILE_NEEDS]);
  const pings = settings ? await settings.reminders() : null;
  if (pings?.on) channels.push(['Reminders', pings.channel, CHANNEL_NEEDS]);
  const times = settings ? await settings.gameTimes() : null;
  if (times?.channel) channels.push(['Game times', times.channel, FILE_NEEDS]);
  else if (times) add(false, `No game times channel yet, so new times and postponed games go to ${cfg.scheduleChannelId ? `<#${cfg.scheduleChannelId}>` : 'nobody'} and no game graphics are posted. Use /game-times on`);
  for (const [label, id, needs] of channels) {
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (!ch) {
      add(false, `${label}: I can't see <#${id}>`);
      continue;
    }
    const lacks = needs.filter(([, bit]) => !ch.permissionsFor(me)?.has(bit)).map(([n]) => n);
    add(!lacks.length, lacks.length ? `${label} <#${id}>: I need ${lacks.join(', ')}` : `${label}: <#${id}>`);
  }

  for (const [kind, name] of Object.entries(CHANNELS)) {
    const { channel, problem } = portalChannel(guild, kind);
    add(!problem, problem ? `/${kind} can't post: ${problem}` : `/${kind} posts in <#${channel.id}>`);
  }

  const blocks = portalChannel(guild, 'block');
  add(!blocks.problem, blocks.problem ? `The trade block can't post: ${blocks.problem}` : `The trade block posts in <#${blocks.channel.id}>`);

  if (settings) {
    const guard = createChannelGuard({ settings, cfg });
    const locked = [...(await guard.list(guild)).values()];
    const weak = locked.filter(({ channel }) => guard.lacks(channel, guild).includes('Manage Messages'));
    if (weak.length) add(false, `To keep chat out of ${weak.map(({ channel }) => `<#${channel.id}>`).join(', ')}, I need Manage Messages there`);
    else if (locked.length) add(true, `Only posts from the game and the bot in ${locked.map(({ channel }) => `<#${channel.id}>`).join(', ')}`);
  }

  const verify = await settings?.verification();
  if (verify?.on) out.push(...checkVerification(guild, verify, cfg));

  const linkIn = linkChannels(guild, cfg);
  if (linkIn.length) add(true, `/link only works in ${linkIn.map((c) => `<#${c.id}>`).join(' and ')}`);
  else if (cfg.linkChannelId || cfg.linkChannelName) add(false, `I can't find ${cfg.linkChannelId ? 'the link channel' : `#${cfg.linkChannelName}`}, so /link works in every channel`);

  const intents = guild.client?.options?.intents;
  if (cfg.resultsChannelIds.length && intents) {
    const reads = intents.has(GatewayIntentBits.MessageContent);
    add(reads, reads ? 'I can read result posts' : 'I can\'t read result posts: turn on Message Content Intent on the Bot page of the Developer Portal, then restart the server');
  }

  if (env.RAILWAY_ENVIRONMENT_ID && !cfg.databaseUrl) {
    const safe = storageKind(cfg, env) === 'volume';
    add(safe, safe ? 'Database is on the volume' : `Database is NOT on a volume, so every restart wipes it (file ${cfg.sqliteFile}, volume ${env.RAILWAY_VOLUME_MOUNT_PATH ?? 'none'})`);
  }
  return out;
}

export async function handleCheckSetup(interaction, { league, settings = null }) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const list = await checkSetup(interaction.guild, { league, settings });
  const bad = list.filter((x) => !x.ok).length;
  const embed = new EmbedBuilder()
    .setColor(bad ? theme.warning : theme.success)
    .setAuthor({ name: `${theme.brand}  ·  SETUP CHECK` })
    .setTitle(bad ? `${bad} thing${bad === 1 ? '' : 's'} to fix` : 'Everything is ready')
    .setDescription(list.map((x) => `${x.ok ? '✅' : '❌'} ${x.text}`).join('\n').slice(0, 4000))
    .setFooter({ text: theme.footer });
  return interaction.editReply({ embeds: [embed] });
}
