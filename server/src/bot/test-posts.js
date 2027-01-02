// The test panel in the hub: sends made-up transactions to Discord to see how they post, and that the game reaches it.
// A test post goes through the same drawing and posting code as the real thing, but in a sandbox: the code gets its
// own events, a stand-in for the Discord client that can only post in the one chosen channel, and stand-ins for
// everything that saves. So nothing here can touch rosters, offers, roles, news or saved posts, or message anyone.
// Every post is marked, its buttons are switched off, and "delete" finds them all by that mark, even after a restart.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { ActionRowBuilder, ChannelType, PermissionFlagsBits } from 'discord.js';
import { config } from '../config.js';
import { LeagueError } from '../league.js';
import { pickMessage } from '../media.js';
import { anyLook } from '../portal.js';
import { portalChannel, createPortalBot } from './portal-commands.js';
import { lacking } from './post-commands.js';
import { postPlainPick, wireOfficeEvents } from './office-bot.js';
import { withTestGames } from './test-games.js';
import { createTradeBlockBot } from './trade-block-commands.js';

export const MARK = '🧪 **TEST POST** · only a test, nothing was saved';
const KINDS = {
  signup: { label: 'Sign-up', home: 'transactions' },
  draft: { label: 'Draft pick', home: 'transactions' },
  sign: { label: 'Signing', home: 'transactions' },
  release: { label: 'Release', home: 'transactions' },
  trade: { label: 'Trade', home: 'transactions', needs: ['toTeam'] },
  signrelease: { label: 'Sign and release', home: 'transactions' },
  hire: { label: 'Coach hired', home: 'transactions' },
  lft: { label: 'Looking for team', home: 'lft' },
  lfp: { label: 'Looking for players', home: 'lfp' },
  block: { label: 'Trade block', home: 'block' },
  pickcard: { label: 'Draft pick card', home: 'picks' },
  recap: { label: 'Game recap', home: 'media', needs: ['toTeam'] },
  matchup: { label: 'Game day', home: 'media', needs: ['toTeam'] },
  featured: { label: 'Game of the week', home: 'media', needs: ['toTeam'] },
  weekly: { label: 'Week in review', home: 'media', needs: ['toTeam'] },
};
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const WAIT_MS = 30_000;
const MOST_WAITING = 3;
const quiet = { parse: [] };
const STATS = { title: 'Career', side: '3 seasons', cells: [['24', 'Games'], ['61', 'Points'], ['18', 'Assists'], ['33', 'Takeaways'], ['12', 'Interceptions'], ['15.2', 'PER']], lines: [], honors: 'Champion (Season 2)' };
const SEASON = { number: 1, name: 'Season 1' }; // made up too, so this works between seasons
// Roblox's own accounts, so a made-up post never names a real player by accident.
const [SECOND, THIRD] = ['builderman', 'Roblox'];

/** A payload as a test post: marked, pinging nobody, and with every button switched off and pointing nowhere. */
export function marked(payload) {
  let n = 0;
  const off = (c) => ({ ...c, disabled: true, ...(c.custom_id ? { custom_id: `test:off:${n++}` } : {}) });
  const rows = (payload.components ?? []).map((r) => (r instanceof ActionRowBuilder ? r.toJSON() : r)).map((r) => ({ ...r, components: r.components.map(off) }));
  return { ...payload, content: `${MARK}${payload.content ? `\n${payload.content}` : ''}`.slice(0, 2000), ...(payload.components ? { components: rows } : {}), allowedMentions: quiet };
}

/** The chosen channel as the posting code sees it. box remembers what was sent and what went wrong. */
function sandbox(real) {
  const box = { sent: [], edits: 0, pictures: 0, notes: [], failed: null };
  const tell = async (job, payload) => {
    try {
      const msg = await job(marked(payload));
      box.pictures += payload.files?.length ? 1 : 0;
      return msg;
    } catch (err) {
      box.failed ??= err.message;
      throw err;
    }
  };
  box.channel = {
    id: real.id, name: real.name, type: ChannelType.GuildText, isTextBased: () => true, permissionsFor: (who) => real.permissionsFor(who),
    send: async (payload) => {
      const msg = await tell((p) => real.send(p), payload);
      box.sent.push(msg);
      return { id: msg.id, url: msg.url, edit: (p) => tell((x) => msg.edit(x), p).finally(() => box.edits++) };
    },
  };
  box.logger = { log() {}, warn: (...a) => void box.notes.push(a.join(' ')), error: (...a) => void box.notes.push(a.join(' ')) };
  return box;
}

