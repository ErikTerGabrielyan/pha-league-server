// The rules of pick'ems and fantasy as numbers and pure functions: no database, no Discord.
// Everything Erik may want to tune is in the constants at the top.
import { dayText, leagueDay } from '../season-plan.js';
import { parseLeagueTime } from '../office.js';

/** Flickball Points. Nobody can buy, bet, lose or trade them. */
export const POINTS = {
  pick: 10, // a right pick
  playoffPick: 15,
  starTimes: 2, // the week's one starred pick
  upset: 5, // on top, when at most a third of the picks had the winner
  perfectWeek: 20, // every game of a week right
  matchup: 15, // a fantasy matchup won
  matchupTie: 5,
  title: 100,
  second: 50,
  third: 25,
};
export const UPSET_MIN_PICKS = 5;
export const PERFECT_MIN_GAMES = 3;
export const REWARD_MIN_MANAGERS = 4; // smaller fantasy leagues are for fun and give no Flickball Points

/** Fantasy points per stat. Set so a regular fielder and a regular goalkeeping both average about 15 a game. */
export const SCORING = { pts: 2, ast: 1.5, tka: 1.5, int: 1, to: -0.5, sv: 2, ga: -0.5, gkWin: 3 };
export const FIELD = 3; // fielders who count each week, like the three on the field
export const BENCH = 1;
export const ROUNDS = FIELD + BENCH + 1; // and one team's goalkeeping
export const SIZES = { min: 2, max: 8 };
export const PICK_SECONDS = [60, 8 * 3600];

const round1 = (x) => Math.round(x * 10) / 10;
const n = (v) => Number(v ?? 0);

/** Weeks run Monday to Sunday, league time. The number only has to go up by one each week. */
export const weekOf = (ms) => Math.floor((leagueDay(ms) - 4) / 7);
const starts = new Map();
export function weekStart(week) {
  if (!starts.has(week)) starts.set(week, parseLeagueTime(`${dayText(week * 7 + 4)} 00:00`));
  return starts.get(week);
}
export const weekName = (week) => dayText(week * 7 + 4);

export const fielderPoints = (l) => round1(n(l.pts) * SCORING.pts + n(l.ast) * SCORING.ast + n(l.tka) * SCORING.tka + n(l.int) * SCORING.int + n(l.to) * SCORING.to);
/** A team's goalkeeping in one game: everybody who stood in goal, added up. */
export const keepingPoints = (lines, won) => round1(lines.reduce((s, l) => s + n(l.sv) * SCORING.sv + n(l.ga) * SCORING.ga, won ? SCORING.gkWin : 0));

/** Whose turn pick number `overall` (from 1) is in a snake draft. */
export function onTheClock(order, overall) {
  const round = Math.floor((overall - 1) / order.length);
  const i = (overall - 1) % order.length;
  return order[round % 2 ? order.length - 1 - i : i];
}

/** Everyone meets everyone, a round a week. null = that manager plays against the average of the others. */
export function rounds(managers) {
  const t = managers.length % 2 ? [...managers, null] : [...managers];
  const out = [];
  for (let r = 0; r < t.length - 1; r++) {
    out.push(Array.from({ length: t.length / 2 }, (_, i) => [t[i], t[t.length - 1 - i]]).map(([a, b]) => (a === null ? [b, a] : [a, b])));
    t.splice(1, 0, t.pop());
  }
  return out;
}

/**
 * Every pick's outcome. games: from book.js. picks: rows of play_picks.
 * Returns [{ user, game, week, stage, result: 'right'|'wrong'|'void'|'waiting', points, star, upset }].
 */
export function gradePicks(games, picks) {
  const byId = new Map(games.map((g) => [g.id, g]));
  const valid = picks.filter((p) => byId.has(p.game)).map((p) => ({ ...p, g: byId.get(p.game) }))
    // A game played earlier than planned: a pick made once it was under way doesn't count.
    .filter((p) => !p.g.started || p.at < p.g.lockAt);
  const crowd = new Map();
  for (const p of valid) {
    const c = crowd.get(p.game) ?? { all: 0 };
    c.all++;
    c[p.team] = (c[p.team] ?? 0) + 1;
    crowd.set(p.game, c);
  }
  // A moved game can bring a second star into a week. The earliest one counts.
  const stars = new Map();
  for (const p of valid.filter((x) => x.star).sort((a, b) => a.g.at - b.g.at || (a.game < b.game ? -1 : 1))) {
    const k = `${p.user}|${p.g.week}`;
    if (!stars.has(k)) stars.set(k, p.game);
  }
  return valid.map((p) => {
    const { g } = p;
    const star = stars.get(`${p.user}|${g.week}`) === p.game;
    const out = { user: p.user, game: p.game, team: p.team, week: g.week, stage: g.stage, star, upset: false, points: 0 };
    if (!g.final) return { ...out, result: 'waiting' };
    if (!g.winner || g.forfeit) return { ...out, result: 'void' };
    if (g.winner !== p.team) return { ...out, result: 'wrong' };
    const c = crowd.get(p.game);
    const upset = c.all >= UPSET_MIN_PICKS && c[p.team] * 3 <= c.all;
    const base = g.stage === 'playoffs' ? POINTS.playoffPick : POINTS.pick;
    return { ...out, result: 'right', upset, points: base * (star ? POINTS.starTimes : 1) + (upset ? POINTS.upset : 0) };
  });
}

/** Users who got every game of a finished week right: [{ user, week, stage }]. */
export function perfectWeeks(games, graded, now) {
  const out = [];
  for (const week of new Set(games.map((g) => g.week))) {
    if (weekStart(week + 1) > now) continue;
    const all = games.filter((g) => g.week === week && !g.postponed);
    const counted = all.filter((g) => g.final && g.winner && !g.forfeit);
    if (all.some((g) => !g.final) || counted.length < PERFECT_MIN_GAMES) continue;
    const right = new Map();
    for (const p of graded) if (p.week === week && p.result === 'right') right.set(p.user, (right.get(p.user) ?? 0) + 1);
    const stage = counted.every((g) => g.stage === 'playoffs') ? 'playoffs' : 'season';
    for (const [user, c] of right) if (c === counted.length) out.push({ user, week, stage });
  }
  return out;
}
