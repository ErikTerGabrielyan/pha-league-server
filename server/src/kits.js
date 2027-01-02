// Which jersey each team wears in a game: home for the home team and away for the away team. In a primetime game a team
// can choose its alternate or color rush instead. kits.json lists the jerseys that exist in the arena and which ones are
// too alike to tell apart on the court. Both come from the arena's own shirts: see docs/JERSEYS.md.
import { readFileSync } from 'node:fs';

const { kits: KITS, alike: ALIKE } = JSON.parse(readFileSync(new URL('./kits.json', import.meta.url), 'utf8'));
export const JERSEYS = { home: 'Home', away: 'Away', alternate: 'Alternate', color_rush: 'Color rush' };
export const SPECIAL = ['alternate', 'color_rush'];

// What to wear when the two normal jerseys look alike, best first: the home team's alternate, else the visitors change.
const INSTEAD = [
  { home: 'alternate', away: 'away' },
  { home: 'home', away: 'home' },
  { home: 'home', away: 'alternate' },
];

const pairs = new Set(Object.entries(ALIKE).flatMap(([a, list]) => list.split(' ').flatMap((b) => [`${a} ${b}`, `${b} ${a}`])));
/** Every team has home and away. Teams that aren't in the list yet have only those. */
export const hasKit = (team, jersey) => ['home', 'away'].includes(jersey) || !!KITS[team]?.includes(jersey);
export const specialKits = (team) => SPECIAL.filter((j) => hasKit(team, j));
/** Are two teams hard to tell apart in these jerseys? */
export const looksAlike = (teamA, jerseyA, teamB, jerseyB) => pairs.has(`${teamA}:${jerseyA} ${teamB}:${jerseyB}`);

/** Every [homeJersey, awayJersey] of two teams that is too hard to tell apart, from the jerseys they have. */
export const alikePairs = (home, away) => {
  const has = (team) => Object.keys(JERSEYS).filter((j) => hasKit(team, j));
  return has(home).flatMap((h) => has(away).filter((a) => looksAlike(home, h, away, a)).map((a) => [h, a]));
};

/** g: a games row or { home, away, primetime, homeJersey, awayJersey }. Returns { home, away }: what each side wears. */
export function jerseysFor(g) {
  const chosen = (team, j) => (g.primetime && j && hasKit(team, j) ? j : null);
  const picks = { home: chosen(g.home, g.homeJersey ?? g.home_jersey), away: chosen(g.away, g.awayJersey ?? g.away_jersey) };
  const clear = (j) => !looksAlike(g.home, j.home, g.away, j.away);
  const normal = { home: picks.home ?? 'home', away: picks.away ?? 'away' };
  if (clear(normal)) return normal;
  const kept = INSTEAD.map((j) => ({ home: picks.home ?? j.home, away: picks.away ?? j.away }));
  return kept.find((j) => hasKit(g.home, j.home) && hasKit(g.away, j.away) && clear(j)) ?? normal;
}

/**
 * May this side wear this jersey? Returns null, or why not in a sentence. The other side never has to change for it.
 * name: (code) -> the team's name.
 */
export function whyNot(g, side, jersey, name = (c) => c) {
  const other = side === 'home' ? 'away' : 'home';
  const label = JERSEYS[jersey]?.toLowerCase();
  if (!g.primetime) return 'Alternates and color rush are for primetime games. This game is home and away jerseys.';
  if (!hasKit(g[side], jersey)) return `${name(g[side])} don't have ${jersey === 'alternate' ? 'an alternate' : `a ${label}`} jersey in the arena yet.`;
  const was = jerseysFor(g);
  const after = jerseysFor({ home: g.home, away: g.away, primetime: true, [`${side}Jersey`]: jersey, [`${other}Jersey`]: g[`${other}Jersey`] ?? g[`${other}_jersey`] });
  if (looksAlike(g.home, after.home, g.away, after.away) || (after[other] !== was[other] && after[other] !== other)) {
    const whose = (c) => `${name(c)}'${/s$/.test(name(c)) ? '' : 's'}`;
    return `${whose(g[side])} ${label} looks too much like ${whose(g[other])} ${JERSEYS[was[other]].toLowerCase()} jersey.`;
  }
  return null;
}
