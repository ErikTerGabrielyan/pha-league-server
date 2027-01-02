// Fantasy flickball. Two kinds of league:
//   season    draft, then a matchup a week against one other manager, a table, and a top-four finish
//   playoffs  drafted from the playoff teams only; the most points over the whole playoffs wins
// Every manager has 3 fielders who count, 1 on the bench and one team's goalkeeping. A player belongs to one manager
// in the league. The draft needs no timer: whoever looks next, or the minute tick, first catches up on turns that ran out.
import crypto from 'node:crypto';
import { LeagueError } from '../league.js';
import { linesOf } from './book.js';
import { blendAdp, createScout, practiceAdp } from './scout.js';
import { BENCH, FIELD, PICK_SECONDS, POINTS, REWARD_MIN_MANAGERS, ROUNDS, SIZES, onTheClock, rounds, weekName, weekOf, weekStart } from './rules.js';

// League names come from these lists, so nobody can type something that Roblox would have to filter.
export const NAME_A = ['Golden', 'Midnight', 'Flying', 'Frozen', 'Electric', 'Iron', 'Neon', 'Royal', 'Savage', 'Turbo', 'Silent', 'Cosmic'];
export const NAME_B = ['Flickers', 'Keepers', 'Strikers', 'Snipers', 'Wizards', 'Comets', 'Titans', 'Vipers', 'Rockets', 'Wolves', 'Legends', 'Bandits'];
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MOVES_A_WEEK = 2; // free agents a manager can add
const PRIOR_GAMES = 3; // how many games past seasons and the star rating are worth in a player's projection

const round1 = (x) => Math.round(x * 10) / 10;
const sum = (list, fn) => round1(list.reduce((s, x) => s + fn(x), 0));
const json = (v, d) => (v ? JSON.parse(v) : d);
const fail = (code, message) => { throw new LeagueError(code, message); };

