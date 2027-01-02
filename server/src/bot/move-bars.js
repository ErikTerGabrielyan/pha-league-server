// The image bars in #transactions. The words go out first and right away. Then the bar is drawn in the background and
// takes their place on the same message, so a slow or failed drawing leaves the plain post and moves stay in order.
// Each kind of move picks a background from its own group at random, and it takes the team's colors.
// /move-bars: staff turn them on, change the groups and preview them. Off until staff turn them on.
import fs from 'node:fs';
import path from 'node:path';
import { EmbedBuilder, MessageFlags, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { BACKGROUNDS_DIR, PICTURES } from '../media.js';
import { lacking } from './post-commands.js';
import { isStaff } from './office-bot.js';
import { theme } from './theme.js';

// Textures are drawn by media/templates/move.html, pictures are in media/assets/bar-backgrounds. Both take the team's colors.
export const LOOKS = {
  breakaway: 'Breakaway', confetti: 'Confetti', floodlights: 'Floodlights', chevrons: 'Chevrons', rays: 'Rays', jersey: 'Jersey', brush: 'Brush strokes', playbook: 'Playbook', swap: 'Swap arrows', split: 'Split', away: 'Away kit', static: 'Static', torn: 'Torn paper',
  ...PICTURES,
};
/** Each kind of move picks from its own group at random. These are the groups until staff change them. */
export const GROUPS = {
  signup: ['breakaway', 'confetti', 'floodlights', 'sunset', 'stadium'],
  draft: ['chevrons', 'rays', 'draft-hall', 'war-room'],
  sign: ['jersey', 'brush', 'net', 'pitch'],
  trade: ['playbook', 'swap', 'split', 'overhead'],
  release: ['away', 'static', 'torn', 'empty-seats', 'bench'],
};
const MAX_GROUP = 10;
export const MOVES = { signup: 'Sign-ups', draft: 'Draft picks', sign: 'Signings', trade: 'Trades', release: 'Releases' };
const ROLES = { HC: 'Head Coach', AHC: 'Asst. Coach' };
const SAME_GROUP = { hire: 'sign', fire: 'release' };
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
/** The backgrounds one kind of move picks from. Saved pictures whose file is gone are left out. */
function groupFor(media, bars, type) {
  const key = SAME_GROUP[type] ?? type;
  const group = (bars.groups[key] ?? []).filter((l) => LOOKS[l] || fs.existsSync(path.join(savedDir(media), path.basename(l))));
  return group.length ? group : GROUPS[key];
}
const lastUsed = new Map();
/** One background from the group at random, but not the same one twice in a row. */
function pickLook(media, bars, type) {
  const key = SAME_GROUP[type] ?? type;
  const group = groupFor(media, bars, type);
  const fresh = group.filter((l) => l !== lastUsed.get(key));
  const from = fresh.length ? fresh : group;
  const look = from[Math.floor(Math.random() * from.length)];
  lastUsed.set(key, look);
  return look;
}
/** A built-in look by name, or staff's own picture by path. Theirs are recolored unless saved to keep their colors. */
const backgroundOf = (media, look) => (LOOKS[look] ? { look } : { file: path.join(savedDir(media), path.basename(look)), recolor: !look.includes(KEEP) });
const KEEP = '-keep.';

async function barFiles(media, moves, bars) {
  // One post, one background, so both sides of a trade match.
  const background = backgroundOf(media, pickLook(media, bars, moves[0].type));
  return drawn(media, moves.map((m) => ({ background, ...m })));
}
async function drawn(media, moves) {
  const file = await media.renderBars(moves);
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

async function saveImage(media, att, type, keepColors) {
  const ext = IMAGE_TYPES[String(att.contentType ?? '').split(';')[0]];
  if (!ext) throw new LeagueError('bad_image', 'Use a PNG, JPG or WebP picture.');
  if (att.size > MAX_IMAGE) throw new LeagueError('bad_image', 'That picture is over 4 MB. Use a smaller one.');
  const res = await fetch(att.url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new LeagueError('bad_image', "I couldn't download that picture. Try again.");
  fs.mkdirSync(savedDir(media), { recursive: true });
  const name = `${type}-${Date.now()}${keepColors ? KEEP : '.'}${ext}`;
  fs.writeFileSync(path.join(savedDir(media), name), Buffer.from(await res.arrayBuffer()));
  return name;
}

/** Delete saved pictures no kind of move uses any more. */
function tidyImages(media, bars) {
  if (!fs.existsSync(savedDir(media))) return;
  const used = new Set(Object.values(bars.groups).flat());
  for (const f of fs.readdirSync(savedDir(media))) if (!used.has(f)) fs.rmSync(path.join(savedDir(media), f), { force: true });
}

async function sample({ league, linking, user }) {
  const links = (await linking?.getLinksByDiscord(user.id)) ?? [];
  const me = links.find((l) => l.linkType === 'main') ?? links[0];
  const [a, b] = await league.listTeams();
  return { player: me?.robloxUsername ?? 'PlayerName', robloxUserId: me?.robloxUserId ?? null, team: a, from: b ?? a, round: 1, pick: 3, season: 'Season 1' };
}

export async function handleMoveBars(interaction, { settings, media, league, linking }) {
  const only = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isStaff(interaction)) return only(`Only ${config.transactionRoleNames.join(' or ')} can use /move-bars.`);
  if (!media) return only('Graphics are off on this server.');
  const sub = interaction.options.getSubcommand();
  /** What staff read for each background in a group. Their own pictures are numbered. */
  const named = (group) => {
    let n = 0;
    return group.map((l) => LOOKS[l] ?? `Your picture ${++n}${l.includes(KEEP) ? ' (own colors)' : ''}`);
  };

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
  const type = interaction.options.getString('move');
  if (sub === 'add' || sub === 'remove' || sub === 'reset' || sub === 'preview') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      let bars = await settings.moveBars();
      const save = async (group) => {
        const groups = { ...bars.groups };
        if (group) groups[type] = group;
        else if (type) delete groups[type];
        await settings.setMoveBars({ groups: group || type ? groups : {} });
        bars = await settings.moveBars();
        tidyImages(media, bars);
      };
      let said = '';
      if (sub === 'reset') {
        await save(null);
        return interaction.editReply(`${type ? MOVES[type] : 'All moves'} are back to the backgrounds they came with.`);
      }
      if (sub === 'add') {
        const image = interaction.options.getAttachment('image');
        const picked = interaction.options.getString('background');
        const group = groupFor(media, bars, type);
        if (!image && !picked) return interaction.editReply('Pick a background, or attach a picture. Wide ones fit best: 1200 by 240 pixels.');
        if (group.length >= MAX_GROUP) return interaction.editReply(`${MOVES[type]} already have ${MAX_GROUP} backgrounds. Remove one first.`);
        if (!image && group.includes(picked)) return interaction.editReply(`${MOVES[type]} already use ${LOOKS[picked]}.`);
        const look = image ? await saveImage(media, image, type, interaction.options.getBoolean('keep_colors') ?? false) : picked;
        await save([...group, look]);
        said = `Added. ${MOVES[type]} now pick from: ${named(groupFor(media, bars, type)).join(', ')}.`;
      }
      if (sub === 'remove') {
        const group = groupFor(media, bars, type);
        const look = interaction.options.getString('background');
        const at = group.includes(look) ? group.indexOf(look) : named(group).findIndex((n) => n.toLowerCase() === look.toLowerCase());
        if (at < 0) return interaction.editReply(`${MOVES[type]} don't use that one. They pick from: ${named(group).join(', ')}.`);
        if (group.length === 1) return interaction.editReply(`That's the only background ${MOVES[type].toLowerCase()} have. Add another one first.`);
        await save(group.filter((_, i) => i !== at));
        said = `Removed. ${MOVES[type]} now pick from: ${named(groupFor(media, bars, type)).join(', ')}.`;
      }
      // One kind of move shows its whole group, and no choice shows one of each kind.
      const user = interaction.user;
      const shown = type ? groupFor(media, bars, type).map((look) => [type, look]) : Object.keys(MOVES).map((t) => [t, pickLook(media, bars, t)]);
      const me = await sample({ league, linking, user });
      const { file, files } = await drawn(media, shown.map(([t, look]) => ({ ...me, ...(t === 'signup' ? { team: null, from: null } : {}), type: t, background: backgroundOf(media, look) })));
      try {
        return await interaction.editReply({ content: `${said} ${type ? `These are samples of every background ${MOVES[type].toLowerCase()} use` : 'This is a sample of each kind of move'}, and only you can see them.`.trim(), files });
      } finally {
        fs.rmSync(file, { force: true });
      }
    } catch (err) {
      return interaction.editReply(err instanceof LeagueError ? err.message : `I couldn't draw it: ${err.message}`);
    }
  }
  const bars = await settings.moveBars();
  return only([`**Bars**: ${bars.on ? `on in <#${config.transactionsChannelId}>` : 'off'}`, `**New sign-ups**: ${bars.on && bars.signups ? 'posted' : 'not posted'}`, 'Each move picks one of these backgrounds at random, in the team\'s colors:', ...Object.keys(MOVES).map((t) => `**${MOVES[t]}**: ${named(groupFor(media, bars, t)).join(', ')}`)].join('\n'));
}

// How FBL's bars start out. Erik asked for them to be set up without running the commands.
const FBL_START = { on: true, signups: true };
let setup = null;
/** For /health: 'on', 'off', why the first setup left them off, or that they're on but this server can't draw. */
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
        const { file } = await barFiles(media, [{ ...(await sample({ league, user: client.user })), type: 'trade' }], await settings.moveBars());
        fs.rmSync(file, { force: true });
        if (!(await settings.get('move_bars'))) {
          await settings.set('move_bars', FBL_START); // staff may have chosen meanwhile
          fresh = true;
        }
      }
    }
    if (!(await settings.get('move_bars'))) return;
    setup = `${(await settings.moveBars()).on ? 'on' : 'off'}${fresh ? ', just set up' : ''}`;
    if (setup === 'on') {
      // Draw one on every start, so a server that can't is noticed before a move goes out without its bar.
      setup = "on, but it can't draw";
      const { file } = await barFiles(media, [{ ...(await sample({ league, user: client.user })), type: 'trade' }], await settings.moveBars());
      fs.rmSync(file, { force: true });
      setup = 'on';
    }
  } catch (err) {
    setup = setup?.startsWith('on') ? "on, but it can't draw" : "off: couldn't draw a bar";
    logger.warn(`[bars] not set up: ${err.message}`);
  }
  logger.log(`[bars] ${setup}`);
}
