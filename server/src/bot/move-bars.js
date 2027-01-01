// The image bars in #transactions. The words go out first and right away. Then the bar is drawn in the background and
// takes their place on the same message, so a slow or failed drawing leaves the plain post and moves stay in order.
// /move-bars: staff turn them on, switch the background and preview them. Off until staff turn them on.
import fs from 'node:fs';
import path from 'node:path';
import { EmbedBuilder, MessageFlags, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { BACKGROUNDS_DIR } from '../media.js';
import { lacking } from './post-commands.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

export const LOOKS = { breakaway: 'Breakaway', playbook: 'Playbook', away: 'Away kit' };
export const MOVES = { signup: 'Sign-ups', draft: 'Draft picks', sign: 'Signings', trade: 'Trades', release: 'Releases' };
const ROLES = { HC: 'Head Coach', AHC: 'Asst. Coach' };
const SAME_LOOK = { hire: 'sign', fire: 'release' };
const MAX_IMAGE = 4 * 1024 * 1024;
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** A roster move as the bar template wants it. tx is the saved transaction, team the team object it names. */
export function moveOf(tx, team, robloxUserId = null, extra = {}) {
  return { type: tx.type.toLowerCase(), player: tx.player, robloxUserId, team, role: ROLES[tx.role] ?? null, stars: tx.stars ?? null, ...extra };
}
export const tradeMoves = (moved, teams) => moved.map((m) => ({ type: 'trade', player: m.player, robloxUserId: m.robloxUserId, from: teams[m.from], team: teams[m.to] }));

/** The move in words: the picture's description for screen readers, and the small line above it. */
const wordsFor = (m) =>
  ({
    signup: `${m.player} signed up for ${m.season}`,
    draft: `${m.player} drafted by ${m.team?.name}, round ${m.round}, pick ${m.pick}`,
    sign: `${m.player} signed by ${m.team?.name}`,
    hire: `${m.player} hired by ${m.team?.name}`,
    trade: `${m.player} traded from ${m.from?.name} to ${m.team?.name}`,
    release: `${m.player} released by ${m.team?.name}`,
    fire: `${m.player} let go by ${m.team?.name}`,
  })[m.type];

/** Small grey text above the bar, so a move can still be found by searching Discord, with the rating the bar leaves out. */
const lineFor = (moves) => moves.map((m) => `-# ${escapeMarkdown(wordsFor(m))}${m.stars === null || m.stars === undefined ? '' : ` · ${m.stars}★`}`).join('\n').slice(0, 2000);

const savedDir = (media) => path.join(media.dir, BACKGROUNDS_DIR);
function lookFor(media, bars, type) {
  const look = bars.looks[SAME_LOOK[type] ?? type] ?? bars.look;
  if (LOOKS[look]) return look;
  const file = path.join(savedDir(media), path.basename(look));
  return fs.existsSync(file) ? file : 'breakaway'; // the saved image is gone
}

async function barFiles(media, moves, bars) {
  const file = await media.renderBars(moves, { background: lookFor(media, bars, moves[0].type) });
  return { file, files: [{ attachment: file, name: 'transaction.png', description: moves.map(wordsFor).join('. ').slice(0, 1000) }] };
}

/** Post a move to #transactions. Resolves once the words are out; the bar follows by itself. Never throws. */
export async function postMove(client, embed, moves, { media = null, settings = null, logger = console } = {}) {
  if (!config.transactionsChannelId) return null;
  let message, channel;
  try {
    channel = await client.channels.fetch(config.transactionsChannelId);
    if (!channel?.isTextBased()) return null;
    message = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch {
    return null; // a post must never undo a move
  }
  if (media && settings && moves.length && message?.edit) {
    (async () => {
      const bars = await settings.moveBars();
      if (!bars.on) return;
      if (client.user && channel.permissionsFor && !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.AttachFiles)) throw new Error('I need Attach Files in #transactions');
      const { file, files } = await barFiles(media, moves, bars);
      try {
        await message.edit({ content: lineFor(moves), embeds: [], files, allowedMentions: { parse: [] } });
      } finally {
        fs.rmSync(file, { force: true });
      }
    })().catch((err) => logger.warn(`[bars] ${moves[0].player}: kept the plain post (${err.message})`));
  }
  return message;
}

let signupQueue = Promise.resolve();
/** A new sign-up. Only while bars are on, and once per player per season, even if they leave and sign up again. */
export function postSignup(client, ev, { media, settings, logger = console }) {
  const job = signupQueue.then(async () => {
    if (!media || !settings) return;
    const bars = await settings.moveBars();
    if (!bars.on || !bars.signups) return;
    const saved = (await settings.get('signup_bars')) ?? {};
    const ids = saved.season === ev.season ? saved.ids : [];
    if (ids.includes(ev.robloxUserId)) return;
    const embed = new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  SIGN-UP` }).setTitle(`${ev.player} signed up for ${ev.season}`).setFooter({ text: theme.footer }).setTimestamp();
    const sent = await postMove(client, embed, [{ type: 'signup', player: ev.player, robloxUserId: ev.robloxUserId, season: ev.season }], { media, settings, logger });
    if (sent) await settings.set('signup_bars', { season: ev.season, ids: [...ids, ev.robloxUserId] });
  });
  signupQueue = job.catch(() => {});
  return job;
}

async function saveImage(media, att, type) {
  const ext = IMAGE_TYPES[String(att.contentType ?? '').split(';')[0]];
  if (!ext) throw new LeagueError('bad_image', 'Use a PNG, JPG or WebP picture.');
  if (att.size > MAX_IMAGE) throw new LeagueError('bad_image', 'That picture is over 4 MB. Use a smaller one.');
  const res = await fetch(att.url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new LeagueError('bad_image', "I couldn't download that picture. Try again.");
  fs.mkdirSync(savedDir(media), { recursive: true });
  const name = `${type}-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(savedDir(media), name), Buffer.from(await res.arrayBuffer()));
  return name;
}

/** Delete saved pictures no kind of move uses any more. */
function tidyImages(media, bars) {
  if (!fs.existsSync(savedDir(media))) return;
  const used = new Set([bars.look, ...Object.values(bars.looks)]);
  for (const f of fs.readdirSync(savedDir(media))) if (!used.has(f)) fs.rmSync(path.join(savedDir(media), f), { force: true });
}

async function sample(type, { league, linking, user }) {
  const links = (await linking?.getLinksByDiscord(user.id)) ?? [];
  const me = links.find((l) => l.linkType === 'main') ?? links[0];
  const [a, b] = await league.listTeams();
  return { type, player: me?.robloxUsername ?? 'PlayerName', robloxUserId: me?.robloxUserId ?? null, team: a, from: b ?? a, round: 1, pick: 3, season: 'Season 1' };
}

export async function handleMoveBars(interaction, { settings, media, league, linking }) {
  const only = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return only(`Only ${config.transactionRoleNames.join(' or ')} can use /move-bars.`);
  if (!media) return only('Graphics are off on this server.');
  const sub = interaction.options.getSubcommand();
  const nameOf = (look) => LOOKS[look] ?? 'your picture';

  if (sub === 'on') {
    if (!config.transactionsChannelId) return only('The transactions channel is not set up yet.');
    const channel = await interaction.client.channels.fetch(config.transactionsChannelId).catch(() => null);
    const lacks = channel ? lacking(channel, interaction.guild.members.me, true) : ['View Channel'];
    if (lacks.length) return only(`I can't post pictures in <#${config.transactionsChannelId}> yet. Give me ${lacks.join(', ')} there, then try again.`);
    const signups = interaction.options.getBoolean('signups') ?? (await settings.moveBars()).signups;
    await settings.setMoveBars({ on: true, signups });
    return only(`Every move in <#${channel.id}> now gets a bar. New sign-ups ${signups ? 'are posted there too' : 'are not posted'}. Nothing old gets posted.`);
  }
  if (sub === 'off') {
    await settings.setMoveBars({ on: false });
    return only('Bars are off. Moves go back to plain posts, and sign-ups are not posted.');
  }
  if (sub === 'background' || sub === 'preview') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      let bars = await settings.moveBars();
      let type = interaction.options.getString('move');
      let said = '';
      if (sub === 'background') {
        const image = interaction.options.getAttachment('image');
        const look = image ? await saveImage(media, image, type ?? 'all') : interaction.options.getString('look');
        if (!look) return interaction.editReply('Pick a look, or attach a picture. Wide ones fit best: 1200 by 240 pixels.');
        // Without a move, the background is for all of them, so older choices for single moves go.
        await settings.setMoveBars(type ? { looks: { ...bars.looks, [type]: look } } : { look, looks: {} });
        bars = await settings.moveBars();
        tidyImages(media, bars);
        said = `${type ? MOVES[type] : 'All moves'} now use ${nameOf(look)}.`;
      }
      const { file, files } = await barFiles(media, [await sample(type ?? 'trade', { league, linking, user: interaction.user })], bars);
      try {
        return await interaction.editReply({ content: `${said} This is a sample, and only you can see it.`.trim(), files });
      } finally {
        fs.rmSync(file, { force: true });
      }
    } catch (err) {
      return interaction.editReply(err instanceof LeagueError ? err.message : `I couldn't draw it: ${err.message}`);
    }
  }
  const bars = await settings.moveBars();
  return only([`**Bars**: ${bars.on ? `on in <#${config.transactionsChannelId}>` : 'off'}`, `**New sign-ups**: ${bars.on && bars.signups ? 'posted' : 'not posted'}`, `**Background**: ${nameOf(bars.look)}`, ...Object.entries(bars.looks).map(([t, l]) => `**${MOVES[t]}**: ${nameOf(l)}`)].join('\n'));
}

// How FBL's bars start out. Erik asked for them to be set up without running the commands.
const FBL_START = { on: true, signups: true };
let setup = null;
/** For /health: 'on', 'off', or why the first setup left them off. */
export const barsStatus = () => setup;

/**
 * On start, turn FBL's bars on once: only if nobody has used /move-bars yet, the bot may post pictures in
 * #transactions, and this server can draw one. Posts nothing. After that, /move-bars decides. Never throws.
 */
export async function setUpBars(client, { settings, media, league, cfg = config, logger = console }) {
  let fresh = false;
  try {
    if (cfg.leagueShort !== 'FBL' || !cfg.transactionsChannelId || !settings || !media) return;
    if (!(await settings.get('move_bars'))) {
      const channel = await client.channels.fetch(cfg.transactionsChannelId).catch(() => null);
      const lacks = channel?.guild ? lacking(channel, channel.guild.members.me ?? (await channel.guild.members.fetchMe()), true) : ['View Channel'];
      if (lacks.length) setup = `off: needs ${lacks.join(', ')}`;
      else {
        const { file } = await barFiles(media, [await sample('trade', { league, user: client.user })], await settings.moveBars());
        fs.rmSync(file, { force: true });
        if (!(await settings.get('move_bars'))) {
          await settings.set('move_bars', FBL_START); // staff may have chosen meanwhile
          fresh = true;
        }
      }
    }
    if (await settings.get('move_bars')) setup = `${(await settings.moveBars()).on ? 'on' : 'off'}${fresh ? ', just set up' : ''}`;
  } catch (err) {
    setup = "off: couldn't draw a bar";
    logger.warn(`[bars] not set up: ${err.message}`);
  }
  logger.log(`[bars] ${setup}`);
}
