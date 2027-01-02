// Front office: the league schedule, contract offers and team owners. Shared by the Discord bot and the game API
// (the PHA game and the hub/Front Office place), so a move made in one shows up in the others right away.
// Every change also fires an event ('schedule', 'offer', 'transaction') that the bot turns into Discord posts and DMs.
import { EventEmitter } from 'node:events';
import { LeagueError, TO_PLAY, notPlayedYet } from './league.js';
import { JERSEYS, SPECIAL, jerseysFor, whyNot } from './kits.js';
import { createSettings } from './settings.js';
import { createFreeAgency } from './free-agency.js';
import { openMinutes } from './arena-games.js';
import { tally, unfair } from './season-balance.js';

export const LEAGUE_TZ = process.env.LEAGUE_TZ || 'America/New_York';
const MAX_OPEN_REQUESTS = 10;
const OFFER_TTL_MS = 3 * 24 * 3600 * 1000; // offers expire after 3 days
const n = (v) => (v === null || v === undefined ? null : Number(v));

/** "Wed, Jan 20, 7:30 PM EST" */
export const fmtTime = (ms) =>
  new Intl.DateTimeFormat('en-US', { timeZone: LEAGUE_TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(ms));

/** "2026-12-20 19:30" (or "2026-12-20T19:30") in league time -> epoch ms. Also accepts epoch ms/seconds and ISO with zone. */
export function parseLeagueTime(input, tz = LEAGUE_TZ) {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number' || /^\d{10,13}$/.test(String(input))) {
    const v = Number(input);
    return v < 1e12 ? v * 1000 : v;
  }
  const str = String(input).trim();
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(str)) {
    const t = Date.parse(str);
    return Number.isNaN(t) ? null : t;
  }
  const m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return null;
  let [, y, mo, d, h, mi, ap] = m;
  h = Number(h);
  if (ap) h = (h % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0);
  const asUtc = Date.UTC(+y, +mo - 1, +d, h, +mi);
  // Find the zone's offset at that moment (two passes handle DST edges).
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(guess))
        .map((p) => [p.type, p.value])
    );
    const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    guess = asUtc - (shown - guess);
  }
  return guess;
}

/** What to tell somebody about an offer that is no longer open. */
export function offerEnded(o) {
  const said = { accepted: 'This was already accepted.', declined: 'This was already declined.', withdrawn: 'The team took this back.', expired: 'This ran out of time.', countered: 'Another time was offered instead.' }[o.status];
  return said ?? `This is no longer open.${o.why ? ` ${o.why}` : ''}`;
}

