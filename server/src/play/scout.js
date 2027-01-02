// What a manager wants to know about a player before drafting: past seasons, awards, what to expect, and the average
// draft position (ADP). The numbers are the Stats tab's own (src/stats.js); a player's full page is GET /v1/stats/player.
import { addUp } from '../stats.js';
import { BENCH, FIELD, ROUNDS, SCORING, onTheClock } from './rules.js';

const KEEP = 60_000;
const RECENT = 5; // only the league's last seasons say something about the next one
const STAR_GAMES = 6; // how many past games a star rating weighs against them
const HISTORY_GAMES = 14;
const TO_A_GAME = 5.5; // turnovers were only tracked lately; older seasons get the usual number
const UNIT = 15; // an average goalkeeping
const RUNS = 300;
const REAL_WEIGHT = 3; // the practice drafts count as this many real ones
const round1 = (x) => Math.round(x * 10) / 10;
const n = (v) => Number(v ?? 0);

/** Season lines of the Stats tab, per game. Each stat is averaged over the games it was tracked in. null without games. */
export function perGame(rows) {
  const list = [rows].flat().filter((r) => n(r.gp));
  if (!list.length) return null;
  const { per, shp } = { ...addUp(list, ['pts', 'ast', 'tka', 'int', 'to']), shp: shots(list) };
  const avg = (k) => per[k]?.avg ?? null;
  const points = ['pts', 'ast', 'tka', 'int', 'to'].reduce((s, k) => s + (avg(k) ?? (k === 'to' ? TO_A_GAME : 0)) * SCORING[k], 0);
  return { gp: list.reduce((s, r) => s + Number(r.gp), 0), ...Object.fromEntries(['pts', 'ast', 'tka', 'int', 'to'].map((k) => [k, avg(k) === null ? null : round1(avg(k))])), shp, fantasy: round1(points) };
}
function shots(list) {
  const t = addUp(list.filter((r) => r.fgm != null && r.fga != null), ['fgm', 'fga']);
  return t.fga ? round1((t.fgm / t.fga) * 100) : null;
}
const keeperGame = (l) => (n(l.gp) ? (n(l.sv) * SCORING.sv + n(l.ga) * SCORING.ga) / l.gp + SCORING.gkWin / 2 : null);

/** Average of a player's last two recent seasons, and over how many games. */
function recent(rows, seasons, points) {
  const last = rows.filter((r) => !r.test && n(r.gp) && seasons.includes(r.n));
  const used = last.filter((r) => [...new Set(last.map((x) => x.n))].slice(0, 2).includes(r.n));
  const gp = used.reduce((s, r) => s + n(r.gp), 0);
  return gp ? { gp, points: used.reduce((s, r) => s + points(r) * r.gp, 0) / gp } : null;
}