export function createFantasy({ db, league, setup, book, stats = null, random = Math.random, now = () => Date.now() }) {
  const scout = createScout({ stats, now });
  const code = () => Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
  const row = (l) => l && {
    id: Number(l.id), code: l.code, season: Number(l.season), stage: l.stage, name: l.name, ownerId: l.owner_id, size: Number(l.size), open: !!l.open,
    pickSeconds: Number(l.pick_seconds), status: l.status, draftAt: l.draft_at === null ? null : Number(l.draft_at), order: json(l.draft_order, []),
    turnAt: l.turn_at === null ? null : Number(l.turn_at), startWeek: l.start_week === null ? null : Number(l.start_week), endWeek: l.end_week === null ? null : Number(l.end_week),
  };
  const asset = (r) => ({ user: r.roblox_user_id, kind: r.kind, ref: r.ref, name: r.name, via: r.via, overall: r.overall === null ? null : Number(r.overall), from: Number(r.from_at), to: r.to_at === null ? null : Number(r.to_at) });

  async function find(id, q = db) {
    const l = row(await q('play_leagues').where({ id: Number(id) || 0 }).first());
    if (!l) fail('no_league', "That fantasy league doesn't exist.");
    return l;
  }
  const managers = (id, q = db) => q('play_managers').where({ league_id: id }).orderBy('joined_at').orderBy('roblox_user_id');
  const owned = async (id, q = db) => (await q('play_roster').where({ league_id: id }).orderBy('id')).map(asset);
  const mine = async (user, stage, season) => {
    const m = await db('play_managers').where({ roblox_user_id: user, stage, season }).first();
    return m ? find(m.league_id) : null;
  };
  /** One change to a league at a time. */
  const change = (id, fn) => db.transaction(async (trx) => {
    await trx('play_leagues').where({ id }).forUpdate().first();
    return fn(trx, await find(id, trx));
  });

  // ---------------------------------------------------------------- who can be picked
  /** Everyone on a league team, and each team's goalkeeping, best first. */
  async function pool(stage, b) {
    const s = await setup();
    const teams = (await league.listTeams()).filter((t) => stage !== 'playoffs' || !s.playoffTeams?.length || s.playoffTeams.includes(t.code));
    const codes = new Set(teams.map((t) => t.code));
    const out = new Map();
    const project = (a, prior) => {
      const mineLines = linesOf(b.lines, a);
      const total = mineLines.reduce((x, l) => x + l.points, 0);
      return { ...a, games: mineLines.length, average: mineLines.length ? round1(total / mineLines.length) : null, projected: round1((prior * PRIOR_GAMES + total) / (PRIOR_GAMES + mineLines.length)) };
    };
    const people = new Map();
    for (const r of await league.activeRoster(s.season)) {
      if (!codes.has(r.team)) continue;
      const ref = r.robloxUserId ? String(r.robloxUserId) : `n:${r.name.toLowerCase()}`;
      if (!people.has(ref)) people.set(ref, { kind: 'F', ref, name: r.name, team: r.team, stars: r.stars });
    }
    const past = await scout.pages([...people.values()]);
    for (const p of people.values()) out.set(p.ref, project(p, scout.prior(p, past)));
    for (const t of teams) out.set(`t:${t.code}`, project({ kind: 'GK', ref: `t:${t.code}`, name: `${t.name} goalkeeping`, team: t.code, stars: null }, scout.unitPrior([...people.values()].filter((p) => p.team === t.code), past)));
    return [...out.values()].sort((x, y) => y.projected - x.projected || (x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1));
  }

  let practised = null; // the last practice drafts: they only change when the players or their projections do
  /** The draft room's table: past seasons, awards and ADP of everyone who can be picked. */
  async function players(user, stage, b) {
    if (!['season', 'playoffs'].includes(stage)) fail('bad_request', 'Pick a season league or a playoffs league.');
    const s = await setup();
    const l = user ? await mine(user, stage, s.season) : null;
    const list = await pool(stage, b);
    const most = await sizes(s);
    const size = l ? l.order.length || l.size : (stage === 'playoffs' && most.playoffs) || most.max;
    const key = JSON.stringify([size, list.map((p) => [p.ref, p.projected])]);
    if (practised?.key !== key) practised = { key, adp: practiceAdp(list, size) };
    const practice = practised.adp;
    const drafts = new Map();
    const made = await db('play_roster as r').join('play_leagues as l', 'l.id', 'r.league_id').where({ 'l.season': s.season, 'l.stage': stage, 'l.status': 'active', 'r.via': 'draft' }).select('r.league_id', 'r.ref', 'r.overall');
    for (const r of made) {
      if (!drafts.has(r.league_id)) drafts.set(r.league_id, Object.assign(new Map(), { picks: 0 }));
      const d = drafts.get(r.league_id);
      d.set(r.ref, Number(r.overall));
      d.picks++;
    }
    const adp = blendAdp(practice, [...drafts.values()]);
    const field = list.filter((p) => p.kind === 'F');
    const past = await scout.pages(field);
    const rank = new Map([...adp].sort((x, y) => x[1] - y[1]).map(([ref], i) => [ref, i + 1]));
    return {
      drafts: drafts.size, managers: size,
      players: list.map((p) => ({ ...scout.line(p, field.filter((x) => x.team === p.team), past), kind: p.kind, name: p.name, team: p.team, stars: p.stars, projected: p.projected, games: p.games, average: p.average, adp: adp.get(p.ref), rank: rank.get(p.ref) })).sort((x, y) => x.rank - y.rank),
    };
  }

  /** Every team with a game under way or over this week: its players can't be moved until Monday. */
  const lockedTeams = (b, week) => new Set(b.games.filter((g) => g.week === week && g.started).flatMap((g) => [g.home, g.away]));
  /** Also anybody who played this week and was then released or traded to a team that hasn't played. */
  const isLocked = (b, week, teams, players, a) => teams.has(teamNow(players, a.ref)) || linesOf(b.lines, a).some((l) => l.week === week);
  const teamNow = (players, ref) => (ref.startsWith('t:') ? ref.slice(2) : players.find((p) => p.ref === ref)?.team ?? null);

  // ---------------------------------------------------------------- joining
  async function create({ user, stage, size, open = false, pickSeconds = PICK_SECONDS[0], draftAt = null, name = null }) {
    const s = await setup();
    checkStage(s, stage);
    size = Number(size);
    const most = (await sizes(s))[stage === 'season' ? 'max' : 'playoffs'];
    if (!Number.isInteger(size) || size < SIZES.min || size > most) fail('bad_request', `A league has ${SIZES.min} to ${most} managers.`);
    if (!PICK_SECONDS.includes(Number(pickSeconds))) fail('bad_request', 'Pick a live draft or a slow draft.');
    const [a, c] = Array.isArray(name) ? name : [Math.floor(random() * NAME_A.length), Math.floor(random() * NAME_B.length)];
    if (!NAME_A[a] || !NAME_B[c]) fail('bad_request', 'Pick a league name from the lists.');
    const at = draftTime(draftAt);
    const id = await db.transaction(async (trx) => {
      const [made] = await trx('play_leagues').insert({ code: code(), season: s.season, stage, name: `${NAME_A[a]} ${NAME_B[c]}`, owner_id: user, size, open: !!open, pick_seconds: Number(pickSeconds), status: 'open', draft_at: at, created_at: now() }).returning('id');
      const id = Number(typeof made === 'object' ? made.id : made);
      await enter(trx, { id, stage, season: s.season }, user);
      return id;
    });
    return find(id);
  }
  function draftTime(at) {
    if (at === null || at === undefined || at === '') return null;
    const t = Number(at);
    if (!Number.isFinite(t) || t <= now() || t > now() + 60 * 86_400_000) fail('bad_time', 'Pick a draft time in the next 60 days.');
    return t;
  }
  function checkStage(s, stage) {
    if (!['season', 'playoffs'].includes(stage)) fail('bad_request', 'Pick a season league or a playoffs league.');
    if (stage === 'playoffs' && !(s.playoffsStart && s.playoffTeams.length)) fail('not_open', 'Playoffs leagues open once the playoff dates and teams are set.');
    if (lastWeek(s, stage) < weekOf(now())) fail('not_open', stage === 'season' ? 'The regular season is over.' : 'The playoffs are over.');
  }
  /** Every manager needs a team's goalkeeping, so a league can't have more managers than there are teams to draft from. */
  async function sizes(s) {
    return { min: SIZES.min, max: Math.min(SIZES.max, (await league.listTeams()).length), playoffs: s.playoffsStart && s.playoffTeams.length ? Math.min(SIZES.max, s.playoffTeams.length) : null };
  }
  const lastWeek = (s, stage) => (stage === 'season' ? s.regularLastWeek : s.playoffsLastWeek);

  async function enter(trx, l, user) {
    const other = await trx('play_managers').where({ season: l.season, stage: l.stage, roblox_user_id: user }).first();
    if (other) fail('duplicate', Number(other.league_id) === l.id ? "You're already in this league." : `You're already in a ${l.stage === 'season' ? 'season' : 'playoffs'} league. Leave it first.`);
    await trx('play_managers').insert({ league_id: l.id, roblox_user_id: user, season: l.season, stage: l.stage, joined_at: now() });
  }
  async function join({ user, code: typed, leagueId }) {
    const s = await setup();
    const l = typed ? row(await db('play_leagues').where({ code: String(typed).trim().toUpperCase().slice(0, 8) }).first()) : await find(leagueId);
    if (!l || l.season !== s.season) fail('no_league', 'No fantasy league has that code.');
    if (!typed && !l.open) fail('forbidden', 'That league is private. Ask its owner for the code.');
    await change(l.id, async (trx, cur) => {
      if (cur.status !== 'open') fail('too_late', 'That league has already drafted.');
      if ((await managers(l.id, trx)).length >= cur.size) fail('too_many', 'That league is full.');
      await enter(trx, cur, user);
    });
    return l;
  }
  async function leave({ user, leagueId, kick = null }) {
    if (kick !== null && !/^\d+$/.test(String(kick ?? ''))) fail('bad_request', 'Say who to remove.');
    return change(Number(leagueId), async (trx, l) => {
      if (l.status !== 'open') fail('too_late', "The draft has started, so the managers can't change any more.");
      if (kick && l.ownerId !== user) fail('forbidden', "Only the league's owner can remove somebody.");
      const who = kick ? String(kick) : user;
      if (kick && who === user) fail('bad_request', 'Use Leave for yourself.');
      if (!(await trx('play_managers').where({ league_id: l.id, roblox_user_id: who }).del())) fail('not_in', kick ? "They aren't in this league." : "You aren't in this league.");
      const left = await managers(l.id, trx);
      if (!left.length) await trx('play_leagues').where({ id: l.id }).del();
      else if (who === l.ownerId) await trx('play_leagues').where({ id: l.id }).update({ owner_id: left[0].roblox_user_id });
      return { closed: !left.length };
    });
  }

  // ---------------------------------------------------------------- the draft
  async function begin(trx, l, players, s) {
    const all = (await managers(l.id, trx)).map((m) => m.roblox_user_id);
    if (all.length < SIZES.min) fail('too_few', `A league needs at least ${SIZES.min} managers.`);
    if (l.stage === 'playoffs' && !s.playoffTeams?.length) fail('not_open', "The draft opens once league staff have entered the playoff teams.");
    const fielders = players.filter((p) => p.kind === 'F').length;
    const keepers = players.length - fielders;
    if (fielders < all.length * (FIELD + BENCH) || keepers < all.length) fail('too_few', `There aren't enough players on teams yet: ${all.length} managers need ${all.length * (FIELD + BENCH)} players and ${all.length} teams, and there are ${fielders} and ${keepers}.`);
    if ((await starts(l.stage, s, trx)).week > lastWeek(s, l.stage)) fail('too_late', 'There is no week left to play.');
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    await trx('play_leagues').where({ id: l.id }).update({ status: 'drafting', draft_order: JSON.stringify(all), turn_at: now(), draft_at: null });
  }
  /**
   * The week a league drafted now starts in, and when that week's first game locks (null while it isn't released).
   * A season league starts in the next week that has games and hasn't begun: this week until its first game starts,
   * so a draft can finish minutes before opening night, and weeks without games before the season aren't played.
   */
  async function starts(stage, s, q = db) {
    const t = weekOf(now());
    if (stage !== 'season') return { week: Math.max(t, weekOf(s.playoffsStart)), firstGameAt: null, released: true };
    const games = (await book(q)).games.filter((g) => g.stage === 'season' && !g.postponed && g.week >= t);
    const begun = games.some((g) => g.week === t && g.started);
    const secret = (await q('games').where({ season: s.season, status: 'planned' }).where('starts_at', '>', now()).select('starts_at')).map((g) => weekOf(Number(g.starts_at)));
    const weeks = [...games.map((g) => g.week), ...secret].filter((w) => w > t || !begun);
    const week = weeks.length ? Math.min(...weeks) : t + 1;
    const game = games.find((g) => g.week === week);
    return { week, firstGameAt: game?.lockAt ?? null, released: !!game };
  }

  async function startDraft({ user, leagueId, draftAt }) {
    const s = await setup();
    const l = await find(leagueId);
    const players = await pool(l.stage, await book());
    return change(l.id, async (trx, cur) => {
      if (cur.ownerId !== user) fail('forbidden', "Only the league's owner can start the draft.");
      if (cur.status !== 'open') fail('too_late', 'The draft has already started.');
      if (draftAt !== undefined) {
        const at = draftTime(draftAt);
        await trx('play_leagues').where({ id: cur.id }).update({ draft_at: at });
        return { at };
      }
      await begin(trx, cur, players, s);
      return { at: null };
    });
  }

  const needs = (team) => ({ F: FIELD + BENCH - team.filter((a) => a.kind === 'F').length, GK: 1 - team.filter((a) => a.kind === 'GK').length });

  async function take(trx, l, { user, overall, p, at }) {
    await trx('play_roster').insert({ league_id: l.id, roblox_user_id: user, kind: p.kind, ref: p.ref, name: p.name, via: 'draft', overall, from_at: at });
    if (overall < l.order.length * ROUNDS) return trx('play_leagues').where({ id: l.id }).update({ turn_at: at });
    // The last pick: everybody gets a lineup, best projections first, and the league begins.
    const s = await setup(trx);
    const start = Math.min((await starts(l.stage, s, trx)).week, lastWeek(s, l.stage));
    await trx('play_leagues').where({ id: l.id }).update({ status: 'active', turn_at: null, start_week: start, end_week: lastWeek(s, l.stage) });
    const all = await owned(l.id, trx);
    for (const m of l.order) {
      const team = all.filter((a) => a.user === m);
      const best = team.filter((a) => a.kind === 'F').sort((x, y) => (l.rank.get(y.ref) ?? 0) - (l.rank.get(x.ref) ?? 0));
      await trx('play_lineups').insert({ league_id: l.id, roblox_user_id: m, week: start, slots: JSON.stringify({ f: best.slice(0, FIELD).map((a) => a.ref), gk: team.find((a) => a.kind === 'GK')?.ref ?? null }) });
    }
  }

  /** Makes the picks of everyone whose time ran out, as if the clock had done it then. */
  async function catchUp(trx, l, players) {
    if (l.status !== 'drafting') return;
    l.rank = new Map(players.map((p) => [p.ref, p.projected]));
    let all = await owned(l.id, trx);
    while (all.length < l.order.length * ROUNDS && now() >= l.turnAt + l.pickSeconds * 1000) {
      const overall = all.length + 1;
      const user = onTheClock(l.order, overall);
      const need = needs(all.filter((a) => a.user === user));
      const gone = new Set(all.map((a) => a.ref));
      const free = players.filter((p) => !gone.has(p.ref) && need[p.kind] > 0);
      const m = await trx('play_managers').where({ league_id: l.id, roblox_user_id: user }).first();
      const wanted = json(m?.queue, []).map((ref) => free.find((p) => p.ref === ref)).find(Boolean);
      // Without a list: the best fielder left, and a goalkeeping in the last round.
      const p = wanted ?? free.find((x) => x.kind === (need.F > 0 ? 'F' : 'GK')) ?? free[0];
      if (!p) return; // the pool shrank below what the draft needs; the manager can still pick by hand if someone joins
      l.turnAt += l.pickSeconds * 1000;
      await take(trx, l, { user, overall, p, at: l.turnAt });
      all = await owned(l.id, trx);
    }
  }

  async function pick({ user, leagueId, ref }) {
    const l = await find(leagueId);
    const players = await pool(l.stage, await book());
    // The clock's picks are kept even if this one turns out to be too late.
    await change(l.id, (trx, cur) => catchUp(trx, cur, players));
    return change(l.id, async (trx, cur) => {
      if (cur.status !== 'drafting') fail('no_draft', cur.status === 'open' ? "The draft hasn't started." : 'The draft is over.');
      cur.rank = new Map(players.map((p) => [p.ref, p.projected]));
      const all = await owned(cur.id, trx);
      const overall = all.length + 1;
      if (onTheClock(cur.order, overall) !== user) fail('not_your_turn', "It isn't your turn.");
      const p = players.find((x) => x.ref === String(ref));
      if (!p) fail('no_player', "That player isn't on a team in this league.");
      if (all.some((a) => a.ref === p.ref)) fail('pick_taken', `${p.name} is already taken.`);
      if (needs(all.filter((a) => a.user === user))[p.kind] < 1) fail('no_room', p.kind === 'GK' ? 'You already have a goalkeeping.' : `You have your ${FIELD + BENCH} players. Pick a team's goalkeeping.`);
      await take(trx, cur, { user, overall, p, at: now() });
      return { ...p, overall };
    });
  }

  async function queue({ user, leagueId, refs }) {
    if (!Array.isArray(refs) || refs.length > 60 || refs.some((r) => typeof r !== 'string' || r.length > 48)) fail('bad_request', 'Send a list of players.');
    const done = await db('play_managers').where({ league_id: Number(leagueId) || 0, roblox_user_id: user }).update({ queue: JSON.stringify([...new Set(refs)]) });
    if (!done) fail('not_in', "You aren't in this league.");
  }

  /** Runs every minute: starts drafts whose time has come, and picks for managers whose time ran out. */
  async function tick() {
    const s = await setup();
    if (!s.on) return;
    const due = (await db('play_leagues').where({ season: s.season }).where((q) => q.where({ status: 'drafting' }).orWhere((o) => o.where({ status: 'open' }).where('draft_at', '<=', now())))).map(row);
    if (!due.length) return;
    const b = await book();
    for (const l of due) {
      const players = await pool(l.stage, b);
      await change(l.id, async (trx, cur) => {
        if (cur.status !== 'open') return catchUp(trx, cur, players);
        if (cur.draftAt === null || cur.draftAt > now()) return; // moved since
        await begin(trx, cur, players, s);
      }).catch(async (err) => {
        if (!(err instanceof LeagueError)) throw err;
        await db('play_leagues').where({ id: l.id, status: 'open' }).update({ draft_at: null }); // can't start: its owner starts it by hand
      });
    }
  }

  // ---------------------------------------------------------------- a manager's team
  async function lineupOn(q, id, user, week) {
    const r = await q('play_lineups').where({ league_id: id, roblox_user_id: user }).where('week', '<=', week).orderBy('week', 'desc').first();
    return r ? JSON.parse(r.slots) : { f: [], gk: null };
  }
  const saveLineup = (q, id, user, week, slots) => q('play_lineups').insert({ league_id: id, roblox_user_id: user, week, slots: JSON.stringify(slots) }).onConflict(['league_id', 'roblox_user_id', 'week']).merge();
  const weekNow = (l) => Math.max(weekOf(now()), l.startWeek);
  const playing = (l) => {
    if (l.status !== 'active') fail('no_draft', "This league hasn't drafted yet.");
    if (now() >= weekStart(l.endWeek + 1)) fail('too_late', 'This league is over.');
  };
  const inLeague = async (q, l, user) => {
    if (!(await q('play_managers').where({ league_id: l.id, roblox_user_id: user }).first())) fail('not_in', "You aren't in this league.");
  };

  async function lineup({ user, leagueId, f, week }) {
    const l0 = await find(leagueId);
    const b = await book();
    const players = await pool(l0.stage, b);
    await change(l0.id, async (trx, l) => {
      playing(l);
      await inLeague(trx, l, user);
      const cur = weekNow(l);
      const w = week === undefined || week === null ? cur : Number(week);
      if (w !== cur && w !== cur + 1) fail('bad_request', 'You can set this week and the next one.');
      const team = (await owned(l.id, trx)).filter((a) => a.user === user && a.to === null);
      if (!Array.isArray(f) || f.length > FIELD || new Set(f).size !== f.length || f.some((ref) => !team.some((a) => a.kind === 'F' && a.ref === ref))) fail('bad_request', `Pick up to ${FIELD} of your own players.`);
      const was = await lineupOn(trx, l.id, user, w);
      const locked = lockedTeams(b, w);
      for (const ref of [...was.f, ...f]) {
        if (was.f.includes(ref) === f.includes(ref)) continue;
        const a = team.find((x) => x.ref === ref);
        if (a && isLocked(b, w, locked, players, a)) fail('locked', `${a.name}'s team has already played this week, so they stay where they are until Monday.`);
      }
      // Next week's own lineup must not fall back to an older one.
      await saveLineup(trx, l.id, user, w, { f, gk: team.find((a) => a.kind === 'GK')?.ref ?? null });
    });
  }

  /** Swap one of a manager's players for another, and keep the lineups in step. */
  async function swap(trx, l, user, out, inn, at) {
    const gone = await trx('play_roster').where({ league_id: l.id, roblox_user_id: user, ref: out.ref }).whereNull('to_at').update({ to_at: at });
    if (!gone) fail('changed', `${out.name} isn't on that team any more.`);
    const cur = weekNow(l);
    for (const w of [cur, cur + 1]) {
      if (w !== cur && !(await trx('play_lineups').where({ league_id: l.id, roblox_user_id: user, week: w }).first())) continue;
      const s = await lineupOn(trx, l.id, user, w);
      await saveLineup(trx, l.id, user, w, { f: s.f.map((r) => (r === out.ref ? inn.ref : r)), gk: s.gk === out.ref ? inn.ref : s.gk });
    }
  }
  const gain = (trx, l, user, a, at, via) => trx('play_roster').insert({ league_id: l.id, roblox_user_id: user, kind: a.kind, ref: a.ref, name: a.name, via, overall: null, from_at: at });
  function checkFree(b, l, players, list) {
    const locked = lockedTeams(b, weekNow(l));
    for (const a of list) if (isLocked(b, weekNow(l), locked, players, a)) fail('locked', `${a.name} can't move until Monday, because their team has already played this week.`);
  }

  const movesLeft = (all, user) => Math.max(0, MOVES_A_WEEK - all.filter((a) => a.user === user && a.via === 'free' && a.from >= weekStart(weekOf(now()))).length);
  async function add({ user, leagueId, ref, drop }) {
    const l0 = await find(leagueId);
    const b = await book();
    const players = await pool(l0.stage, b);
    return change(l0.id, async (trx, l) => {
      playing(l);
      await inLeague(trx, l, user);
      const all = await owned(l.id, trx);
      const inn = players.find((p) => p.ref === String(ref));
      if (!inn) fail('no_player', "That player isn't on a team in this league.");
      if (all.some((a) => a.ref === inn.ref && a.to === null)) fail('pick_taken', `${inn.name} is already on a fantasy team.`);
      const out = all.find((a) => a.user === user && a.ref === String(drop) && a.to === null);
      if (!out) fail('bad_request', 'Pick which of your players to drop.');
      if (out.kind !== inn.kind) fail('bad_request', out.kind === 'GK' ? 'Drop a player for a player. A goalkeeping can only be swapped for another.' : 'A goalkeeping can only be swapped for another.');
      if (movesLeft(all, user) < 1) fail('too_many', `You can add ${MOVES_A_WEEK} free agents a week.`);
      checkFree(b, l, players, [inn, out]);
      const at = now();
      await swap(trx, l, user, out, inn, at);
      await gain(trx, l, user, inn, at, 'free');
      return { added: inn.name, dropped: out.name };
    });
  }

  // ---------------------------------------------------------------- trades between managers
  async function offerTrade({ user, leagueId, to, give, get }) {
    return change(Number(leagueId), async (trx, l) => {
      playing(l);
      const all = (await owned(l.id, trx)).filter((a) => a.to === null);
      const a = all.find((x) => x.user === user && x.ref === String(give));
      const c = all.find((x) => x.user === String(to) && x.ref === String(get));
      if (!a || !c || user === String(to)) fail('bad_trade', 'Pick one of your players and one of theirs.');
      if (a.kind !== c.kind) fail('bad_trade', 'Trade a player for a player, or a goalkeeping for a goalkeeping.');
      if (await trx('play_trades').where({ league_id: l.id, from_id: user, to_id: c.user, status: 'pending' }).first()) fail('duplicate', 'They still have an offer of yours to answer.');
      await trx('play_trades').insert({ league_id: l.id, from_id: user, to_id: c.user, give_ref: a.ref, get_ref: c.ref, status: 'pending', created_at: now() });
      return { give: a.name, get: c.name };
    });
  }
  async function answerTrade({ user, tradeId, accept }) {
    const t0 = await db('play_trades').where({ id: Number(tradeId) || 0 }).first();
    if (!t0) fail('no_offer', 'That trade is gone.');
    const l0 = await find(t0.league_id);
    const b = await book();
    const players = await pool(l0.stage, b);
    return change(l0.id, async (trx, l) => {
      const t = await trx('play_trades').where({ id: t0.id }).first();
      if (t.status !== 'pending') fail('offer_closed', 'That trade is already answered.');
      const end = (status) => trx('play_trades').where({ id: t.id }).update({ status });
      if (t.from_id === user) {
        if (accept) fail('forbidden', 'The other manager answers your offer.');
        await end('withdrawn');
        return 'withdrawn';
      }
      if (t.to_id !== user) fail('forbidden', "That trade isn't yours to answer.");
      if (!accept) {
        await end('declined');
        return 'declined';
      }
      playing(l);
      const all = (await owned(l.id, trx)).filter((a) => a.to === null);
      const give = all.find((a) => a.user === t.from_id && a.ref === t.give_ref);
      const get = all.find((a) => a.user === t.to_id && a.ref === t.get_ref);
      if (!give || !get) {
        await end('void');
        return 'void';
      }
      checkFree(b, l, players, [give, get]);
      const at = now();
      await swap(trx, l, t.from_id, give, get, at);
      await swap(trx, l, t.to_id, get, give, at);
      await gain(trx, l, t.from_id, get, at, 'trade');
      await gain(trx, l, t.to_id, give, at, 'trade');
      await end('accepted');
      return 'accepted';
    });
  }

  // ---------------------------------------------------------------- scores and tables
  /** Everything worked out for one league. Pure reading: nothing is stored, so corrected stats correct this too. */
  async function standing(l, b) {
    const ids = l.status === 'open' ? (await managers(l.id)).map((m) => m.roblox_user_id) : l.order;
    if (l.status !== 'active') return { ids, weeks: [], table: [], over: false, champion: null };
    const roster = await owned(l.id);
    const sets = (await db('play_lineups').where({ league_id: l.id }).orderBy('week')).map((r) => ({ user: r.roblox_user_id, week: Number(r.week), slots: JSON.parse(r.slots) }));
    const lines = b.lines.filter((x) => x.stage === l.stage);
    const t = now();
    const teamCache = new Map();

    function score(user, week) {
      const k = `${user}|${week}`;
      if (teamCache.has(k)) return teamCache.get(k);
      const done = t >= weekStart(week + 1);
      const until = Math.min(t, weekStart(week + 1) - 1);
      const team = roster.filter((a) => a.user === user && a.from <= until && (a.to === null || a.to > until));
      const slots = sets.filter((s) => s.user === user && s.week <= week).at(-1)?.slots ?? { f: [], gk: null };
      const did = (a) => {
        const x = linesOf(lines, a).filter((y) => y.week === week && y.start >= a.from); // not what he did before he was theirs
        return { ref: a.ref, name: a.name, kind: a.kind, games: x.length, points: sum(x, (y) => y.points) };
      };
      const starters = slots.f.map((ref) => team.find((a) => a.ref === ref)).filter(Boolean).map(did);
      const bench = team.filter((a) => a.kind === 'F' && !slots.f.includes(a.ref)).map(did);
      // Somebody who didn't show up all week is replaced by the bench once the week is over.
      if (done) {
        for (const b2 of bench.filter((x) => x.games)) {
          const i = starters.findIndex((x) => !x.games);
          if (i >= 0) {
            b2.cameOn = true;
            starters[i].out = true;
            starters.push(starters.splice(i, 1)[0]); // keep the order: those who count first
            starters.splice(i, 0, b2);
          } else if (starters.length < FIELD) starters.push({ ...b2, cameOn: true });
          else continue;
          bench.splice(bench.indexOf(b2), 1);
        }
      }
      const gk = team.filter((a) => a.kind === 'GK').map(did);
      const counted = [...starters.filter((x) => !x.out), ...gk];
      const out = { points: sum(counted, (x) => x.points), starters: counted, bench: [...bench, ...starters.filter((x) => x.out)] };
      teamCache.set(k, out);
      return out;
    }

    const played = (week) => b.games.some((g) => g.week === week && g.stage === l.stage && g.final);
    const state = (week) => (t >= weekStart(week + 1) ? 'done' : t >= weekStart(week) ? 'now' : 'next');
    const table = new Map(ids.map((id) => [id, { id, w: 0, l: 0, t: 0, points: 0 }]));
    const order = () => [...table.values()].sort((x, y) => y.w + y.t / 2 - (x.w + x.t / 2) || y.points - x.points || ids.indexOf(x.id) - ids.indexOf(y.id));
    const over = t >= weekStart(l.endWeek + 1);
    const weeks = [];

    if (l.stage === 'playoffs') {
      for (let w = l.startWeek; w <= l.endWeek; w++) {
        weeks.push({ week: w, from: weekName(w), state: state(w), scores: ids.map((id) => ({ id, points: state(w) === 'next' ? 0 : score(id, w).points })) });
        for (const s of weeks.at(-1).scores) table.get(s.id).points = round1(table.get(s.id).points + s.points);
      }
      const rank = [...table.values()].sort((x, y) => y.points - x.points || ids.indexOf(x.id) - ids.indexOf(y.id));
      const ended = over && rank.some((r) => r.points !== 0);
      return { ids, weeks, table: rank, over, champion: ended ? rank[0].id : null, places: ended ? rank.slice(0, 3).map((r) => r.id) : [], score, wins: [] };
    }

    const total = l.endWeek - l.startWeek + 1;
    const finals = ids.length >= 4 && total >= 4 ? 2 : 0; // the last two weeks: top four, then the final
    const regularEnd = l.endWeek - finals;
    const plan = rounds(ids);
    const wins = []; // matchups worth Flickball Points: { id, week, tie }
    const meet = (week, a, c, round) => {
      const s = state(week);
      const pa = s === 'next' ? 0 : score(a, week).points;
      const others = ids.filter((x) => x !== a);
      const pc = s === 'next' ? 0 : c ? score(c, week).points : round1(sum(others, (x) => score(x, week).points) / others.length);
      const counts = s === 'done' && played(week);
      const winner = !counts ? null : pa === pc ? 'tie' : pa > pc ? a : c ?? 'average';
      return { a, b: c, pa, pb: pc, winner, round };
    };
    const bank = (week, m) => {
      if (!m.winner) return;
      if (m.winner === 'tie') for (const x of [m.a, m.b].filter(Boolean)) wins.push({ id: x, week, tie: true });
      else if (m.winner !== 'average') wins.push({ id: m.winner, week, tie: false });
    };
    for (let w = l.startWeek; w <= regularEnd; w++) {
      const games = plan[(w - l.startWeek) % plan.length].map(([a, c]) => meet(w, a, c, null));
      weeks.push({ week: w, from: weekName(w), state: state(w), matchups: games });
      for (const m of games) {
        bank(w, m);
        for (const [id, pts] of [[m.a, m.pa], [m.b, m.pb]]) {
          if (!id || !m.winner) continue;
          const r = table.get(id);
          r.points = round1(r.points + pts);
          if (m.winner === 'tie') r.t++;
          else if (m.winner === id) r.w++;
          else r.l++;
        }
      }
    }
    const rank = order();
    let places = [];
    if (finals && t >= weekStart(regularEnd + 1)) {
      const seeds = rank.slice(0, 4).map((r) => r.id);
      const through = (m) => (m.winner === m.b ? m.b : m.a); // a tie, or a week without games, goes to the better seed
      const other = (m) => (through(m) === m.a ? m.b : m.a);
      const semis = [meet(regularEnd + 1, seeds[0], seeds[3], 'Semifinal'), meet(regularEnd + 1, seeds[1], seeds[2], 'Semifinal')];
      weeks.push({ week: regularEnd + 1, from: weekName(regularEnd + 1), state: state(regularEnd + 1), matchups: semis });
      semis.forEach((m) => bank(regularEnd + 1, m));
      if (t >= weekStart(l.endWeek)) {
        const bySeed = (x, y) => seeds.indexOf(x) - seeds.indexOf(y);
        const last = [meet(l.endWeek, ...semis.map(through).sort(bySeed), 'Final'), meet(l.endWeek, ...semis.map(other).sort(bySeed), 'Third place')];
        weeks.push({ week: l.endWeek, from: weekName(l.endWeek), state: state(l.endWeek), matchups: last });
        last.forEach((m) => bank(l.endWeek, m));
        if (over) places = [through(last[0]), other(last[0]), through(last[1])];
      }
    } else if (!finals && over && rank.some((r) => r.w + r.t > 0)) places = rank.slice(0, 3).map((r) => r.id);
    return { ids, weeks, table: rank, over, champion: places[0] ?? null, places, score, wins };
  }

  /** Flickball Points won in fantasy: [{ user, stage, week, points, why }]. */
  async function rewards(b) {
    const s = await setup();
    const out = [];
    for (const l of (await db('play_leagues').where({ season: s.season, status: 'active' })).map(row)) {
      if (l.order.length < REWARD_MIN_MANAGERS) continue;
      const st = await standing(l, b);
      for (const w of st.wins) out.push({ user: w.id, stage: l.stage, week: w.week, points: w.tie ? POINTS.matchupTie : POINTS.matchup, why: 'matchup' });
      [POINTS.title, POINTS.second, POINTS.third].forEach((points, i) => st.places[i] && out.push({ user: st.places[i], stage: l.stage, week: l.endWeek, points, why: ['title', 'second', 'third'][i] }));
    }
    return out;
  }

  /** New dates from staff: leagues that are still being played follow them, unless their top-four weeks have begun. */
  async function followDates(s) {
    for (const l of (await db('play_leagues').where({ season: s.season, status: 'active' })).map(row)) {
      const end = lastWeek(s, l.stage);
      const settled = l.stage === 'season' ? weekOf(now()) >= l.endWeek - 1 : now() >= weekStart(l.endWeek + 1);
      if (end === null || end === l.endWeek || settled || end < Math.max(l.startWeek, weekOf(now()) + (l.stage === 'season' ? 2 : 0))) continue;
      await db('play_leagues').where({ id: l.id }).update({ end_week: end });
    }
  }

  /** The games were closed for a while: nobody's draft clock ran, and a draft time that passed has to be picked again. */
  async function resume(s, closedAt) {
    await db('play_leagues').where({ season: s.season, status: 'drafting' }).increment('turn_at', now() - closedAt);
    await db('play_leagues').where({ season: s.season, status: 'open' }).where('draft_at', '<=', now()).update({ draft_at: null });
  }

  // ---------------------------------------------------------------- what a screen shows
  async function view(user, stage, { b, names }) {
    const s = await setup();
    let l = user ? await mine(user, stage, s.season) : null;
    if (!l) return null;
    const players = await pool(stage, b);
    if (l.status === 'drafting') {
      await change(l.id, (trx, cur) => catchUp(trx, cur, players));
      l = await find(l.id);
    }
    const st = await standing(l, b);
    const everyone = await owned(l.id);
    const roster = everyone.filter((a) => a.to === null);
    const taken = new Map(roster.map((a) => [a.ref, a.user]));
    const ms = await managers(l.id);
    const who = await names(ms.map((m) => m.roblox_user_id));
    const week = l.status === 'active' ? Math.min(weekNow(l), l.endWeek) : null;
    const locked = week === null ? new Set() : lockedTeams(b, week);
    const out = {
      id: l.id, code: l.code, name: l.name, stage, status: l.status, size: l.size, open: l.open, ownerId: l.ownerId, pickSeconds: l.pickSeconds, draftAt: l.draftAt,
      rewards: (l.status === 'open' ? l.size : l.order.length) >= REWARD_MIN_MANAGERS,
      managers: st.ids.map((id) => ({ id, name: who.get(id) ?? id })),
      // refs, names and projections: everyone who can be picked or added, and who has them
      players: players.map((p) => ({ ref: p.ref, kind: p.kind, name: p.name, team: p.team, stars: p.stars, games: p.games, average: p.average, projected: p.projected, owner: taken.get(p.ref) ?? null, locked: week !== null && isLocked(b, week, locked, players, p) })),
      teams: Object.fromEntries(st.ids.map((id) => [id, roster.filter((a) => a.user === id).map((a) => ({ ref: a.ref, kind: a.kind, name: a.name, team: teamNow(players, a.ref), overall: a.overall }))])),
    };
    if (l.status !== 'active') out.queue = json(ms.find((m) => m.roblox_user_id === user)?.queue, []); // can be filled before the draft starts
    if (l.status === 'drafting') {
      const overall = roster.length + 1;
      out.draft = { order: l.order, overall, rounds: ROUNDS, onClock: onTheClock(l.order, overall), endsAt: l.turnAt + l.pickSeconds * 1000 };
    }
    if (l.status === 'active') {
      const trades = await db('play_trades').where({ league_id: l.id, status: 'pending' }).where((q) => q.where({ from_id: user }).orWhere({ to_id: user })).orderBy('id');
      const called = new Map(roster.map((a) => [a.ref, a.name]));
      Object.assign(out, {
        week, startWeek: l.startWeek, endWeek: l.endWeek, over: st.over, champion: st.champion, places: st.places,
        table: st.table, weeks: st.weeks,
        scores: Object.fromEntries(st.ids.map((id) => [id, st.score(id, week)])),
        lineup: (await lineupOn(db, l.id, user, week)).f,
        movesLeft: movesLeft(everyone, user),
        nextLineup: (await lineupOn(db, l.id, user, week + 1)).f,
        trades: trades.map((t) => ({ id: Number(t.id), fromId: t.from_id, toId: t.to_id, give: called.get(t.give_ref) ?? t.give_ref, get: called.get(t.get_ref) ?? t.get_ref, canAnswer: t.to_id === user })),
      });
    }
    return out;
  }

  /** Leagues anyone can join now. */
  async function openLeagues() {
    const s = await setup();
    const out = [];
    for (const l of (await db('play_leagues').where({ season: s.season, status: 'open', open: true }).orderBy('created_at').limit(50)).map(row)) {
      const c = (await managers(l.id)).length;
      if (c < l.size) out.push({ id: l.id, name: l.name, stage: l.stage, managers: c, size: l.size, draftAt: l.draftAt, pickSeconds: l.pickSeconds });
    }
    return out.slice(0, 20);
  }

  return { starts, sizes, resume, create, join, leave, startDraft, pick, queue, lineup, add, offerTrade, answerTrade, tick, view, openLeagues, rewards, followDates, standing, find, pool, players };
}