export function createOffice(db, league, linking, opts = {}) {
  const now = opts.now ?? (() => Date.now());
  const events = new EventEmitter();
  const emit = (name, payload) => {
    try {
      events.emit(name, payload);
    } catch {
      /* listeners must never break a move */
    }
  };

  /**
   * A game is final and its box score is saved. source: 'game' (sent by the arena) or 'post' (read from #league-games).
   * created: false when a known final was sent again or corrected. backfill: true for /import-results.
   */
  function announceFinal(g, { source = 'game', backfill = false } = {}) {
    emit('final', { gameId: g.id, season: Number(g.season), home: g.home, away: g.away, source, created: g.created !== false, backfill });
  }

  const gameOut = (g) =>
    g && {
      id: g.id,
      season: Number(g.season),
      week: n(g.week),
      home: g.home,
      away: g.away,
      status: g.status,
      homeScore: Number(g.home_score),
      awayScore: Number(g.away_score),
      venue: g.venue,
      startsAt: n(g.starts_at),
      primetime: !!g.primetime,
      jerseys: jerseysFor(g),
    };

  // ---------------------------------------------------------------- who may act for a team
  /**
   * actor: { robloxUserId } from the game, or { discordUserId } from Discord, plus staff:true when the caller has
   * already checked league staff rank (Staff panel / Discord role). Returns the team codes this actor manages.
   */
  async function teamsManagedBy(actor = {}) {
    let rid = actor.robloxUserId ? String(actor.robloxUserId) : null;
    if (!rid && actor.discordUserId && linking) {
      const links = await linking.getLinksByDiscord(actor.discordUserId);
      rid = links.find((l) => l.linkType === 'main')?.robloxUserId ?? links[0]?.robloxUserId ?? null;
    }
    if (!rid) return [];
    const { number: season } = await league.currentSeason();
    const coach = await db('roster').where({ season, roblox_user_id: rid }).whereIn('role', ['HC', 'AHC']).whereNull('left_at').select('team');
    const owned = await db('teams').where({ owner_roblox_id: rid, active: true }).select('code');
    return [...new Set([...coach.map((r) => r.team), ...owned.map((r) => r.code)])];
  }

  async function assertCanManage(actor, teamCode) {
    if (actor?.staff) return;
    const teams = await teamsManagedBy(actor);
    if (!teams.includes(teamCode)) throw new LeagueError('forbidden', `Only ${teamCode}'s owner, coaches or league staff can do that.`);
  }

  const byLabel = (actor = {}) => (actor.discordUserId ? `discord:${actor.discordUserId}` : actor.robloxUserId ? `roblox:${actor.robloxUserId}` : 'staff');

  async function setOwner({ team, robloxUserId }) {
    const t = await league.getTeam(team);
    const before = (await db('teams').where({ code: t.code }).first()).owner_roblox_id;
    await db.transaction(async (trx) => {
      await trx('teams').where({ code: t.code }).update({ owner_roblox_id: robloxUserId ? String(robloxUserId) : null });
      // Where rosters carry an owner spot (FBL), it moves with the ownership.
      const { number: season } = await league.currentSeason(trx);
      const spots = await trx('roster').where({ season, team: t.code }).whereNull('left_at');
      const old = spots.find((r) => r.role === 'OWN');
      if (old && old.roblox_user_id !== String(robloxUserId ?? '')) {
        await trx('roster').where({ id: old.id }).update({ role: 'P' });
        const next = robloxUserId && spots.find((r) => r.roblox_user_id === String(robloxUserId));
        if (next) await trx('roster').where({ id: next.id }).update({ role: 'OWN' });
      }
    });
    return { team: t, ownerRobloxId: robloxUserId ? String(robloxUserId) : null, previous: before ? String(before) : null };
  }

  const freeAgency = createFreeAgency({ db, league, assertCanManage, announce: emit, now });

  // ---------------------------------------------------------------- schedule
  const gameId = (season, home, away, at) => `S${season}-${home}-${away}-${Math.floor(at / 60000).toString(36)}`.slice(0, 32);

  async function scheduleGame({ home, away, startsAt, venue, week, agreed = false, primetime = false, actor = {} }) {
    const h = await league.getTeam(home);
    const a = await league.getTeam(away);
    if (h.code === a.code) throw new LeagueError('bad_game', 'Home and away must be different teams.');
    const when = parseLeagueTime(startsAt);
    if (!when) throw new LeagueError('bad_time', 'Give the start time as YYYY-MM-DD HH:MM (league time), e.g. 2026-12-20 19:30.');
    if (!actor.staff) {
      const mine = await teamsManagedBy(actor);
      if (!mine.includes(h.code) && !mine.includes(a.code)) throw new LeagueError('forbidden', 'Only league staff, or an owner or coach of one of the two teams, can schedule this game.');
    }
    const { number: season } = await league.currentSeason();
    const id = gameId(season, h.code, a.code, when);
    if (await db('games').where({ id }).first()) throw new LeagueError('duplicate', 'That game is already on the schedule.');
    const was = await tally(db, season);
    const row = { id, season, week: week ?? null, home: h.code, away: a.code, status: 'scheduled', home_score: 0, away_score: 0, period: null, clock: null, venue: venue ? String(venue).slice(0, 40) : null, starts_at: when, updated_at: now(), primetime: !!primetime };
    await db('games').insert(row);
    const game = gameOut(row);
    const warnings = await worse(season, was);
    emit('schedule', { action: 'added', game, agreed, warnings, by: byLabel(actor) });
    return { ...game, warnings };
  }

  const teamNames = async () => {
    const names = Object.fromEntries((await db('teams').select('code', 'name')).map((t) => [t.code, t.name]));
    return (code) => names[code] ?? code;
  };
  /** What a change just made unfair, in sentences for league staff. A test season doesn't have to be fair. */
  const worse = async (season, was) => (await db('seasons').where({ number: season, is_test: true }).first()) ? [] : unfair(await tally(db, season), { was, name: await teamNames() });

  /** Every team's home, away and primetime games this season, and what isn't fair. Counts hidden weeks: staff only. */
  async function balance() {
    const { number: season } = await league.currentSeason();
    const now = await tally(db, season);
    const name = await teamNames();
    return { teams: [...now.teams].map(([code, t]) => ({ code, name: name(code), ...t })).sort((a, b) => a.name.localeCompare(b.name)), primetime: now.any, problems: unfair(now, { name }) };
  }

  const openGame = async (id) => {
    const g = await db('games').where({ id: String(id ?? '') }).first();
    if (!g) throw new LeagueError('no_game', `No game ${id}.`);
    if (!TO_PLAY.includes(g.status) || (await db('games').where({ schedule_id: g.id }).first())) throw new LeagueError('game_started', 'That game has already been played or is on now.');
    return g;
  };

  const ARENA_DAY_MS = 24 * 3600_000;
  /** A running arena keeps the sides it started with. Staff can go in early, so a server made lately counts as open too. */
  async function arenaIsOpen(g) {
    const early = await db('arena_servers').where({ game_id: g.id }).where('created_at', '>', now() - ARENA_DAY_MS).first();
    const opensAt = Number(g.starts_at) - (await openMinutes(createSettings(db))) * 60_000;
    return !!early || (now() >= opensAt && (g.status !== 'postponed' || now() < Number(g.starts_at) + ARENA_DAY_MS));
  }

  /** Staff: turn home and away around, or make a game primetime or a normal one. */
  async function editGame({ id, swap = false, primetime = null, actor = {} }) {
    if (!actor.staff) throw new LeagueError('forbidden', 'Only league staff can do that.');
    const g = await openGame(id);
    const flag = primetime ?? !!g.primetime;
    if (swap && (await arenaIsOpen(g))) throw new LeagueError('game_started', "That game's arena is already open, and it can't switch sides any more. Switch home and away before the arena opens.");
    if (!swap && flag === !!g.primetime) throw new LeagueError('bad_request', primetime === null ? 'Choose what to change: swap_sides or primetime.' : `That game ${flag ? 'is already' : "isn't"} primetime.`);
    const was = await tally(db, Number(g.season));
    // A chosen jersey stays with its team, and goes when the game is no longer primetime.
    const [home, away] = swap ? [g.away, g.home] : [g.home, g.away];
    let worn = swap ? [g.away_jersey, g.home_jersey] : [g.home_jersey, g.away_jersey];
    // Fine against their white isn't fine against their black: a choice the new sides don't allow goes.
    const next = { home, away, primetime: flag, homeJersey: worn[0], awayJersey: worn[1] };
    if (['home', 'away'].some((side) => whyNot(next, side, next[`${side}Jersey`] ?? 'normal') && flag)) worn = [null, null];
    await db('games').where({ id: g.id }).update({ home, away, primetime: flag, home_jersey: flag ? worn[0] : null, away_jersey: flag ? worn[1] : null, updated_at: now() });
    const game = gameOut(await db('games').where({ id: g.id }).first());
    const warnings = await worse(Number(g.season), was);
    if (g.status !== 'planned') emit('schedule', { action: 'edited', game, swapped: swap, primetime: flag === !!g.primetime ? null : flag, warnings, by: byLabel(actor) });
    return { ...game, warnings };
  }

  /** A team picks what it wears in a primetime game: 'alternate', 'color_rush', or 'normal' to go back. */
  async function chooseJersey({ id, team, jersey, actor = {} }) {
    const g = await openGame(id);
    const code = (await league.getTeam(team)).code;
    if (g.status === 'planned' && !actor.staff) throw new LeagueError('no_game', 'That game is not on the schedule.');
    if (code !== g.home && code !== g.away) throw new LeagueError('bad_game', `${code} don't play in that game.`);
    await assertCanManage(actor, code);
    if (g.status === 'scheduled' && n(g.starts_at) <= now()) throw new LeagueError('game_started', 'That game has started. Jerseys can change until game time.');
    const side = code === g.home ? 'home' : 'away';
    if (jersey !== 'normal' && !SPECIAL.includes(jersey)) throw new LeagueError('bad_request', `Pick ${SPECIAL.map((j) => JERSEYS[j].toLowerCase()).join(', ')} or normal.`);
    const no = whyNot(g, side, jersey, await teamNames());
    if (no) throw new LeagueError('bad_jersey', no);
    // Only if the game is still as it was checked: the other team may have chosen at the same moment.
    const other = side === 'home' ? 'away_jersey' : 'home_jersey';
    const saved = await db('games').where({ id: g.id, home: g.home, primetime: g.primetime, [other]: g[other] ?? null }).update({ [`${side}_jersey`]: jersey === 'normal' ? null : jersey, updated_at: now() });
    if (!saved) throw new LeagueError('bad_request', 'That game just changed. Try again.');
    const game = gameOut(await db('games').where({ id: g.id }).first());
    if (g.status !== 'planned') emit('schedule', { action: 'jersey', game, team: code, by: byLabel(actor) });
    return game;
  }

  /**
   * Put a whole season's games on the schedule in one go: all of them or none. One event for the lot, so Discord gets
   * one post when announce is true and nothing when it isn't. games: [{ home, away, at, week, primetime }]
   * weekly: keep them hidden until each week is released. Nobody but staff hears about them.
   */
  async function scheduleSeason({ games, announce = false, weekly = false, actor = {}, trx: outer = db }) {
    if (!actor.staff) throw new LeagueError('forbidden', 'Only league staff can build a season.');
    const { number: season } = await league.currentSeason(outer);
    // A season built in parts keeps counting its weeks.
    const before = await outer('games').where({ season }).where('starts_at', '<', games[0].at).max({ w: 'week' }).first();
    const offset = Number(before?.w ?? 0);
    const rows = games.map((g) => ({ id: gameId(season, g.home, g.away, g.at), season, week: g.week ? g.week + offset : null, home: g.home, away: g.away, status: weekly ? 'planned' : 'scheduled', home_score: 0, away_score: 0, period: null, clock: null, venue: null, starts_at: g.at, updated_at: now(), primetime: !!g.primetime }));
    await outer.transaction(async (trx) => {
      const taken = await trx('games').where({ season }).select('id');
      const ids = new Set(taken.map((g) => g.id));
      if (rows.some((r) => ids.has(r.id))) throw new LeagueError('duplicate', 'Some of these games are already on the schedule. Build it again.');
      for (let i = 0; i < rows.length; i += 50) await trx('games').insert(rows.slice(i, i + 50));
    });
    const added = rows.map(gameOut);
    return { games: added, tell: () => !weekly && emit('schedule', { action: 'season', games: added, announce, by: byLabel(actor) }) };
  }

  /** Games still hidden, soonest first. */
  async function planned() {
    const { number: season } = await league.currentSeason();
    return (await db('games').where({ season, status: 'planned' }).where(notPlayedYet(db)).orderBy('starts_at')).map(gameOut);
  }

  /** Show a week's games to everyone. One event for the week. Empty when somebody already released it. */
  async function releaseWeek({ week, announce = false, actor = {} }) {
    if (!actor.staff) throw new LeagueError('forbidden', 'Only league staff can release games.');
    const { number: season } = await league.currentSeason();
    const ids = new Set((await db('games').where({ season, week, status: 'planned' }).where(notPlayedYet(db)).update({ status: 'scheduled', updated_at: now() }).returning('id')).map((g) => g.id));
    const games = (await db('games').where({ season, week }).orderBy('starts_at')).filter((g) => ids.has(g.id)).map(gameOut);
    if (games.length) emit('schedule', { action: 'week', week, games, announce, by: byLabel(actor) });
    return games;
  }

  /** Take many unplayed games off at once. Nothing is posted in Discord. Returns the games removed. */
  async function clearGames({ ids, actor = {} }) {
    if (!actor.staff) throw new LeagueError('forbidden', 'Only league staff can clear the schedule.');
    const removed = await db.transaction(async (trx) => {
      const rows = await clearable(ids, trx);
      for (let i = 0; i < rows.length; i += 200) {
        const some = rows.slice(i, i + 200).map((r) => r.id);
        await trx('games').whereIn('id', some).del();
        await dropRequests(some, trx);
      }
      return rows.map(gameOut);
    });
    if (removed.length) emit('schedule', { action: 'cleared', games: removed, by: byLabel(actor) });
    return removed;
  }

  /** Of these games, the ones still ahead and not played. */
  async function clearable(ids, trx = db) {
    const wanted = new Set(ids);
    const { number: season } = await league.currentSeason(trx);
    const rows = await trx('games').where({ season }).whereIn('status', TO_PLAY).where((q) => q.where('starts_at', '>', now()).orWhere({ status: 'postponed' })).where(notPlayedYet(trx)).orderBy('starts_at');
    return rows.filter((r) => wanted.has(r.id));
  }

  async function rescheduleGame({ id, startsAt, venue, actor = {} }) {
    const g = await db('games').where({ id }).first();
    if (!g) throw new LeagueError('no_game', `No game ${id}.`);
    if (!TO_PLAY.includes(g.status)) throw new LeagueError('game_started', 'That game has already started.');
    if (!actor.staff) {
      const mine = await teamsManagedBy(actor);
      if (!mine.includes(g.home) && !mine.includes(g.away)) throw new LeagueError('forbidden', "Only league staff or the two teams' owners and coaches can move this game.");
    }
    const patch = { updated_at: now() };
    if (startsAt !== undefined && startsAt !== null) {
      const when = parseLeagueTime(startsAt);
      if (!when) throw new LeagueError('bad_time', 'Give the start time as YYYY-MM-DD HH:MM (league time).');
      patch.starts_at = when;
      if (g.status === 'postponed') patch.status = 'scheduled';
    }
    if (venue !== undefined) patch.venue = venue ? String(venue).slice(0, 40) : null;
    await db('games').where({ id }).update(patch);
    if (patch.starts_at) await dropRequests([id]);
    const game = gameOut(await db('games').where({ id }).first());
    if (g.status !== 'planned') emit('schedule', { action: 'moved', game, from: n(g.starts_at), by: byLabel(actor) });
    return game;
  }

  /** Requests to move these games no longer make sense: staff settled it. */
  const dropRequests = (ids, trx = db) => trx('offers').where({ kind: 'move', status: 'pending' }).whereIn('game_id', ids).update({ status: 'void', responded_at: now() });

  /** Staff: take a game's time away. It waits for a new one. */
  async function postponeGame({ id, actor = {} }) {
    if (!actor.staff) throw new LeagueError('forbidden', 'Only league staff can do that. Teams ask each other instead.');
    const g = await db('games').where({ id }).first();
    if (!g) throw new LeagueError('no_game', `No game ${id}.`);
    if (g.status === 'planned') throw new LeagueError('not_released', "That game isn't released yet. Move or cancel it instead.");
    if (g.status === 'postponed') throw new LeagueError('duplicate', 'That game is already postponed.');
    if (g.status !== 'scheduled') throw new LeagueError('game_started', 'That game has already started.');
    await dropRequests([id]);
    return setPostponed(g, byLabel(actor));
  }

  async function setPostponed(g, by) {
    await db('games').where({ id: g.id }).update({ status: 'postponed', updated_at: now() });
    const game = gameOut(await db('games').where({ id: g.id }).first());
    emit('schedule', { action: 'postponed', game, by });
    return game;
  }

  async function cancelGame({ id, actor = {} }) {
    const g = await db('games').where({ id }).first();
    if (!g) throw new LeagueError('no_game', `No game ${id}.`);
    if (!TO_PLAY.includes(g.status)) throw new LeagueError('game_started', 'Only games that have not started can be cancelled.');
    if (!actor.staff) {
      const mine = await teamsManagedBy(actor);
      if (!mine.includes(g.home) && !mine.includes(g.away)) throw new LeagueError('forbidden', "Only league staff or the two teams' owners and coaches can cancel this game.");
    }
    const was = await tally(db, Number(g.season));
    await db('games').where({ id }).del();
    await dropRequests([id]);
    const game = gameOut(g);
    const warnings = await worse(Number(g.season), was);
    if (g.status !== 'planned') emit('schedule', { action: 'cancelled', game, warnings, staff: !!actor.staff, by: byLabel(actor) });
    return { ...game, warnings };
  }

  /** Upcoming games (and ones live now), soonest first. team = code to filter. also: 'postponed', or 'planned' for staff only. season = its number to filter. */
  async function upcoming({ team, season, limit = 20, includeLive = true, also = [] } = {}) {
    const q = db('games').whereIn('status', ['scheduled', ...(includeLive ? ['live'] : []), ...also]).where(notPlayedYet(db));
    if (season !== undefined) q.where({ season });
    if (team) {
      const t = await league.getTeam(team);
      q.where((w) => w.where({ home: t.code }).orWhere({ away: t.code }));
    }
    const rows = await q.orderBy('starts_at', 'asc').limit(Math.min(Number(limit) || 20, 1000));
    return rows.map(gameOut);
  }

  async function recentResults({ team, season, limit = 10 } = {}) {
    const q = db('games').where({ status: 'final' });
    if (season !== undefined) q.where({ season });
    if (team) {
      const t = await league.getTeam(team);
      q.where((w) => w.where({ home: t.code }).orWhere({ away: t.code }));
    }
    return (await q.orderBy('starts_at', 'desc').limit(Math.min(Number(limit) || 10, 50))).map(gameOut);
  }

  // ---------------------------------------------------------------- offers (sign / trade / move)
  const parse = (j) => {
    try {
      return j ? JSON.parse(j) : {};
    } catch {
      return {};
    }
  };
  const offerOut = (o) =>
    o && {
      id: String(o.id),
      kind: o.kind,
      fromTeam: o.from_team,
      toTeam: o.to_team ?? null,
      toPlayer: o.to_player ?? null,
      gameId: o.game_id ?? null,
      ...parse(o.payload),
      status: o.status,
      why: o.why ?? null,
      held: !!o.held, // doesn't fit under the star cap right now
      madeBy: o.made_by,
      createdAt: n(o.created_at),
      expiresAt: n(o.expires_at),
      respondedAt: n(o.responded_at),
    };

  async function expireOld() {
    await db('offers').where({ status: 'pending' }).where('expires_at', '<', now()).update({ status: 'expired', responded_at: now() });
  }

  /**
   * After a player moves: a trade with somebody who left ends, and offers that no longer fit under the star cap are marked
   * as on hold (or open again once they fit). Runs after every move, one at a time.
   */
  let sweeping = Promise.resolve();
  function sweepOffers() {
    const run = async () => {
      await expireOld();
      const open = await db('offers').where({ status: 'pending' }).whereIn('kind', ['sign', 'trade']);
      if (open.length) {
        const { number: season, cap } = await league.currentSeason();
        const roster = await db('roster').where({ season }).whereNull('left_at');
        const teamName = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t.name]));
        const starsOf = (rows) => rows.reduce((a, r) => a + Number(r.stars ?? 0), 0);
        const of = (code) => roster.filter((r) => r.team === code);
        for (const o of open) {
          const p = parse(o.payload);
          const end = (why) => db('offers').where({ id: o.id, status: 'pending' }).update({ status: 'void', why: why.slice(0, 120), responded_at: now() });
          let held;
          if (o.kind === 'sign') {
            const spot = roster.find((r) => String(r.roblox_user_id) === o.to_player);
            if (spot) {
              await end(`${p.name} is on the ${teamName[spot.team] ?? spot.team} now.`);
              continue;
            }
            const stays = of(o.from_team).filter((r) => r.role === 'OWN' || !(p.release ?? []).includes(String(r.roblox_user_id)));
            held = starsOf(stays) + Number(p.stars ?? (await league.lastStars(season, p.name)) ?? 0) > cap;
          } else {
            const sides = [[p.give ?? [], p.giveNames, o.from_team], [p.get ?? [], p.getNames, o.to_team]];
            const [out, into] = sides.map(([ids, , code]) => of(code).filter((r) => r.role !== 'OWN' && ids.includes(String(r.roblox_user_id))));
            const gone = sides.flatMap(([ids, names, code], i) => ids.map((id, j) => ({ id, code, name: names?.[j] ?? 'A player', here: [out, into][i].some((r) => String(r.roblox_user_id) === id) }))).find((x) => !x.here);
            if (gone) {
              await end(`${gone.name} can't be traded by the ${teamName[gone.code] ?? gone.code} any more.`);
              continue;
            }
            const change = starsOf(into) - starsOf(out);
            held = starsOf(of(o.from_team)) + change > cap || starsOf(of(o.to_team)) - change > cap;
          }
          if (held !== !!o.held) await db('offers').where({ id: o.id, status: 'pending' }).update({ held });
        }
      }
      emit('offers', {});
    };
    sweeping = sweeping.then(run).catch((err) => console.warn(`[offers] ${err.message}`));
    return sweeping;
  }
  events.on('transaction', () => void sweepOffers());

  /** Remember a Discord message that shows this offer. */
  async function offerSent(id, channelId, messageId) {
    const o = await db('offers').where({ id: Number(id) }).first();
    const list = o?.messages ? JSON.parse(o.messages) : [];
    if (o) await db('offers').where({ id: o.id }).update({ messages: JSON.stringify([...list, [channelId, messageId]]) });
  }
  const sentOffers = async () => (await db('offers').whereNotNull('messages').orderBy('id')).map((o) => ({ ...offerOut(o), messages: JSON.parse(o.messages) }));
  const forgetSent = (id) => db('offers').where({ id: Number(id) }).whereNot({ status: 'pending' }).update({ messages: null });

  /** Keeps one team from flooding the others with requests. */
  async function assertRoom(teamCode) {
    await expireOld();
    const c = await db('offers').where({ from_team: teamCode, status: 'pending' }).whereNot({ kind: 'sign' }).count({ c: '*' }).first();
    if (Number(c?.c ?? 0) >= MAX_OPEN_REQUESTS) throw new LeagueError('duplicate', `Your team already has ${MAX_OPEN_REQUESTS} requests waiting. Withdraw one first.`);
  }

  /** Everyone who runs a team: its owner, then its coaches (Roblox user IDs). */
  async function managersOf(teamCode) {
    const { number: season } = await league.currentSeason();
    const t = await db('teams').where({ code: teamCode }).first();
    const coaches = await db('roster').where({ season, team: teamCode }).whereIn('role', ['HC', 'AHC']).whereNull('left_at').whereNotNull('roblox_user_id');
    return [...new Set([t?.owner_roblox_id, ...coaches.map((c) => c.roblox_user_id)].filter(Boolean).map(String))];
  }

  /** Discord user IDs to tell about an offer: whoever can answer it. */
  async function answerersOf(offer) {
    if (!linking) return [];
    const rids = offer.kind === 'sign' ? [offer.toPlayer] : offer.toTeam ? await managersOf(offer.toTeam) : [];
    const links = await Promise.all(rids.map((id) => linking.getLinkByRoblox(id)));
    return [...new Set(links.filter(Boolean).map((l) => l.discordUserId))];
  }

  /** The Discord user who sent an offer, if known. */
  async function makerOf(offer) {
    const [where, id] = String(offer.madeBy ?? '').split(':');
    if (where === 'discord') return id;
    if (where === 'roblox' && linking) return (await linking.getLinkByRoblox(id))?.discordUserId ?? null;
    return null;
  }

  async function insertOffer(row) {
    const full = { status: 'pending', created_at: now(), expires_at: now() + OFFER_TTL_MS, ...row, payload: JSON.stringify(row.payload ?? {}) };
    const [id] = await db('offers').insert(full).returning('id');
    return offerOut({ id: typeof id === 'object' ? id.id : id, ...full });
  }

  async function nameOf(rid) {
    const link = linking ? await linking.getLinkByRoblox(String(rid)) : null;
    if (link) return link.robloxUsername;
    const r = await db('roster').where({ roblox_user_id: String(rid) }).orderBy('joined_at', 'desc').first();
    return r?.player_name ?? null;
  }

  /**
   * A team offers a free agent a spot. The player answers. An offer that would put the team over the cap has to name who
   * it releases: `release`, Roblox IDs from its own roster. That happens when the player signs, if it's still needed.
   */
  async function offerSign({ team, robloxUserId, stars, role = 'P', release = [], actor = {} }) {
    const t = await league.getTeam(team);
    await assertCanManage(actor, t.code);
    const rid = String(robloxUserId ?? '');
    if (!rid) throw new LeagueError('bad_player', 'Pick a player.');
    const link = linking ? await linking.getLinkByRoblox(rid) : null;
    if (!link) throw new LeagueError('not_linked', "That player hasn't linked their Discord yet, so they can't be signed.");
    if (link.linkType === 'alt') throw new LeagueError('alt_account', "That's an alt account. Offer the player's main account instead.");
    const { number: season } = await league.currentSeason();
    const onTeam = await league.teamOf(link);
    if (onTeam) throw new LeagueError('on_team', `${link.robloxUsername} is already on ${onTeam.code}.`);
    const owns = await db('teams').where({ owner_roblox_id: rid, active: true }).whereNot({ code: t.code }).first();
    if (owns) throw new LeagueError('on_team', `${link.robloxUsername} owns the ${owns.name}, so other teams can't sign them.`);
    await freeAgency.assertCanSign(rid, link.robloxUsername);
    await expireOld();
    if (await db('offers').where({ kind: 'sign', to_player: rid, from_team: t.code, status: 'pending' }).first()) {
      throw new LeagueError('duplicate', `${t.name} already has an offer out to ${link.robloxUsername}.`);
    }
    role = String(role || 'P').toUpperCase();
    if (!['P', 'HC', 'AHC'].includes(role)) throw new LeagueError('bad_role', 'Role must be P, HC or AHC.');
    // Say so now if it can't fit, not when the player presses Accept.
    const known = stars ?? (await league.lastStars(season, link.robloxUsername));
    const { cap, used, roster } = await league.teamSummary(t.code);
    const out = [...new Set((Array.isArray(release) ? release : []).map(String))].map((id) => {
      const r = roster.find((x) => String(x.robloxUserId) === id);
      if (!r) throw new LeagueError('not_on_team', `The player you picked to release isn't on the ${t.name} any more.`);
      if (r.role === 'OWN') throw new LeagueError('bad_player', `${r.name} owns the team, so they can't be released.`);
      return r;
    });
    const after = used - out.reduce((a, r) => a + (r.stars ?? 0), 0) + Number(known ?? 0);
    if (known !== null && after > cap) throw new LeagueError('over_cap', `${t.name} would be at ${after}★${out.length ? ` even after releasing ${out.map((r) => r.name).join(' and ')}` : ''}, over the ${cap}★ cap${out.length ? '. Release more stars' : ` (you're at ${used}★ now). Pick who to release to make room`}.`);
    const leaving = out.length ? { release: out.map((r) => String(r.robloxUserId)), releaseNames: out.map((r) => r.name) } : {};
    const offer = await insertOffer({ season, kind: 'sign', from_team: t.code, to_player: rid, made_by: byLabel(actor), payload: { name: link.robloxUsername, stars: stars ?? null, rating: known, role, ...leaving } });
    emit('offer', { action: 'made', offer, team: t, discordUserId: link.discordUserId });
    return offer;
  }

  /** A team proposes a swap: it gives `give` (its players) and gets `get` (the other team's players). */
  async function offerTrade({ team, toTeam, give = [], get = [], actor = {} }) {
    const from = await league.getTeam(team);
    const to = await league.getTeam(toTeam);
    if (from.code === to.code) throw new LeagueError('bad_trade', 'Pick another team to trade with.');
    await assertCanManage(actor, from.code);
    give = [...new Set(give.map(String))];
    get = [...new Set(get.map(String))];
    if (give.length + get.length === 0) throw new LeagueError('bad_trade', 'Pick at least one player.');
    const { number: season } = await league.currentSeason();
    const check = async (ids, code) => {
      for (const id of ids) {
        const r = await db('roster').where({ season, roblox_user_id: id, team: code }).whereNull('left_at').first();
        if (!r) throw new LeagueError('not_on_team', `A player in this trade isn't on ${code} any more.`);
        if (r.role === 'OWN' || (await db('teams').where({ code, owner_roblox_id: id }).first())) throw new LeagueError('bad_trade', `${r.player_name} owns ${code}, so they can't be traded.`);
      }
    };
    await check(give, from.code);
    await check(get, to.code);
    // Say so now if it can't fit, not when the other team presses Accept.
    const [mine, theirs] = [await league.teamSummary(from.code), await league.teamSummary(to.code)];
    const sum = (roster, ids) => roster.filter((r) => ids.includes(String(r.robloxUserId))).reduce((a, r) => a + (r.stars ?? 0), 0);
    const [out, into] = [sum(mine.roster, give), sum(theirs.roster, get)];
    for (const [t, total] of [[mine, mine.used - out + into], [theirs, theirs.used - into + out]]) {
      if (total > t.cap) throw new LeagueError('over_cap', `${t.team.name} would be at ${total}★ after this trade, over the ${t.cap}★ cap.`);
    }
    await assertRoom(from.code);
    for (const o of await db('offers').where({ kind: 'trade', from_team: from.code, to_team: to.code, status: 'pending' })) {
      const p = parse(o.payload);
      const same = (a, b) => a.length === (b ?? []).length && a.every((x) => b.includes(x));
      if (same(give, p.give) && same(get, p.get)) throw new LeagueError('duplicate', `You already sent ${to.name} that offer.`);
    }
    const names = async (ids) => Promise.all(ids.map(nameOf));
    const offer = await insertOffer({ season, kind: 'trade', from_team: from.code, to_team: to.code, made_by: byLabel(actor), payload: { give, get, giveNames: await names(give), getNames: await names(get) } });
    emit('offer', { action: 'made', offer, team: from });
    return offer;
  }

  const SOON_MS = 30 * 60_000;
  /** A time two teams could play: in the next four months, and neither has another game around then. */
  async function goodTime(at, teams, { except = null } = {}) {
    const when = parseLeagueTime(at);
    if (!when) throw new LeagueError('bad_time', 'Give the time as YYYY-MM-DD HH:MM in Eastern time, e.g. 2027-01-20 19:30.');
    if (when < now()) throw new LeagueError('bad_time', 'Pick a time in the future.');
    if (when > now() + 120 * 24 * 3600 * 1000) throw new LeagueError('bad_time', 'Pick a time in the next four months.');
    // Unreleased games count, and the message doesn't say so: it must not give away a later week.
    const near = await db('games').whereIn('status', ['scheduled', 'planned', 'live']).whereBetween('starts_at', [when - SOON_MS + 1, when + SOON_MS - 1]).where((q) => q.whereIn('home', teams).orWhereIn('away', teams)).where(notPlayedYet(db));
    if (near.some((g) => g.id !== except)) throw new LeagueError('bad_time', "One of the two teams can't play at that time. Pick another.");
    return when;
  }

  /** Move requests end when the new time passes, and for a game still ahead, when it starts. */
  const moveExpiry = (g, at) => Math.min(now() + OFFER_TTL_MS, at ?? Infinity, g.status === 'scheduled' && n(g.starts_at) > now() ? n(g.starts_at) : Infinity);

  /**
   * A team asks to move one of its games to a new time, or to postpone it until they agree on one. The other team
   * accepts, declines or offers another time (counterOffer), as many rounds as they need.
   */
  async function offerMove({ gameId, at, postpone = false, team, actor = {} }) {
    const g = await db('games').where({ id: String(gameId) }).first();
    if (!g || g.status === 'planned') throw new LeagueError('no_game', 'That game is not on the schedule.');
    if (!TO_PLAY.includes(g.status) || (await db('games').where({ schedule_id: g.id }).first())) throw new LeagueError('game_started', 'That game has already been played or is on now.');
    let from = team ? (await league.getTeam(team)).code : null;
    if (!from) {
      const mine = await teamsManagedBy(actor);
      from = mine.includes(g.home) ? g.home : mine.includes(g.away) ? g.away : null;
    }
    if (!from || (from !== g.home && from !== g.away)) throw new LeagueError('forbidden', "Only the two teams' owners and coaches can ask to move this game.");
    await assertCanManage(actor, from);
    if (postpone && g.status === 'postponed') throw new LeagueError('duplicate', 'That game is already postponed. Offer a new time instead.');
    await expireOld();
    const open = await db('offers').where({ kind: 'move', game_id: g.id, status: 'pending' }).first();
    // Both had the same idea: theirs came first, so this one answers it with another time.
    if (open && open.from_team !== from) return counterOffer({ id: open.id, at, postpone, actor });
    if (open) throw new LeagueError('duplicate', 'You already asked to move this game. Take that request back first to send another.');
    const when = postpone ? null : await goodTime(at, [g.home, g.away], { except: g.id });
    if (when && when === n(g.starts_at) && g.status === 'scheduled') throw new LeagueError('bad_time', "That's when the game already is. Pick a new time.");
    const to = from === g.home ? g.away : g.home;
    const offer = await insertOffer({ season: Number(g.season), kind: 'move', from_team: from, to_team: to, game_id: g.id, made_by: byLabel(actor), payload: { at: when, ...(postpone ? { postpone: true } : {}), was: g.status === 'postponed' ? null : n(g.starts_at) }, expires_at: moveExpiry(g, when) });
    emit('offer', { action: 'made', offer });
    return offer;
  }

  /** Answer a move or game request with a different time. The request turns around: now the other team answers. */
  async function counterOffer({ id, at, postpone = false, actor = {} }) {
    const o = await pendingOffer(id);
    if (!['move', 'game'].includes(o.kind)) throw new LeagueError('bad_request', 'You can only offer another time for a game.');
    if (!(await canAnswer(o, actor))) throw new LeagueError('forbidden', "That request isn't yours to answer.");
    const p = parse(o.payload);
    const g = o.kind === 'move' ? await db('games').where({ id: o.game_id }).first() : null;
    if (o.kind === 'move' && (!g || !['scheduled', 'postponed'].includes(g.status))) throw new LeagueError('game_started', 'That game is no longer on the schedule.');
    if (postpone && (o.kind === 'game' || p.postpone || g.status === 'postponed')) throw new LeagueError('bad_request', 'Offer a time instead.');
    const when = postpone ? null : await goodTime(at, [o.from_team, o.to_team], { except: g?.id });
    if (when && when === p.at) throw new LeagueError('bad_time', "That's the time they asked for. Accept it instead.");
    if (when && g?.status === 'scheduled' && when === n(g.starts_at)) throw new LeagueError('bad_time', "That's when the game already is. Decline to keep it there.");
    await closeOffer(o.id, 'countered');
    const payload = { ...p, at: when, instead: p.at ?? null, postpone: postpone || undefined, ...(o.kind === 'game' ? { home: p.home ?? o.from_team } : {}) };
    const offer = await insertOffer({ season: Number(o.season), kind: o.kind, from_team: o.to_team, to_team: o.from_team, game_id: o.game_id, made_by: byLabel(actor), payload, expires_at: g ? moveExpiry(g, when) : Math.min(now() + OFFER_TTL_MS, when) });
    emit('offer', { action: 'made', offer, counter: true });
    return offer;
  }

  /** A team proposes a game. It goes on the schedule when the other team accepts. */
  async function offerGame({ team, toTeam, at, venue, actor = {} }) {
    const from = await league.getTeam(team);
    const to = await league.getTeam(toTeam);
    if (from.code === to.code) throw new LeagueError('bad_game', 'Pick another team to play.');
    await assertCanManage(actor, from.code);
    const when = await goodTime(at, [from.code, to.code]);
    await assertRoom(from.code);
    for (const o of await db('offers').where({ kind: 'game', from_team: from.code, to_team: to.code, status: 'pending' })) {
      if (parse(o.payload).at === when) throw new LeagueError('duplicate', `You already asked ${to.name} for a game at that time.`);
    }
    const { number: season } = await league.currentSeason();
    const offer = await insertOffer({ season, kind: 'game', from_team: from.code, to_team: to.code, made_by: byLabel(actor), payload: { at: when, venue: venue ? String(venue).trim().slice(0, 40) || null : null }, expires_at: Math.min(now() + OFFER_TTL_MS, when) });
    emit('offer', { action: 'made', offer, team: from });
    return offer;
  }

  /** An owner asks to rename the team or change its colors or logo. League staff answer, because it shows everywhere. */
  async function offerBrand({ team, name, primary, secondary, logo, picture, actor = {} }) {
    const t = await league.getTeam(team);
    await assertCanManage(actor, t.code);
    const patch = await league.teamPatch({ team: t, name, primary, secondary, logo, picture });
    await expireOld();
    if (await db('offers').where({ kind: 'brand', from_team: t.code, status: 'pending' }).first()) throw new LeagueError('duplicate', 'Your last team change is still waiting for league staff. Withdraw it first to send another.');
    const { number: season } = await league.currentSeason();
    const payload = { name: patch.name ?? null, primary: patch.primary_color ?? null, secondary: patch.secondary_color ?? null, logo: picture ? null : patch.logo_asset_id ?? null, picture: patch.logo_picture_id ?? undefined };
    const offer = await insertOffer({ season, kind: 'brand', from_team: t.code, made_by: byLabel(actor), payload, expires_at: now() + 14 * 24 * 3600 * 1000 });
    emit('offer', { action: 'made', offer, team: t });
    return offer;
  }

  async function pendingOffer(id) {
    await expireOld();
    const o = await db('offers').where({ id: Number(id) }).first();
    if (!o) throw new LeagueError('no_offer', 'That offer no longer exists.');
    if (o.status !== 'pending') throw new LeagueError('offer_closed', offerEnded(offerOut(o)));
    return o;
  }

  async function canAnswer(o, actor = {}) {
    if (o.kind === 'sign') return !!actor.robloxUserId && String(actor.robloxUserId) === o.to_player;
    if (o.kind === 'brand') return !!actor.staff;
    if (actor.staff && ['move', 'game'].includes(o.kind)) return true;
    return (await teamsManagedBy(actor)).includes(o.to_team);
  }

  /** Close a pending offer. Only one answer can: an owner and a coach may press different buttons at the same moment. */
  async function closeOffer(id, status) {
    const closed = await db('offers').where({ id, status: 'pending' }).update({ status, responded_at: now() });
    if (!closed) throw new LeagueError('offer_closed', 'That request was just answered.');
  }

  async function answerOffer({ id, accept, actor = {} }) {
    const o = await pendingOffer(id);
    if (!(await canAnswer(o, actor))) throw new LeagueError('forbidden', "That offer isn't yours to answer.");
    if (!accept) {
      await closeOffer(o.id, 'declined');
      const offer = offerOut(await db('offers').where({ id: o.id }).first());
      emit('offer', { action: 'declined', offer });
      return { offer, message: 'Offer declined.' };
    }
    if (['move', 'game'].includes(o.kind)) {
      await closeOffer(o.id, 'accepted');
      try {
        return await carryOut(o);
      } catch (e) {
        await db('offers').where({ id: o.id, status: 'accepted' }).update({ status: 'pending', responded_at: null });
        throw e;
      }
    }
    return carryOut(o);
  }

  /** Do what an accepted offer says. */
  async function carryOut(o) {
    const p = parse(o.payload);
    let message;
    // Before anybody hears about the move: what follows it must not take this offer for an old one.
    const settled = () => db('offers').where({ id: o.id }).update({ status: 'accepted', why: null, responded_at: now() });
    const gone = async () => {
      await db('offers').where({ id: o.id, status: 'pending' }).update({ status: 'void', why: 'A player in this trade has already moved.', responded_at: now() });
      emit('offers', {});
      throw new LeagueError('not_on_team', 'A player in this trade has already moved, so it can no longer go through.');
    };
    if (o.kind === 'sign') {
      await freeAgency.assertCanSign(o.to_player, p.name);
      const result = await league.sign({ player: p.name, robloxUserId: o.to_player, team: o.from_team, stars: p.stars, role: p.role, allowUnrated: true, release: p.release, by: `offer:${o.id}` }).catch(async (err) => {
        if (err.code !== 'over_cap') throw err;
        // The team's stars changed since the offer. The team hears about it once, and the player isn't told the details.
        if (!p.told) {
          await db('offers').where({ id: o.id }).update({ payload: JSON.stringify({ ...p, told: true }) });
          emit('offer', { action: 'no_room', offer: offerOut(o), why: err.message });
        }
        throw new LeagueError('over_cap', `${(await league.getTeam(o.from_team)).name} don't have room under the star cap right now. They've been told, and the offer stays open until it runs out.`);
      });
      await settled();
      for (const r of result.released) emit('transaction', { kind: 'release', result: r, robloxUserId: r.robloxUserId, player: r.transaction.player, via: 'offer' });
      emit('transaction', { kind: 'sign', result, robloxUserId: o.to_player, player: p.name, via: 'offer' });
      message = `You signed with ${result.team.name}!`;
    } else if (o.kind === 'trade') {
      const { number: season } = await league.currentSeason();
      const moves = [];
      for (const id of p.give ?? []) {
        const r = await db('roster').where({ season, roblox_user_id: id, team: o.from_team }).whereNull('left_at').first();
        if (!r || r.role === 'OWN') await gone();
        moves.push({ player: r.player_name, to: o.to_team });
      }
      for (const id of p.get ?? []) {
        const r = await db('roster').where({ season, roblox_user_id: id, team: o.to_team }).whereNull('left_at').first();
        if (!r || r.role === 'OWN') await gone();
        moves.push({ player: r.player_name, to: o.from_team });
      }
      const result = await league.trade({ moves, by: `offer:${o.id}` });
      await settled();
      emit('transaction', { kind: 'trade', result, via: 'offer' });
      message = 'Trade accepted.';
    } else if (o.kind === 'move') {
      const g = await db('games').where({ id: o.game_id }).first();
      if (!g || !['scheduled', 'postponed'].includes(g.status)) throw new LeagueError('game_started', 'That game is no longer on the schedule.');
      if (!p.postpone) await goodTime(p.at, [g.home, g.away], { except: g.id });
      if (p.postpone) await setPostponed(g, `offer:${o.id}`);
      else await db('games').where({ id: g.id }).update({ starts_at: p.at, status: 'scheduled', updated_at: now() });
      if (!p.postpone) emit('schedule', { action: 'moved', game: gameOut(await db('games').where({ id: g.id }).first()), from: n(g.starts_at), by: `offer:${o.id}` });
      message = p.postpone ? 'Game postponed. Either team can offer a new time.' : `Game moved to ${fmtTime(p.at)}.`;
    } else if (o.kind === 'game') {
      await goodTime(p.at, [o.from_team, o.to_team]);
      // The team that is short of home games plays at home. When it's even, the one that asked first does.
      const first = p.home ?? o.from_team;
      const other = first === o.from_team ? o.to_team : o.from_team;
      const { teams: so } = await tally(db, (await league.currentSeason()).number);
      const ahead = (t) => (so.get(t)?.home ?? 0) - (so.get(t)?.away ?? 0);
      const home = ahead(other) < ahead(first) ? other : first;
      const game = await scheduleGame({ home, away: home === o.from_team ? o.to_team : o.from_team, startsAt: p.at, venue: p.venue, agreed: true, actor: { staff: true } });
      const name = async (code) => (await league.getTeam(code)).name;
      message = `Game on: ${await name(game.away)} at ${await name(game.home)}, ${fmtTime(game.startsAt)}.`;
    } else if (o.kind === 'brand') {
      const result = await league.editTeam({ team: o.from_team, name: p.name, primary: p.primary, secondary: p.secondary, logo: p.logo, picture: p.picture });
      emit('brand', { ...result, via: 'offer' });
      message = `${result.after.name} is updated.`;
    }
    await settled();
    const offer = offerOut(await db('offers').where({ id: o.id }).first());
    emit('offer', { action: 'accepted', offer });
    return { offer, message };
  }

  async function withdrawOffer({ id, actor = {} }) {
    const o = await pendingOffer(id);
    await assertCanManage(actor, o.from_team);
    await closeOffer(o.id, 'withdrawn');
    const offer = offerOut(await db('offers').where({ id: o.id }).first());
    emit('offer', { action: 'withdrawn', offer });
    return offer;
  }

  /** Offers this actor sent (for a team they manage) or can answer. */
  async function offersFor(actor = {}) {
    await expireOld();
    const rows = await db('offers').where({ status: 'pending' }).orderBy('created_at', 'desc').limit(100);
    const mine = actor.robloxUserId || actor.discordUserId ? await teamsManagedBy(actor) : [];
    const out = [];
    for (const o of rows) {
      const answer = await canAnswer(o, actor);
      if (answer || mine.includes(o.from_team) || actor.staff) out.push({ ...offerOut(o), canAnswer: answer, canWithdraw: mine.includes(o.from_team) });
    }
    return out;
  }

  /** Release from the game (owner/coach/staff). Same as /release in Discord. */
  async function releasePlayer({ robloxUserId, actor = {} }) {
    const { number: season } = await league.currentSeason();
    const spot = await db('roster').where({ season, roblox_user_id: String(robloxUserId) }).whereNull('left_at').first();
    if (!spot) throw new LeagueError('not_on_team', "That player isn't on a team.");
    await assertCanManage(actor, spot.team);
    if (spot.role === 'OWN' && !actor.staff) throw new LeagueError('forbidden', `${spot.player_name} owns the team. Ask league staff to change the owner.`);
    const result = await league.release({ player: spot.player_name, by: byLabel(actor) });
    emit('transaction', { kind: 'release', result, robloxUserId: String(robloxUserId), player: spot.player_name, via: 'game' });
    return result;
  }

  // ---------------------------------------------------------------- read models for the hub / game
  async function playerCard(robloxUserId) {
    const rid = String(robloxUserId);
    const link = linking ? await linking.getLinkByRoblox(rid) : null;
    const { number: season } = await league.currentSeason();
    const spot = await db('roster').where({ season, roblox_user_id: rid }).whereNull('left_at').first();
    const manages = await teamsManagedBy({ robloxUserId: rid });
    return {
      robloxUserId: rid,
      linked: !!link,
      discordUsername: link?.discordUsername ?? null,
      linkType: link?.linkType ?? null,
      team: spot ? spot.team : null,
      role: spot ? spot.role : null,
      stars: spot ? n(spot.stars) : null,
      freeAgent: !spot && link?.linkType !== 'alt' && !!link,
      manages,
      offers: await offersFor({ robloxUserId: rid }),
    };
  }

  async function teamsWithRosters() {
    const { number: season, cap } = await league.currentSeason();
    const teams = await league.listTeams();
    const roster = await league.activeRoster(season);
    const owners = Object.fromEntries((await db('teams').select('code', 'owner_roblox_id')).map((r) => [r.code, r.owner_roblox_id]));
    return {
      season,
      cap,
      teams: teams.map((t) => {
        const players = roster.filter((r) => r.team === t.code);
        return { ...t, ownerRobloxId: owners[t.code] ?? null, capUsed: players.reduce((a, r) => a + (r.stars ?? 0), 0), roster: players };
      }),
    };
  }

  /** Who a team can offer a contract. Somebody who owns a team isn't one of them, except to themself (viewer), to join their own roster. */
  async function freeAgents({ viewer = null } = {}) {
    const { number: season } = await league.currentSeason();
    const spots = await db('roster').where({ season }).whereNull('left_at').select('roblox_user_id', 'player_key');
    const onTeams = new Set(spots.map((r) => r.roblox_user_id).filter(Boolean));
    const byName = new Set(spots.filter((r) => !r.roblox_user_id).map((r) => r.player_key)); // signed before anybody knew their ID
    for (const t of await db('teams').where({ active: true }).whereNotNull('owner_roblox_id')) if (String(t.owner_roblox_id) !== String(viewer ?? '')) onTeams.add(String(t.owner_roblox_id));
    const mains = await db('account_links').where({ link_type: 'main' }).select('roblox_user_id', 'roblox_username', 'linked_at');
    const free = mains.filter((m) => !onTeams.has(String(m.roblox_user_id)) && !byName.has(String(m.roblox_username).trim().toLowerCase())).map((m) => ({ robloxUserId: String(m.roblox_user_id), name: m.roblox_username, linkedAt: n(m.linked_at) }));
    return freeAgency.signable(free); // without people on waivers
  }

  async function recentTransactions(limit = 20) {
    const { number: season } = await league.currentSeason();
    const rows = await db('transactions').where({ season }).orderBy('created_at', 'desc').limit(Math.min(Number(limit) || 20, 100));
    return rows.map((t) => ({ id: Number(t.id), type: t.type, player: t.player, from: t.from_team, to: t.to_team, role: t.role, stars: n(t.stars), note: t.note, at: n(t.created_at) }));
  }

  return {
    events,
    freeAgency,
    announce: emit,
    announceFinal,
    assertCanManage,
    teamsManagedBy,
    setOwner,
    scheduleGame,
    editGame,
    chooseJersey,
    balance,
    scheduleSeason,
    clearGames,
    planned,
    releaseWeek,
    postponeGame,
    counterOffer,
    clearable,
    rescheduleGame,
    cancelGame,
    upcoming,
    recentResults,
    offerSign,
    offerTrade,
    offerMove,
    offerGame,
    offerBrand,
    managersOf,
    answerersOf,
    makerOf,
    answerOffer,
    withdrawOffer, sweepOffers, offerSent, sentOffers, forgetSent,
    offersFor,
    nameOf,
    releasePlayer,
    playerCard,
    teamsWithRosters,
    freeAgents,
    recentTransactions,
  };
}
