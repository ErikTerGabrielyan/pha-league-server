// Is the season fair so far: as many home as away games for every team, and at least one primetime game each.
// Counts everything on the schedule, played or not, released or not, so only league staff may see it.

/** Map team -> { home, away, primetime }, and whether this season has primetime games at all. */
export async function tally(db, season) {
  const rows = await db('games').where({ season }).select('id', 'home', 'away', 'primetime', 'schedule_id');
  const ids = new Set(rows.map((g) => g.id));
  const teams = new Map();
  let any = false;
  for (const g of rows) {
    if (g.schedule_id && ids.has(g.schedule_id)) continue; // the result of a game that is in the list already
    any ||= !!g.primetime;
    for (const side of ['home', 'away']) {
      const t = teams.get(g[side]) ?? { home: 0, away: 0, primetime: 0 };
      t[side]++;
      if (g.primetime) t.primetime++;
      teams.set(g[side], t);
    }
  }
  return { teams, any };
}

const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** What isn't fair, one sentence a team. was: an earlier tally; then only what got worse since. name: code -> team name. */
export function unfair(now, { was = null, name = (c) => c } = {}) {
  const out = [];
  for (const [code, t] of now.teams) {
    const old = was?.teams.get(code);
    const off = Math.abs(t.home - t.away);
    if (off > 1 && (!was || off > Math.abs((old?.home ?? 0) - (old?.away ?? 0)))) out.push(`${name(code)} ${was ? 'now ' : ''}have ${s(t.home, 'home game')} and ${t.away} away.`);
    if (!t.primetime && (was ? old?.primetime : now.any)) out.push(`${name(code)} ${was ? 'no longer have a' : 'have no'} primetime game.`);
  }
  return out;
}
