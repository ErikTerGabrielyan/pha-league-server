// The Game of the Week: one game picked each Monday at noon (league time) from that week's schedule, and shown by the
// bot, the hub and the website. Once picked it stays, so it says the same thing everywhere all week. It's picked again
// only if that game is cancelled, postponed or moved to another week. Staff can choose another with /media feature.
//
// The pick weighs how good both teams are, how even they are, and the best player on each side (src/watch.js).
// While there are few results, the star ratings on the rosters stand in for the records.
import { LeagueError, notPlayedYet } from './league.js';
import { dayText, leagueDay } from './season-plan.js';
import { leagueClock } from './media-desk.js';

const MIN = 60_000, HOUR = 60 * MIN;
const SETTLE_MS = 30 * MIN; // staff may still be adding games
const PICK_HOUR = 12;
const KEY = 'featured_games';
const TTL = 60_000;

/** The Monday of the week a moment is in, as leagueDay counts days. */
export const weekOf = (ms) => {
  const d = leagueDay(ms);
  return d - ((d + 3) % 7);
};
const nth = (i) => `${i}${i % 10 === 1 && i !== 11 ? 'st' : i % 10 === 2 && i !== 12 ? 'nd' : i % 10 === 3 && i !== 13 ? 'rd' : 'th'}`;

/** Best game first. matchups: storylines.matchup() results, each side with `roster` (average star rating, or null). */
export function rankGames(matchups) {
  const best = Math.max(0, ...matchups.flatMap((m) => Object.values(m.sides).map((s) => (s.star?.current ? s.star.score : 0))));
  const quality = (s) => {
    const record = (s.w + 1) / (s.gp + 2);
    const known = Math.min(s.gp, 5) / 5;
    return known * record + (1 - known) * (0.5 * record + 0.5 * ((s.roster ?? 2.5) / 5));
  };
  return matchups
    .map((m) => {
      const [a, h] = [m.sides[m.away], m.sides[m.home]];
      const [qa, qh] = [quality(a), quality(h)];
      // Averages from different old seasons don't compare, so until a player has played this one their rating counts.
      const star = (s) => (!s.star ? 0 : s.star.current ? (best ? s.star.score / best : 0) : (s.star.stars ?? 2.5) / 5);
      return { m, score: 50 * ((qa + qh) / 2) + 20 * (1 - Math.abs(qa - qh)) + 30 * ((star(a) + star(h)) / 2) };
    })
    .sort((x, y) => y.score - x.score || x.m.startsAt - y.m.startsAt || (x.m.id < y.m.id ? -1 : 1));
}

