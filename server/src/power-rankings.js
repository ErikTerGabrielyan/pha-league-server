// The weekly power rankings: one ladder of every team, saved each Monday so a move up or down is a real one.
//
// The order comes only from this score out of 100, never from a writer:
//   50 for win rate + 30 for average margin (10 a game or better is full marks) + 20 for opponents' win rate
// Every team also counts two even games it never played, so one lucky night in week 1 doesn't decide the ladder
// and a team that hasn't played yet sits in the middle.
import { winnerOf } from './league.js';
import { weekOf } from './featured.js';
import { dayText } from './season-plan.js';

const EVEN = 2;
const MAX_MARGIN = 10;
const WEEK = 7 * 24 * 3600_000;
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

/** games: finals, oldest first. teams: [{ code, name }]. before: Map(code -> last rank), for ties. */
export function rankTeams(games, teams, before = new Map()) {
  const rows = new Map(teams.map((t) => [t.code, { code: t.code, name: t.name, w: 0, l: 0, t: 0, pd: 0, opp: [] }]));
  for (const g of games) {
    const won = winnerOf(g);
    for (const [me, them, side, diff] of [[g.home, g.away, 'home', g.home_score - g.away_score], [g.away, g.home, 'away', g.away_score - g.home_score]]) {
      const r = rows.get(me);
      if (!r) continue;
      r[won === side ? 'w' : won ? 'l' : 't']++;
      r.pd += diff;
      if (rows.has(them)) r.opp.push(them);
    }
  }
  const rate = (r) => (r.w + r.t / 2 + EVEN / 2) / (r.w + r.l + r.t + EVEN);
  for (const r of rows.values()) {
    const margin = Math.max(-MAX_MARGIN, Math.min(MAX_MARGIN, r.pd / (r.w + r.l + r.t + EVEN)));
    const opp = (r.opp.reduce((s, c) => s + rate(rows.get(c)), 0) + EVEN / 2) / (r.opp.length + EVEN);
    r.score = 50 * rate(r) + 15 * (margin / MAX_MARGIN + 1) + 20 * opp;
  }
  return [...rows.values()]
    .sort((a, b) => b.score - a.score || (before.get(a.code) ?? 99) - (before.get(b.code) ?? 99) || (a.name < b.name ? -1 : 1))
    .map((r, i) => ({ code: r.code, name: r.name, rank: i + 1, score: Math.round(r.score), record: `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`, pd: r.pd }));
}

/** What a team did in these games, in plain words: "Swept Northern 3-0 and lost to Toronto 9-13". */
function weekText(games, code, short) {
  const by = new Map();
  for (const g of games) {
    if (g.home !== code && g.away !== code) continue;
    const them = g.home === code ? g.away : g.home;
    const o = by.get(them) ?? { w: 0, l: 0, t: 0, scores: [] };
    const won = winnerOf(g);
    o[!won ? 't' : g[won] === code ? 'w' : 'l']++;
    o.scores.push(g.home === code ? `${g.home_score}-${g.away_score}` : `${g.away_score}-${g.home_score}`);
    by.set(them, o);
  }
  const parts = [...by].map(([c, o]) => {
    const n = o.w + o.l + o.t, them = short(c);
    if (n === 1) return `${o.w ? 'beat' : o.l ? 'lost to' : 'tied'} ${them} ${o.scores[0]}`;
    if (o.w === n) return `swept ${them} ${n}-0`;
    if (o.l === n) return n === 2 ? `lost twice to ${them}` : `lost all ${n} to ${them}`;
    return `went ${o.w}-${o.l}${o.t ? `-${o.t}` : ''} against ${them}`;
  });
  return list(parts);
}

const sentence = (s) => (s ? `${s[0].toUpperCase()}${s.slice(1)}.` : '');

/** Adds last week's rank, the move and why. prev: last saved ladder, or null the first time. */
export function explain(rows, prev, weekGames, short) {
  const was = new Map((prev ?? []).map((r) => [r.code, r.rank]));
  return rows.map((r) => {
    const last = was.get(r.code) ?? null;
    const move = last === null ? 0 : last - r.rank;
    const passed = rows.filter((o) => last !== null && was.has(o.code) && was.get(o.code) < last && o.rank > r.rank).map((o) => short(o.code));
    const passedBy = rows.filter((o) => last !== null && was.has(o.code) && was.get(o.code) > last && o.rank < r.rank).map((o) => short(o.code));
    const played = weekText(weekGames, r.code, short);
    const why = [
      played ? sentence(played) : prev ? 'No games this week.' : 'Yet to play.',
      move > 0 && passed.length ? `Jumped ${list(passed.slice(0, 3))}.` : move < 0 && passedBy.length ? `Passed by ${list(passedBy.slice(0, 3))}.` : '',
    ].filter(Boolean).join(' ');
    return { ...r, last, move, isNew: !!prev && last === null, why };
  });
}

export function createRankings({ db, league, storylines }) {
  const saved = async (season, week) => (await db('power_rankings').where({ season, week }).orderBy('rank')).map((r) => ({ code: r.team, rank: Number(r.rank), score: Number(r.score) }));

  /** The ladder at a moment. prev: what to compare with; left out, it's the last one saved before this week. */
  async function ladder({ season, until, since = until - WEEK, prev }) {
    const teams = await league.listTeams();
    const active = new Set(teams.map((t) => t.code));
    const games = (await storylines.finals(season, until)).filter((g) => active.has(g.home) && active.has(g.away));
    const week = dayText(weekOf(until));
    if (prev === undefined) {
      const last = await db('power_rankings').where({ season }).andWhere('week', '<', week).max({ week: 'week' }).first();
      prev = last?.week ? await saved(season, last.week) : null;
    }
    const before = new Map((prev ?? []).map((r) => [r.code, r.rank]));
    const city = Object.fromEntries(teams.map((t) => [t.code, t.city || t.name.split(' ').slice(0, -1).join(' ') || t.name]));
    const short = (c) => city[c] ?? c;
    return { season, week, games: games.length, rows: explain(rankTeams(games, teams, before), prev, games.filter((g) => g.at > since), short), first: !prev };
  }

  /** Save this week's ladder once. A later correction to a game moves next week's ladder, not one already published. */
  async function save(l, now = Date.now()) {
    await db('power_rankings')
      .insert(l.rows.map((r) => ({ season: l.season, week: l.week, team: r.code, rank: r.rank, last_rank: r.last, score: r.score, record: r.record, why: r.why.slice(0, 300), created_at: now })))
      .onConflict(['season', 'week', 'team'])
      .ignore();
  }

  return { ladder, save, saved };
}
