// Turns the analytics answers into data for the picture templates (media/templates/analytics-map.html, analytics-table.html).
const signed = (v) => (v > 0 ? `+${v}` : String(v));

/** kind 'shots' or 'saves'. p: createAnalytics().player()'s answer. null when there is nothing to draw. */
export function mapCard(p, kind, { stage, teams, sample = false }) {
  const map = kind === 'saves' ? p.saveMap : p.shotMap;
  if (!map) return null;
  const s = p.shooting, k = p.keeping;
  const tiles = kind === 'saves'
    ? k && [
        { k: 'Goals prevented', note: 'against shots this hard, next to an average keeper', v: signed(k.prevented), big: true },
        { k: 'Saves', note: `${k.shots} shots on goal`, v: k.saves },
        { k: 'Save %', v: `${k.savePct}%` },
        { k: 'An average keeper', note: 'facing the same shots', v: `${k.expectedSavePct}%` },
      ]
    : s && [
        { k: 'Goals over expected', note: 'next to an average shooter taking the same shots', v: signed(s.over), big: true },
        { k: 'Goals', note: `${s.shots} shots, ${s.pts} points`, v: s.goals },
        { k: 'Shooting', v: `${s.pct}%` },
        { k: 'Shot difficulty', note: 'out of 100, higher is harder', v: s.difficulty },
        ...(p.pressure?.tight ? [{ k: 'Under pressure', note: `${p.pressure.tight.shots} shots with a defender within 12 studs`, v: `${p.pressure.tight.pct}%` }] : []),
      ];
  if (!tiles) return null;
  return { kind, stage, sample, name: p.name, team: p.team, teams, tags: p.tags.filter((t) => (kind === 'saves') === (t === 'Brick Wall')), tiles, zones: map.zones, shots: map.shots };
}

export function combosCard(c, { stage, teams, sample = false, top = 8 }) {
  const word = { 2: 'duos', 3: 'trios', 4: 'lines' }[c.size];
  const rows = c.combos.slice(0, top).map((r) => ({ ...r, who: r.players.join(c.size === 4 ? ', ' : '  +  ') }));
  if (!rows.length) return null;
  return {
    kind: 'Plus/minus', title: `Best ${word}`, sub: 'How much a team outscores opponents while these players share the field, per 20-minute game.', stage, sample, teams, who: 'Together',
    columns: [{ k: 'perGame', name: 'Per game', main: true, sign: true }, { k: 'pf', name: 'For' }, { k: 'pa', name: 'Against' }, { k: 'net', name: 'Total', sign: true }, { k: 'minutes', name: 'Minutes' }].map((x) => (c.size === 4 && ['pf', 'pa'].includes(x.k) ? null : x)).filter(Boolean),
    bar: c.size === 2 ? { k: 'perGame', max: Math.max(10, ...rows.map((r) => Math.abs(r.perGame))), mid: 0 } : null,
    rows, foot: `At least ${c.minutes} minutes together`,
  };
}

export function usageCard(a, { stage, teams, sample = false, top = 10 }) {
  const rows = a.players.filter((r) => r.usage).sort((x, y) => y.usage.usg - x.usage.usg).slice(0, top).map((r) => ({ team: r.team, who: r.name, ...r.usage }));
  if (!rows.length) return null;
  return {
    kind: 'Usage', title: 'Who runs the offense', sub: "Usage is a player's share of the team's shots and turnovers while on the field. An even split is about 33%.", stage, sample, teams,
    columns: [{ k: 'usg', name: 'Usage', main: true, unit: '%' }, { k: 'shots', name: 'Shots', unit: '%' }, { k: 'points', name: 'Points', unit: '%' }, { k: 'assists', name: 'Assists', unit: '%' }, { k: 'minutes', name: 'Minutes' }],
    bar: { k: 'usg', max: 60, mark: 33 }, rows, foot: `At least ${a.min.usage} minutes · the line marks an even split`,
  };
}