export function createTestPosts({ client, league, media, settings, desk, renderer = null, cfg = config, waitMs = WAIT_MS }) {
  const may = (user) => cfg.testPanelUsers.includes(String(user ?? ''));
  const only = (user) => {
    if (!may(user)) throw new LeagueError('forbidden', "You can't use the test panel.");
  };
  async function guildNow() {
    const c = client();
    if (!c?.isReady?.()) return null;
    return c.guilds.fetch(cfg.discordGuildId).catch(() => null);
  }
  const textChannels = (guild) => [...guild.channels.cache.values()].filter((c) => TEXT.includes(c.type));
  /** Where a kind of post really goes, or null while that isn't set up. */
  async function usual(guild, kind) {
    const { home } = KINDS[kind];
    const id = home === 'transactions' ? cfg.transactionsChannelId
      : home === 'picks' ? await settings.channel('picks')
      : home === 'media' ? (await settings.mediaBot()).channel || (await settings.channel('recaps'))
      : null;
    return id === null ? portalChannel(guild, home).channel : guild.channels.cache.get(id) ?? null;
  }
  const problemIn = (guild, channel) => {
    const lacks = lacking(channel, guild.members.me, true);
    return lacks.length ? `The bot needs ${lacks.join(', ')} in #${channel.name}.` : null;
  };

  /** What the panel can offer. */
  async function view({ user }) {
    only(user);
    const guild = await guildNow();
    const kinds = [];
    for (const [key, k] of Object.entries(KINDS)) kinds.push({ key, label: k.label, needs: k.needs ?? [], usual: guild ? (await usual(guild, key))?.name ?? null : null });
    const channels = guild ? textChannels(guild).filter((c) => c.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.ViewChannel))
      .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
      .map((c) => ({ id: c.id, name: c.name, private: !c.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel), problem: problemIn(guild, c) })) : [];
    return { online: !!guild, kinds, channels, teams: (await league.listTeams()).map((t) => ({ id: t.code, name: t.name })) };
  }

  // ---------------------------------------------------------------- the made-up posts
  /** Runs the real #transactions code on made-up events. */
  function transactions(box, teams) {
    const events = new EventEmitter();
    const stand = {
      moveBars: async () => ({ ...(await settings.moveBars()), on: true, signups: true }),
      cardReplacesPost: async () => false,
      get: async () => null, // as if this player never signed up before
      set: async () => {},
    };
    const ctx = { media, settings: stand, logger: box.logger };
    const poster = { channels: { fetch: async () => box.channel } };
    wireOfficeEvents(poster, { ...ctx, office: { events }, league: { listTeams: async () => teams }, linking: null });
    return { emit: (ev) => events.emit('transaction', { robloxUserId: null, ...ev }), pick: (ev) => postPlainPick(poster, ev, ctx) };
  }

  const MAKE = {
    signup: ({ tx, player, season }) => tx.emit({ kind: 'signup', player, season: season.name }),
    sign: ({ tx, player, team }) => tx.emit({ kind: 'sign', player, result: { team, stars: 3, transaction: { type: 'SIGN', player, role: 'P', stars: 3 } } }),
    hire: ({ tx, player, team }) => tx.emit({ kind: 'sign', player, result: { team, stars: null, transaction: { type: 'HIRE', player, role: 'HC', stars: null, note: 'Hired as head coach' } } }),
    release: ({ tx, player, team }) => tx.emit({ kind: 'release', player, result: { team, transaction: { type: 'RELEASE', player, role: 'P', stars: 3 } } }),
    draft: ({ tx, player, team }) => tx.emit({ kind: 'draft', player, overall: 3, round: 1, result: { team, transaction: { type: 'DRAFT', player, role: 'P', stars: 3, note: 'Round 1, pick 3' } } }),
    trade: ({ tx, player, team, toTeam }) => {
      const moved = [{ player, robloxUserId: null, from: team.code, to: toTeam.code }, { player: SECOND, robloxUserId: null, from: toTeam.code, to: team.code }];
      tx.emit({ kind: 'trade', result: { moved, transactions: moved.map((m) => ({ player: m.player, to_team: m.to })) } });
    },
    // The same order as the office: the player who makes room goes first.
    signrelease: (x) => {
      MAKE.release({ ...x, player: SECOND });
      MAKE.sign(x);
    },
    lft: ({ box, guild, player }) => portalPost(box, guild, { kind: 'lft', playerId: null, name: player, position: 'Offense', backup: 'Defense', stars: 3, stats: STATS, team: null, note: 'Ready to play every week' }),
    lfp: ({ box, guild, player, team }) => portalPost(box, guild, { kind: 'lfp', team: team.code, teamName: team.name, positions: ['Goalkeeper', 'Defense'], record: '3-1', place: '2nd', placeOf: 'of 6 teams', owner: { id: null, name: player }, people: [{ id: null, name: SECOND, stars: 4 }, { id: null, name: THIRD, stars: 2 }], note: 'Active players only' }),
    block: async ({ box, guild, player, team }) => {
      const events = new EventEmitter();
      const p = { id: 0, playerId: null, name: player, team: team.code, teamName: team.name, position: 'Offense', stars: 3, stats: { ...STATS, title: 'This season', side: 'Season 1' }, note: 'Looking for a goalkeeper', background: anyLook('block'), removed: null, messageId: null };
      const bot = createTradeBlockBot({ client: guildOnly(box, guild, 'trade-block'), block: { byId: async () => p, posted: async () => {}, list: async () => [] }, office: { events }, linking: null, media, logger: box.logger, guildId: 'test' });
      try {
        events.emit('block', { action: 'added', player: p });
        await bot.settled();
      } finally {
        bot.stop();
      }
    },
    pickcard: async ({ box, player, team, season }) => {
      const out = await media.renderPickSample({ season: season.number, overall: 3, round: 1, team: team.code, player_name: player, roblox_user_id: null, stars: 3 });
      try {
        await box.channel.send(pickMessage(out));
      } finally {
        fs.rmSync(out.file, { force: true });
      }
    },
    recap: (x) => deskPost(x, 'recap', { any: true }),
    weekly: (x) => deskPost(x, 'weekly'),
    featured: ({ box, team, toTeam }) => desk.preview('featured', { game: { id: 'TEST', season: SEASON.number, home: team.code, away: toTeam.code, starts_at: Date.now() + 3600_000, venue: null } }).then((m) => box.channel.send(m)),
    matchup: ({ box, team, toTeam }) => desk.preview('matchup', { game: { id: 'TEST', season: SEASON.number, home: team.code, away: toTeam.code, starts_at: Date.now() + 3600_000, venue: null } }).then((m) => box.channel.send(m)),
  };
  /** The server as the Transfer Portal and trade block see it: one channel, with the name they look for. */
  function guildOnly(box, guild, name) {
    const channel = { ...box.channel, name };
    return { guilds: { fetch: async () => ({ channels: { cache: { find: (is) => [channel].find(is) } }, members: { me: guild.members.me } }) } };
  }
  async function portalPost(box, guild, card) {
    const events = new EventEmitter();
    const portal = { posted: async () => {}, byId: async () => null, open: async () => [] };
    const bot = createPortalBot({ client: guildOnly(box, guild, portalName(card.kind)), portal, office: { events }, linking: { getLinkByRoblox: async () => null }, media, logger: box.logger, guildId: 'test' });
    try {
      events.emit('portal', { action: 'posted', post: { id: 'test', background: anyLook(card.kind), closed: null, ...card } });
      await until(() => box.sent.length || box.failed);
    } finally {
      bot.stop();
    }
  }
  const portalName = (kind) => ({ lft: 'looking-for-team', lfp: 'looking-for-players' })[kind];
  /** The league's newest games, or made-up ones while it has none. */
  async function deskPost({ box, player, team, toTeam }, kind, how) {
    const message = await desk.preview(kind, how);
    if (message) return box.channel.send(message);
    return withTestGames({ home: team, away: toTeam, player, renderer, logger: box.logger }, async (d) => box.channel.send(await d.preview(kind)));
  }
  async function until(ok) {
    const end = Date.now() + waitMs;
    while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    return ok();
  }

  // ---------------------------------------------------------------- sending and deleting, one at a time
  let last = Promise.resolve(), waiting = 0;
  const inTurn = (fn) => {
    const job = last.then(fn);
    last = job.catch(() => {});
    return job;
  };

  async function send(b = {}) {
    only(b.user);
    const k = Object.hasOwn(KINDS, String(b.kind)) ? KINDS[b.kind] : null;
    if (!k) throw new LeagueError('bad_request', 'Pick what to post.');
    const player = String(b.player || b.name || 'TestPlayer').trim();
    if (!/^\w{3,20}$/.test(player)) throw new LeagueError('bad_request', 'A Roblox username has 3 to 20 letters, numbers or underscores.');
    const teams = await league.listTeams();
    const teamOf = (code, not) => {
      const t = code ? teams.find((x) => x.code === code) : teams.find((x) => x.code !== not);
      if (!t) throw new LeagueError('no_team', code ? `There is no team ${String(code).slice(0, 10)}.` : 'The league needs more teams for this one.');
      return t;
    };
    const team = teamOf(b.team, b.toTeam), toTeam = k.needs ? teamOf(b.toTeam, team.code) : null;
    if (toTeam?.code === team.code) throw new LeagueError('bad_request', 'Pick two different teams.');
    if (!b.channel) throw new LeagueError('bad_request', 'Pick a channel first.');
    if (waiting >= MOST_WAITING) throw new LeagueError('rate_limited', 'Wait for the last test posts to finish.');
    waiting++;
    return inTurn(() => sendNow({ kind: b.kind, k, player, team, toTeam, teams, channelId: String(b.channel) })).finally(() => waiting--);
  }

  async function sendNow({ kind, k, player, team, toTeam, teams, channelId }) {
    const no = (message) => ({ ok: false, message });
    const at = Date.now();
    const guild = await guildNow();
    if (!guild) return no('The game reached the league server, but the Discord bot is offline or not in the league Discord.');
    const real = channelId === 'usual' ? await usual(guild, kind) : textChannels(guild).find((c) => c.id === channelId);
    if (!real) return no(channelId === 'usual' ? `${k.label} posts have no channel yet, so nothing would be posted.` : "The bot can't find that channel.");
    const problem = problemIn(guild, real);
    if (problem) return no(problem);
    const moves = k.home === 'transactions';
    if (moves && !cfg.transactionsChannelId) return no('The transactions channel is not set up on the league server yet.');
    const box = sandbox(real);
    try {
      await MAKE[kind]({ box, guild, player, team, toTeam, season: SEASON, tx: moves ? transactions(box, teams) : null });
      // Moves go out as words first, and the picture takes their place when it's drawn.
      const posts = kind === 'signrelease' ? 2 : 1;
      if (moves) await until(() => box.failed || (box.sent.length >= posts && box.edits + box.notes.length >= posts));
    } catch (err) {
      if (!box.failed && !(err instanceof LeagueError)) box.notes.push(err.message);
      if (err instanceof LeagueError) return no(err.message);
    }
    if (!box.sent.length) return no(box.failed ? `Discord refused the post: ${box.failed}` : `It wasn't posted: ${box.notes[0] ?? 'Discord took too long to answer.'}`);
    const picture = box.pictures >= box.sent.length;
    const why = box.failed ?? box.notes[0] ?? 'the drawing took too long';
    return {
      ok: true, channel: real.name, posts: box.sent.length, picture, url: box.sent.at(-1).url ?? null, ms: Date.now() - at,
      message: picture ? `Discord got it. It's in #${real.name}.` : `Discord got it in #${real.name}, but only as words: ${why}`,
    };
  }

  /** Deletes every test post, found by its mark in the newest 100 messages of each channel. */
  async function clear({ user } = {}) {
    only(user);
    return inTurn(async () => {
      const guild = await guildNow();
      if (!guild) return { ok: false, deleted: 0, message: 'The Discord bot is offline or not in the league Discord.' };
      const me = guild.members.me;
      let deleted = 0, kept = 0;
      const unread = [];
      for (const c of textChannels(guild)) {
        const perms = c.permissionsFor(me);
        if (!perms?.has(PermissionFlagsBits.ViewChannel)) continue;
        if (!perms.has(PermissionFlagsBits.ReadMessageHistory)) {
          if (perms.has(PermissionFlagsBits.SendMessages)) unread.push(c.name);
          continue;
        }
        const found = await c.messages.fetch({ limit: 100 }).catch(() => null);
        if (!found) unread.push(c.name);
        for (const m of found?.values() ?? []) {
          if (m.author?.id !== me.id || !m.content?.startsWith(MARK)) continue;
          await m.delete().then(() => deleted++, () => kept++);
        }
      }
      const parts = [deleted ? `Deleted ${deleted} test post${deleted === 1 ? '' : 's'}.` : 'There were no test posts to delete.'];
      if (kept) parts.push(`Discord wouldn't delete ${kept} more.`);
      if (unread.length) parts.push(`The bot can't read old messages in ${unread.slice(0, 5).map((n) => `#${n}`).join(', ')}${unread.length > 5 ? ` and ${unread.length - 5} more` : ''}, so look there yourself.`);
      return { ok: !kept, deleted, message: parts.join(' ') };
    });
  }

  return { may, view, send, clear };
}