export function createScout({ stats, now = () => Date.now() }) {
  let kept = null;
  /** Stats pages of these players by ref, kept for a minute. */
  async function pages(people) {
    if (!kept || now() - kept.at >= KEEP || now() < kept.at) kept = { at: now(), map: new Map(), seasons: null };
    const k = kept;
    k.seasons ??= stats ? (await stats.leaders({ season: 'all' })).seasons.filter((s) => !s.test).map((s) => s.n).slice(0, RECENT + 1) : [];
    for (const p of people) {
      const key = `${p.ref}|${p.name}`;
      if (!k.map.has(key)) k.map.set(key, stats ? await stats.player({ id: p.ref.startsWith('n:') ? undefined : p.ref, name: p.name }).catch((err) => { if (err.code === 'no_player') return null; throw err; }) : null);
    }
    return { of: (p) => k.map.get(`${p.ref}|${p.name}`) ?? null, seasons: k.seasons };
  }

  /** What a player should score a game before this season's games are counted. */
  function prior(p, { of, seasons }) {
    const stars = p.stars === null ? 11 : 6 + 3 * p.stars;
    const page = of(p);
    // Goalkeepers are in the field stats too, with every game they spent in goal. Those say nothing about their field play.
    const inGoal = (r) => page.goal.seasons.some((g) => g.n === r.n && g.team === r.team && n(g.gp) * 2 >= n(r.gp));
    const past = page && recent(page.field.seasons.filter((r) => !inGoal(r)), seasons, (r) => perGame(r).fantasy);
    if (!past) return stars;
    const w = Math.min(past.gp, HISTORY_GAMES);
    return (stars * STAR_GAMES + past.points * w) / (STAR_GAMES + w);
  }

  /** A team's goalkeepers: who on the roster has stood in goal lately, most games first. */
  function keepers(roster, { of, seasons }) {
    return roster.map((p) => ({ p, page: of(p) })).map(({ p, page }) => ({ p, page, past: page && recent(page.goal.seasons, seasons, keeperGame) }))
      .filter((x) => x.past).sort((a, b) => b.past.gp - a.past.gp).slice(0, 3);
  }
  function unitPrior(roster, book) {
    const [first] = keepers(roster, book);
    if (!first) return UNIT;
    const w = Math.min(first.past.gp, HISTORY_GAMES);
    return (UNIT * STAR_GAMES * 2 + first.past.points * w) / (STAR_GAMES * 2 + w);
  }

  /** The condensed line of the draft room. */
  function line(p, roster, book) {
    if (p.kind === 'GK') {
      return { ref: p.ref, keepers: keepers(roster, book).map(({ p: k, page }) => {
        const r = page.goal.seasons.find((s) => !s.test && n(s.gp));
        return { ref: k.ref, name: k.name, season: r.season, gp: r.gp, sv: r.sv, ga: r.ga, svp: r.svp };
      }) };
    }
    const page = book.of(p);
    if (!page) return { ref: p.ref, seasons: 0, last: null, career: null, awards: [], titles: 0, allStar: 0, hof: false };
    const last = page.field.seasons.find((s) => !s.test && n(s.gp));
    const won = new Map();
    for (const a of page.awards) won.set(a.award, (won.get(a.award) ?? 0) + 1);
    return {
      ref: p.ref, seasons: page.seasons,
      last: last ? { season: last.season, ...perGame(last) } : null,
      career: perGame(page.field.seasons.filter((s) => !s.test)),
      awards: [...won].map(([award, count]) => ({ award, count })).sort((a, b) => b.count - a.count),
      titles: page.titles.length, allStar: Array.isArray(page.allStar) ? page.allStar.length : n(page.allStar), hof: !!page.hof,
    };
  }

  return { pages, prior, unitPrior, line };
}

/** The same numbers every time, so an ADP doesn't move when nothing did. */
function dice(seed) {
  let s = seed;
  const next = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  return () => next() + next() + next() - 1.5; // a bell around 0
}

/**
 * Practice drafts: every manager takes who helps them most, each with their own idea of what a player is worth.
 * players: [{ ref, kind, projected }]. Returns Map ref -> average pick; someone never picked counts as the pick after the last.
 */
export function practiceAdp(players, managers, runs = RUNS) {
  const roll = dice(20270201);
  const order = Array.from({ length: managers }, (_, i) => i);
  const picks = Math.min(managers * ROUNDS, players.length);
  const spare = (kind, count) => {
    const list = players.filter((p) => p.kind === kind).map((p) => p.projected).sort((a, b) => b - a);
    return list[Math.min(count, list.length) - 1] ?? 0;
  };
  const free = { F: spare('F', managers * (FIELD + BENCH)), GK: spare('GK', managers) };
  const total = new Map(players.map((p) => [p.ref, 0]));
  for (let run = 0; run < runs; run++) {
    const left = new Map(players.map((p) => [p.ref, p]));
    const has = order.map(() => ({ F: 0, GK: 0 }));
    for (let overall = 1; overall <= picks; overall++) {
      const mine = has[onTheClock(order, overall)];
      let best = null;
      for (const p of left.values()) {
        if (mine[p.kind] >= (p.kind === 'GK' ? 1 : FIELD + BENCH)) continue;
        const gain = (p.projected * (1 + 0.2 * roll()) - free[p.kind]) * (p.kind === 'F' && mine.F >= FIELD ? 0.5 : 1);
        if (!best || gain > best.gain) best = { p, gain };
      }
      if (!best) continue;
      mine[best.p.kind]++;
      left.delete(best.p.ref);
      total.set(best.p.ref, total.get(best.p.ref) + overall);
    }
    for (const ref of left.keys()) total.set(ref, total.get(ref) + picks + 1);
  }
  return new Map([...total].map(([ref, t]) => [ref, t / runs]));
}

/** drafts: one Map ref -> overall pick per finished draft, with .picks = how many were made. */
export function blendAdp(practice, drafts) {
  return new Map([...practice].map(([ref, avg]) => [ref, round1((avg * REAL_WEIGHT + drafts.reduce((s, d) => s + (d.get(ref) ?? d.picks + 1), 0)) / (REAL_WEIGHT + drafts.length))]));
}
