// FBL PER: the one formula every part of the league uses (API, Discord posts, graphics). docs/PER.md explains it.
// media/templates/lib.js carries a browser copy of value()/per(); test/per.test.js keeps the two the same.

export const WEIGHTS = { pts: 2.7, ast: 1.6, tka: 1.6, int: 1.6, to: -1.6, miss: -0.8, sv: 2.5, ga: -1.5 };
// PER is value per 20 minutes x SCALE, so an average player reads about 13 and 20 over a season is an MVP year.
export const SCALE = 0.85;
export const GAME_MIN_FLOOR = 8; // a 2-minute cameo is counted as 8 minutes, so it can't read 80
export const SEASON_MIN_MINUTES = 40; // playing time before a season or career PER is shown
// Above KNEE the number bends toward CAP, so the best single games read 27 to 30.
export const KNEE = 20;
export const CAP = 30;

const n = (x) => Number(x) || 0;

/** One stat line's (or a season total's) worth. Accepts sm/sa or the site's fgm/fga. */
export function value(p) {
  const made = p.sm ?? p.fgm, took = p.sa ?? p.fga;
  const miss = Math.max(0, n(took) - n(made));
  return WEIGHTS.pts * n(p.pts) + WEIGHTS.ast * n(p.ast) + WEIGHTS.tka * n(p.tka) + WEIGHTS.int * n(p.int)
    + WEIGHTS.to * n(p.to) + WEIGHTS.miss * miss + WEIGHTS.sv * n(p.sv) + WEIGHTS.ga * n(p.ga);
}

/** Bend the top toward CAP. Below KNEE nothing changes. */
export function soften(x) {
  return x <= KNEE ? x : KNEE + (CAP - KNEE) * (1 - Math.exp(-(x - KNEE) / (CAP - KNEE)));
}

const round1 = (x) => Math.round(x * 10) / 10;

/** PER for one game's line. null without minutes. */
export function gamePer(p) {
  const min = n(p.min);
  if (!min) return null;
  return round1(soften((SCALE * value(p) * 20) / Math.max(min, GAME_MIN_FLOOR)));
}

// A season row can get a PER only when it has minutes, and for field play turnovers and shots too: older sheets
// without them would read every miss and turnover as zero.
// Rows added up from games carry perValue/perMin: the same worth and minutes, but only from games saved with minutes
// (a line saved at 0:00 would add points with no time to them). Older rows use their own totals.
const parts = (r) => (r.perMin != null ? { v: n(r.perValue), min: n(r.perMin) } : { v: value(r), min: n(r.min) });
export const tracked = (r, keeper) => parts(r).min > 0 && (keeper ? r.sv != null && r.ga != null : r.to != null && (r.sa ?? r.fga) != null);
const fromTotals = (v, min, minMinutes) => (min >= minMinutes && min > 0 ? round1(soften((SCALE * v * 20) / min)) : null);

/** PER for one season row of /public/league (players[].f or players[].gk). null when untracked or under 40 minutes. */
export function rowPer(r, keeper = false, { minMinutes = SEASON_MIN_MINUTES } = {}) {
  if (!tracked(r, keeper)) return null;
  const { v, min } = parts(r);
  return fromTotals(v, min, minMinutes);
}

/**
 * PER over several season rows: field play, keeping, and both together ("all", what a player's PER is when only one
 * number fits). Only tracked rows count, so a career PER covers the seasons that had the stats for it.
 */
export function totalPer(fRows = [], gkRows = [], { minMinutes = SEASON_MIN_MINUTES } = {}) {
  const sum = (rows, keeper) => rows.filter((r) => tracked(r, keeper)).reduce((o, r) => { const x = parts(r); return { v: o.v + x.v, min: o.min + x.min }; }, { v: 0, min: 0 });
  const f = sum(fRows, false), g = sum(gkRows, true);
  // games where they kept and played the field count only in "all"
  const split = [...fRows, ...gkRows].reduce((o, r) => ({ v: o.v + n(r.perSplitValue), min: o.min + n(r.perSplitMin) }), { v: 0, min: 0 });
  return { f: fromTotals(f.v, f.min, minMinutes), gk: fromTotals(g.v, g.min, minMinutes), all: fromTotals(f.v + g.v + split.v, f.min + g.min + split.min, minMinutes) };
}
