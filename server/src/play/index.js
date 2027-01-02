// Pick'ems, fantasy and the Flickball Points leaderboards: who is playing, when it's open, and what the Hub, the
// website and Discord ask for. Off unless PLAY_GAMES=true, and then still closed until staff run /play-setup.
// Contract: docs/PLAY-API.md. The rules are in rules.js.
import { LeagueError } from '../league.js';
import { leagueDay, parseDay, dayText } from '../season-plan.js';
import { parseLeagueTime } from '../office.js';
import { readBook } from './book.js';
import { createFantasy, NAME_A, NAME_B } from './fantasy.js';
import { BENCH, FIELD, PICK_SECONDS, POINTS, REWARD_MIN_MANAGERS, SCORING, gradePicks, perfectWeeks, weekName, weekOf, weekStart } from './rules.js';

const KEY = 'play';
const TTL = 15_000;
const AHEAD = 14 * 86_400_000;
const TOP = 50;
const fail = (code, message) => { throw new LeagueError(code, message); };

export function createPlay({ db, league, linking, stats = null, random = Math.random, now = () => Date.now() }) {
  const midnight = (day) => parseLeagueTime(`${day} 00:00`);

  /** Dates are league days. The regular season's last week is the one its last day is in. */
  async function setup(q = db) {
    const { number } = await league.currentSeason(q);
    const r = await q('bot_settings').where({ key: KEY }).first();
    const saved = r ? JSON.parse(r.value) : {};
    // Set up for another season = closed until staff give this one's dates.
    const s = saved.season === number ? saved : {};
    return {
      on: !!s.on, closedAt: s.closedAt ?? null, season: number, regularEnd: s.regularEnd ?? null, playoffsFirst: s.playoffsFirst ?? null, playoffsEnd: s.playoffsEnd ?? null, playoffTeams: s.playoffTeams ?? [],
      regularLastWeek: s.regularEnd ? weekOf(midnight(s.regularEnd)) : null,
      playoffsStart: s.playoffsFirst ? midnight(s.playoffsFirst) : null,
      playoffsLastWeek: s.playoffsEnd ? weekOf(midnight(s.playoffsEnd)) : null,
    };
  }

  const seasonName = async () => {
    const { number } = await league.currentSeason();
    return (await db('seasons').where({ number }).first())?.name ?? `Season ${number}`;
  };

  /** Staff: { on, regularEnd, playoffsFirst, playoffsEnd, playoffTeams }. Only what's given changes. */
  async function configure(patch) {
    const was = await setup();
    const s = { season: was.season, on: was.on, regularEnd: was.regularEnd, playoffsFirst: was.playoffsFirst, playoffsEnd: was.playoffsEnd, playoffTeams: was.playoffTeams };
    for (const k of ['regularEnd', 'playoffsFirst', 'playoffsEnd']) if (patch[k] !== undefined && patch[k] !== null) s[k] = dayText(parseDay(patch[k]));
    if (patch.playoffTeams) {
      const codes = [];
      for (const t of patch.playoffTeams) codes.push((await league.getTeam(t)).code);
      s.playoffTeams = [...new Set(codes)];
      if (s.playoffTeams.length < 2) fail('bad_request', 'Give at least two playoff teams.');
    }
    if (patch.on !== undefined) s.on = !!patch.on;
    const closedAt = was.on ? now() : was.closedAt;
    if (!s.on && closedAt) s.closedAt = closedAt;
    if (s.on && !s.regularEnd) fail('bad_request', 'Give the last day of the regular season first.');
    if (!!s.playoffsFirst !== !!s.playoffsEnd) fail('bad_request', 'Give both the first and the last day of the playoffs.');
    if (s.playoffsFirst && (s.playoffsFirst <= (s.regularEnd ?? '') || s.playoffsEnd < s.playoffsFirst)) fail('bad_request', 'The playoffs start after the regular season and end after they start.');
    await db('bot_settings').insert({ key: KEY, value: JSON.stringify(s), updated_at: now() }).onConflict('key').merge();
    cached = null;
    const next = await setup();
    if (next.on && !was.on && was.closedAt) await fantasy.resume(next, was.closedAt);
    await fantasy.followDates(next);
    return next;
  }

  let cached = null;
  const book = async (q = db) => {
    const s = await setup(q);
    return readBook(q, { season: s.season, now: now(), stageOf: (ms) => (s.playoffsStart !== null && ms >= s.playoffsStart ? 'playoffs' : 'season') });
  };
  /** For boards and screens, which many people open at once. Anything that decides a lock reads afresh. */
  async function glance() {
    if (!cached || now() - cached.at >= TTL || now() < cached.at) cached = { at: now(), b: book() };
    const mine = cached;
    return mine.b.catch((err) => {
      if (cached === mine) cached = null;
      throw err;
    });
  }

  const fantasy = createFantasy({ db, league, setup, book, stats, random, now });

  // ---------------------------------------------------------------- people
  /** The main account behind a Roblox user, or null when it isn't linked. An alt plays as its main. */
  async function person(user) {
    const link = /^[1-9]\d{0,19}$/.test(String(user ?? '')) ? await linking.getLinkByRoblox(String(user)) : null;
    if (!link) return null;
    const main = link.linkType === 'main' ? link : (await linking.getLinksByDiscord(link.discordUserId)).find((l) => l.linkType === 'main') ?? link;
    return { id: String(main.robloxUserId), name: main.robloxUsername, teams: (await league.teamsOf(main)).map((t) => t.code) };
  }
  async function player(user) {
    if (!(await setup()).on) fail('not_open', "Pick'ems and fantasy aren't open right now.");
    const p = await person(user);
    if (!p) fail('not_linked', 'Link your Discord first, then you can play.');
    await db('play_people').insert({ roblox_user_id: p.id, name: p.name, joined_at: now() }).onConflict('roblox_user_id').merge(['name']);
    return p;
  }
  async function names(ids) {
    const out = new Map();
    for (let i = 0; i < ids.length; i += 500) for (const r of await db('play_people').whereIn('roblox_user_id', ids.slice(i, i + 500))) out.set(r.roblox_user_id, r.name);
    return out;
  }

  // ---------------------------------------------------------------- picks
  const picksOf = async (q, where) => (await q('play_picks').where(where)).map((p) => ({ game: p.game_id, user: p.roblox_user_id, team: p.team, star: !!p.star, at: Number(p.picked_at) }));
  const openFor = (g) => !g.started && !g.postponed && !g.final;

  /** team null = take the pick back. star true = the week's double. */
  async function pick({ user, gameId, team, star = false }) {
    const p = await player(user);
    const b = await book();
    const g = b.byId.get(String(gameId ?? ''));
    if (!g) fail('no_game', "That game isn't on the schedule.");
    if (g.postponed) fail('not_open', 'That game is postponed. You can pick it once it has a new time.');
    if (!openFor(g)) fail('locked', 'That game has started, so picks are locked.');
    if (team === null) {
      await db('play_picks').where({ game_id: g.id, roblox_user_id: p.id }).del();
      return { game: g, team: null };
    }
    if (![g.home, g.away].includes(team)) fail('bad_request', 'Pick one of the two teams.');
    if (p.teams.some((t) => t !== team && [g.home, g.away].includes(t))) fail('own_team', "You can't pick against your own team.");
    await db.transaction(async (trx) => {
      if (star) {
        const sameWeek = b.games.filter((x) => x.week === g.week && x.id !== g.id);
        const other = (await picksOf(trx, { season: b.season, roblox_user_id: p.id })).find((x) => x.star && sameWeek.some((y) => y.id === x.game));
        if (other) {
          if (!openFor(b.byId.get(other.game)) && !b.byId.get(other.game).postponed) fail('locked', "This week's double is on a game that has already started.");
          await trx('play_picks').where({ game_id: other.game, roblox_user_id: p.id }).update({ star: false });
        }
      }
      await trx('play_picks').insert({ game_id: g.id, roblox_user_id: p.id, season: b.season, team, star: !!star, picked_at: now() }).onConflict(['game_id', 'roblox_user_id']).merge();
    });
    return { game: g, team, star: !!star };
  }

  // ---------------------------------------------------------------- leaderboards
  /** Every award of Flickball Points this season: { user, stage, week, points, from, ... }. */
  async function ledger(b) {
    const graded = gradePicks(b.games, await picksOf(db, { season: b.season }));
    const perfect = perfectWeeks(b.games, graded, now()).map((x) => ({ ...x, points: POINTS.perfectWeek, from: 'perfect' }));
    return { graded, all: [...graded.map((x) => ({ ...x, from: 'pick' })), ...perfect, ...(await fantasy.rewards(b)).map((x) => ({ ...x, from: 'fantasy' }))] };
  }

  /** Adding up every league takes a moment, so it's kept as long as the games are, or until somebody does something. */
  function ledgerNow(b) {
    if (!cached || cached.led?.b !== b) {
      const led = ledger(b);
      if (!cached) return led;
      cached.led = { b, led };
      led.catch(() => { if (cached?.led?.led === led) cached.led = null; });
    }
    return cached.led.led;
  }

  /** board: season (everything) | playoffs | week. Same points = more right picks first, then the same rank. */
  async function board(which, b, led) {
    const week = weekOf(now());
    const rows = new Map();
    for (const x of led.all) {
      if (which === 'playoffs' && x.stage !== 'playoffs') continue;
      if (which === 'week' && x.week !== week) continue;
      const r = rows.get(x.user) ?? { id: x.user, points: 0, picks: 0, fantasy: 0, right: 0, wrong: 0 };
      if (x.from === 'pick' && !['right', 'wrong'].includes(x.result)) {
        rows.set(x.user, r);
        continue;
      }
      r.points += x.points;
      if (x.from === 'fantasy') r.fantasy += x.points;
      else r.picks += x.points;
      if (x.from === 'pick') r[x.result]++;
      rows.set(x.user, r);
    }
    const called = await names([...rows.keys()]);
    const list = [...rows.values()].map((r) => ({ ...r, name: called.get(r.id) ?? r.id })).sort((x, y) => y.points - x.points || y.right - x.right || x.wrong - y.wrong || (x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1));
    const same = (x, y) => x && x.points === y.points && x.right === y.right && x.wrong === y.wrong;
    list.forEach((r, i) => { r.rank = same(list[i - 1], r) ? list[i - 1].rank : i + 1; });
    return list;
  }

  const shown = (b, led, mine) => b.games
    .filter((g) => !g.postponed && g.at < now() + AHEAD)
    .map((g) => {
      const all = led.graded.filter((p) => p.game === g.id);
      const my = mine?.find((p) => p.game === g.id) ?? null;
      const outcome = my && led.graded.find((p) => p.game === g.id && p.user === my.user);
      return {
        id: g.id, at: g.at, week: g.week, stage: g.stage, homeId: g.home, awayId: g.away, primetime: g.primetime,
        open: openFor(g), final: g.final, winnerId: g.winner, void: g.final && (!g.winner || g.forfeit), score: g.score,
        // What others picked stays hidden until nobody can copy it.
        picks: openFor(g) ? null : { [g.home]: all.filter((p) => p.team === g.home).length, [g.away]: all.filter((p) => p.team === g.away).length },
        mine: my ? { teamId: my.team, star: my.star, result: outcome?.result ?? (openFor(g) ? 'waiting' : 'void'), points: outcome?.points ?? 0, upset: outcome?.upset ?? false } : null,
      };
    });

  const RULES = { points: POINTS, scoring: SCORING, field: FIELD, bench: BENCH, pickSeconds: PICK_SECONDS, rewardManagers: REWARD_MIN_MANAGERS, leagueNames: [NAME_A, NAME_B] };

  /** Everything the Hub's screen needs for one player. */
  async function view(user) {
    const s = await setup();
    if (!s.on) return { on: false };
    const p = await person(user);
    const b = await glance();
    const led = await ledgerNow(b);
    const mine = p ? await picksOf(db, { season: b.season, roblox_user_id: p.id }) : [];
    const games = shown(b, led, mine);
    const done = games.filter((g) => !g.open);
    const boards = {};
    for (const which of ['season', 'week', ...(s.playoffsStart !== null && now() >= s.playoffsStart ? ['playoffs'] : [])]) {
      const list = await board(which, b, led);
      boards[which] = { top: list.slice(0, TOP), me: p ? list.find((r) => r.id === p.id) ?? null : null, players: list.length };
    }
    return {
      on: true, now: now(), week: weekOf(now()), weekEndsAt: weekStart(weekOf(now()) + 1),
      season: { number: s.season, regularEnd: s.regularEnd, playoffsFirst: s.playoffsFirst, playoffsEnd: s.playoffsEnd },
      me: p ? { id: p.id, name: p.name, teamIds: p.teams } : null,
      games: [...done.slice(-12), ...games.filter((g) => g.open)],
      boards,
      fantasy: p ? { season: await fantasy.view(p.id, 'season', { b, names }), playoffs: await fantasy.view(p.id, 'playoffs', { b, names }) } : { season: null, playoffs: null },
      openLeagues: await fantasy.openLeagues(),
      // Where a season league drafted now would start, and the game its draft has to beat. No week until its games are released.
      nextStart: await fantasy.starts('season', s).then((x) => ({ week: x.released ? x.week : null, from: x.released ? weekName(x.week) : null, firstGameAt: x.firstGameAt, tooLate: x.week > s.regularLastWeek })),
      rules: { ...RULES, sizes: await fantasy.sizes(s) },
    };
  }

  /** The draft room's table. Too long to send with every view, and it only changes when a game or a draft ends. */
  async function players(user, stage) {
    if (!(await setup()).on) return { on: false };
    return { on: true, ...(await fantasy.players((await person(user))?.id, stage || 'season', await glance())) };
  }

  /** For the website: names, points and games. Nobody's own picks. */
  async function publicView() {
    const s = await setup();
    if (!s.on) return { on: false };
    const b = await glance();
    const led = await ledgerNow(b);
    const out = { on: true, updatedAt: now(), boards: {}, games: shown(b, led, null).map(({ mine, ...g }) => g).slice(-40) };
    for (const which of ['season', 'week', 'playoffs']) out.boards[which] = (await board(which, b, led)).slice(0, TOP);
    return out;
  }

  const ACTIONS = {
    pick: async (b) => {
      const teamName = async (code) => (await league.getTeam(code)).name;
      const r = await pick({ user: b.user, gameId: b.gameId, team: b.teamId ?? null, star: b.star === true });
      return r.team ? `You picked the ${await teamName(r.team)}${r.star ? " as this week's double" : ''}.` : 'Your pick is taken back.';
    },
    league_create: async (b, user) => {
      const l = await fantasy.create({ user, stage: b.stage, size: b.size, open: b.open === true, pickSeconds: b.pickSeconds, draftAt: b.draftAt, name: b.name });
      return `${l.name} is ready. Friends join with the code ${l.code}.`;
    },
    league_join: async (b, user) => `You're in ${(await fantasy.join({ user, code: b.code, leagueId: b.leagueId })).name}.`,
    league_leave: async (b, user) => ((await fantasy.leave({ user, leagueId: b.leagueId })).closed ? 'You left, and the empty league is closed.' : 'You left the league.'),
    league_kick: async (b, user) => (await fantasy.leave({ user, leagueId: b.leagueId, kick: b.managerId ?? '' }), 'They are out of the league.'),
    draft_start: async (b, user) => (await fantasy.startDraft({ user, leagueId: b.leagueId }), 'The draft is on.'),
    draft_time: async (b, user) => ((await fantasy.startDraft({ user, leagueId: b.leagueId, draftAt: b.draftAt ?? null })).at ? 'The draft starts by itself then.' : 'The draft time is taken off.'),
    draft_pick: async (b, user) => `You drafted ${(await fantasy.pick({ user, leagueId: b.leagueId, ref: b.ref })).name}.`,
    draft_queue: async (b, user) => (await fantasy.queue({ user, leagueId: b.leagueId, refs: b.refs }), 'Your list is saved.'),
    lineup: async (b, user) => (await fantasy.lineup({ user, leagueId: b.leagueId, f: b.refs, week: b.week }), 'Your lineup is saved.'),
    add: async (b, user) => {
      const r = await fantasy.add({ user, leagueId: b.leagueId, ref: b.ref, drop: b.dropRef });
      return `You added ${r.added} and dropped ${r.dropped}.`;
    },
    trade_offer: async (b, user) => {
      const r = await fantasy.offerTrade({ user, leagueId: b.leagueId, to: b.managerId, give: b.giveRef, get: b.getRef });
      return `Offer sent: ${r.give} for ${r.get}.`;
    },
    trade_answer: async (b, user) => ({ accepted: 'The trade is done.', declined: 'You turned the trade down.', withdrawn: 'Your offer is taken back.', void: "One of those players isn't on that team any more, so the trade is off." })[await fantasy.answerTrade({ user, tradeId: b.tradeId, accept: b.accept === true })],
  };
  async function act(body = {}) {
    if (!Object.hasOwn(ACTIONS, String(body.action))) fail('bad_request', `Unknown action "${String(body.action).slice(0, 40)}".`);
    const p = await player(body.user);
    const message = await ACTIONS[body.action](body, p.id);
    if (cached) cached.led = null;
    return message;
  }

  let timer = null;
  function start({ everyMs = 60_000, logger = console } = {}) {
    let busy = false;
    clearInterval(timer);
    timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      await fantasy.tick().catch((err) => logger.warn(`[play] ${err.message}`));
      busy = false;
    }, everyMs);
    timer.unref();
  }

  const boardNow = async (which) => {
    const b = await glance();
    return board(which, b, await ledgerNow(b));
  };
  return { setup, seasonName, configure, person, pick, view, players, publicView, act, board: boardNow, book, fantasy, start, stop: () => clearInterval(timer), today: () => dayText(leagueDay(now())) };
}