export function createFeatured({ db, league, storylines, settings, now = () => Date.now() }) {
  let cache = null;

  async function season() {
    const { number } = await league.currentSeason();
    const row = await db('seasons').where({ number }).first();
    return { number, test: !!row?.is_test };
  }
  const saved = async () => (await settings.get(KEY)) ?? {};
  async function save(week, pick) {
    const all = { ...(await saved()), [dayText(week)]: pick };
    if (!pick) delete all[dayText(week)];
    // Only the last few weeks are worth keeping.
    await settings.set(KEY, Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 8)));
    cache = null;
  }

  /** This season's games still to play in a week, leaving out ones with a team that left. */
  async function candidates(week, s) {
    const active = new Set((await league.listTeams()).map((t) => t.code));
    const rows = await db('games').where({ season: s.number, status: 'scheduled' }).where('starts_at', '>', now()).where('starts_at', '<', now() + 15 * 24 * HOUR).where(notPlayedYet(db)).orderBy('starts_at');
    return rows.filter((g) => weekOf(Number(g.starts_at)) === week && active.has(g.home) && active.has(g.away));
  }

  async function matchup(g) {
    const m = await storylines.matchup(g, { until: now() });
    for (const code of [m.away, m.home]) {
      const rated = (await league.activeRoster(Number(g.season), code)).map((p) => p.stars).filter((x) => x !== null).sort((a, b) => b - a).slice(0, 4);
      m.sides[code].roster = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
    }
    return m;
  }

  /** The saved pick's game, and its result once it's played. Null when the game is off or went to another week. */
  async function gameFor(week, pick, s) {
    const g = pick && (await db('games').where({ id: pick.gameId, season: s.number }).first());
    if (!g) return null;
    const result = g.status === 'final' ? g : await db('games').where({ schedule_id: g.id, status: 'final' }).first();
    if (!result && g.status !== 'live' && (g.status !== 'scheduled' || weekOf(Number(g.starts_at)) !== week)) return null;
    return { g, result };
  }

  /** Runs every minute: makes this week's pick when it's time, and makes it again if that game is off. */
  async function refresh() {
    const s = await season();
    if (s.test) return null;
    const week = weekOf(now());
    const pick = (await saved())[dayText(week)] ?? null;
    if (pick && (await gameFor(week, pick, s))) return pick;
    if (!pick && leagueDay(now()) === week && leagueClock(now()).hour < PICK_HOUR) return null;
    const games = await candidates(week, s);
    if (!games.length) {
      if (pick) await save(week, null);
      return null;
    }
    const settled = now() - Math.max(...games.map((g) => Number(g.updated_at))) >= SETTLE_MS;
    if (!pick && !settled && Number(games[0].starts_at) - now() > 2 * HOUR) return null;
    const list = [];
    for (const g of games) list.push(await matchup(g));
    const next = { gameId: rankGames(list)[0].m.id, by: 'auto' };
    await save(week, next);
    return next;
  }

  /** /media feature: staff's own choice for the week that game is in. No game = this week goes back to the automatic pick. */
  async function choose(gameId) {
    const s = await season();
    if (!gameId) {
      await save(weekOf(now()), null);
      return null;
    }
    const g = await db('games').where({ id: String(gameId), season: s.number, status: 'scheduled' }).where('starts_at', '>', now()).where(notPlayedYet(db)).first();
    if (!g) throw new LeagueError('no_game', "I can't find that game among the ones still to play.");
    await save(weekOf(Number(g.starts_at)), { gameId: g.id, by: 'staff' });
    return g;
  }

  /** This week's pick with everything a picture needs, or null. m.result is set once the game has been played. */
  async function current() {
    if (cache && now() - cache.at < TTL && now() >= cache.at) return cache.m;
    const s = await season();
    const week = weekOf(now());
    const pick = s.test ? null : (await saved())[dayText(week)];
    const found = pick ? await gameFor(week, pick, s) : null;
    const m = found ? await describe(found.g, found.result) : null;
    cache = { at: now(), m };
    return m;
  }

  /** What current() gives, for any game. */
  async function describe(g, result = null) {
    const m = await matchup(g);
    const table = ((await league.publicLeague()).seasons.find((x) => Number(x.n) === Number(g.season))?.standings ?? []).map((r) => r.team);
    const active = new Set((await league.listTeams()).map((t) => t.code));
    const order = table.filter((t) => active.has(t));
    const places = {};
    for (const code of [m.away, m.home]) {
      places[code] = m.sides[code].gp && order.includes(code) ? order.indexOf(code) + 1 : 0;
      m.sides[code].place = places[code] ? nth(places[code]) : null;
    }
    m.week = g.week === null || g.week === undefined ? null : Number(g.week);
    m.status = result ? 'final' : g.status;
    m.result = result ? { [result.away]: Number(result.away_score), [result.home]: Number(result.home_score) } : null;
    m.top = [places[m.away], places[m.home]].sort().join() === '1,2';
    return m;
  }

  /** For the hub and the website. */
  async function view() {
    const m = await current();
    if (!m) return null;
    const side = (code) => {
      const s = m.sides[code];
      const { id, name, stars, pos, season: from, gp, stats } = s.star ?? {};
      return { id: code, name: m.teams[code].name, record: s.gp ? s.record : null, place: s.place, score: m.result?.[code] ?? null, player: s.star ? { id, name, stars, pos, season: from, games: gp, perGame: stats } : null };
    };
    return { title: 'Game of the Week', gameId: m.id, at: m.startsAt, week: m.week, venue: m.venue, status: m.status, away: side(m.away), home: side(m.home), image: '/media/game-of-the-week.png' };
  }

  /** True when this game is the week's pick, for the tag on its other graphics. */
  const is = async (gameId) => {
    const s = await saved();
    return Object.values(s).some((p) => p.gameId === String(gameId));
  };

  return { refresh, choose, current, describe, view, is };
}
