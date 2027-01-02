// The player to watch on each team, with their averages per game. Used by every picture and page that shows a game
// before it's played: the game of the week, game day, starting soon, tip-off, the hub and the website.
//
// Who it is: the best per-game line this season among players who have been in at least a third of the team's games.
// Before anyone has played, the highest star rating on the roster, with the averages from the last season they played.
import { LeagueError } from './league.js';
import { addUp, createStats } from './stats.js';
import { totalPer } from './per.js';

const MIN_PAST_GAMES = 3; // an older season needs this many games to say anything about a player
const FIELD = ['gp', 'pts', 'ast', 'tka', 'int'];
const GOAL = ['gp', 'sv', 'ga', 'ast'];
const n = (v) => Number(v ?? 0);
const round1 = (v) => Math.round(v * 10) / 10;

/** One season of a player's page as a line: { gp, pos, score, stats: [{ key, label, value }] }, or null if they didn't play. */
export function lineOf(field, goal) {
  const f = addUp(field, FIELD);
  const g = addUp(goal, GOAL);
  const gp = Math.max(n(f.gp), n(g.gp));
  if (!gp) return null;
  const per = (o, k) => o.per[k]?.avg ?? null;
  // Goalkeepers are in the field stats too, so a goalkeeper is someone with more saves than everything else.
  const keeps = n(g.sv) > n(f.pts) + n(f.ast) + n(f.tka) + n(f.int);
  // The same weights as Players of the Week.
  const score = n(per(f, 'pts')) + 0.8 * n(per(f, 'ast') ?? per(g, 'ast')) + 0.45 * (n(per(f, 'tka')) + n(per(f, 'int'))) + 0.5 * n(per(g, 'sv')) - 0.25 * n(per(g, 'ga'));
  const cells = keeps
    ? [['sv', 'Saves', per(g, 'sv')], ['svp', 'Save %', g.ga !== null && g.sv + g.ga > 0 ? Math.round((g.sv / (g.sv + g.ga)) * 100) : null], ['ga', 'Goals allowed', per(g, 'ga')], ['ast', 'Assists', per(g, 'ast') ?? per(f, 'ast')]]
    : [['pts', 'Points', per(f, 'pts')], ['ast', 'Assists', per(f, 'ast')], ['tka', 'Takeaways', per(f, 'tka')], ['int', 'Interceptions', per(f, 'int')]];
  cells.push(['per', 'PER', totalPer(field, goal).all]); // src/per.js: null (left out) until 40 tracked minutes
  // A stat nobody tracked that season is left out, not shown as 0.
  return { gp, pos: keeps ? 'GK' : 'F', score, stats: cells.filter(([, , v]) => v !== null).map(([key, label, v]) => ({ key, label, value: round1(v) })) };
}

export function createWatch({ league, stats = createStats({ league }) }) {
  async function pageOf(p) {
    try {
      return await stats.player({ id: p.robloxUserId, name: p.name });
    } catch (err) {
      if (err instanceof LeagueError) return null; // nobody by that name has played yet
      throw err;
    }
  }

  /** teamGames: how many the team has played this season. { id, name, stars, season, current, gp, pos, score, stats } or null. */
  async function star(season, team, teamGames = 0) {
    const roster = await league.activeRoster(season, team);
    const people = [];
    for (const p of roster) {
      const page = await pageOf(p);
      const rows = (part, s) => (page?.[part].seasons ?? []).filter((r) => r.n === s);
      const now = lineOf(rows('field', season), rows('goal', season));
      people.push({ p, page, now, rows });
    }
    const out = ({ p, page }, line, label, current) => ({ id: p.robloxUserId ?? page?.id ?? null, name: p.name, stars: p.stars, season: label, current, gp: line?.gp ?? 0, pos: line?.pos ?? null, score: line?.score ?? 0, stats: line?.stats ?? [] });
    const byName = (a, b) => (a.p.name.toLowerCase() < b.p.name.toLowerCase() ? -1 : 1);

    const regulars = people.filter((x) => x.now && x.now.score > 0 && x.now.gp >= teamGames / 3);
    if (regulars.length) {
      const best = regulars.sort((a, b) => b.now.score - a.now.score || byName(a, b))[0];
      return out(best, best.now, null, true);
    }

    for (const x of people) {
      for (const s of [...new Set([...(x.page?.field.seasons ?? []), ...(x.page?.goal.seasons ?? [])].filter((r) => !r.test && r.n !== season).map((r) => r.n))]) {
        const line = lineOf(x.rows('field', s), x.rows('goal', s));
        if (!line || line.gp < MIN_PAST_GAMES || !line.stats.length) continue;
        const short = [...x.rows('field', s), ...x.rows('goal', s)][0].season;
        x.past = { line, label: String(short).replace(/^S(\d+)$/, 'Season $1') };
        break; // the page lists the newest season first
      }
    }
    // A coach or owner with a star rating plays too.
    const players = people.filter((x) => x.p.role === 'P' || x.p.stars !== null);
    const best = (players.length ? players : people).sort((a, b) => n(b.p.stars) - n(a.p.stars) || n(b.past?.line.score) - n(a.past?.line.score) || byName(a, b))[0];
    return best ? out(best, best.past?.line, best.past?.label ?? null, false) : null;
  }

  return { star };
}
