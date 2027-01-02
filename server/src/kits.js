// Which jersey each team wears in a game: home for the home team and away for the away team. In a primetime game a team
// can choose its alternate or color rush instead. kits.json lists the jerseys that exist in the arena and which ones are
// too alike to tell apart on the court. Both come from the arena's own shirts: see docs/JERSEYS.md.
import { readFileSync } from 'node:fs';

const { kits: KITS, alike: ALIKE } = JSON.parse(readFileSync(new URL('./kits.json', import.meta.url), 'utf8'));
export const JERSEYS = { home: 'Home', away: 'Away', alternate: 'Alternate', color_rush: 'Color rush' };
export const SPECIAL = ['alternate', 'color_rush'];

const pairs = new Set(Object.entries(ALIKE).flatMap(([a, list]) => list.split(' ').flatMap((b) => [`${a} ${b}`, `${b} ${a}`])));
/** Every team has home and away. Teams that aren't in the list yet have only those. */
export const hasKit = (team, jersey) => ['home', 'away'].includes(jersey) || !!KITS[team]?.includes(jersey);
export const specialKits = (team) => SPECIAL.filter((j) => hasKit(team, j));
/** The special jerseys any team has in the arena, so a menu doesn't offer one that nobody can wear. */
export const SPECIAL_MADE = SPECIAL.filter((j) => Object.values(KITS).some((list) => list.includes(j)));
/** Are two teams hard to tell apart in these jerseys? */
export const looksAlike = (teamA, jerseyA, teamB, jerseyB) => pairs.has(`${teamA}:${jerseyA} ${teamB}:${jerseyB}`);

/** Every [homeJersey, awayJersey] of two teams that is too hard to tell apart, from the jerseys they have. */
export const alikePairs = (home, away) => {
  const has = (team) => Object.keys(JERSEYS).filter((j) => hasKit(team, j));
  return has(home).flatMap((h) => has(away).filter((a) => looksAlike(home, h, away, a)).map((a) => [h, a]));
};

/**
 * g: a games row or { home, away, primetime, homeJersey, awayJersey }. Returns { home, away }: what each side wears.
 * Always home and away, also when those two look alike: the league's rule. Only a choice for a primetime game changes it.
 */
export function jerseysFor(g) {
  const wears = (side) => {
    const chosen = g[`${side}Jersey`] ?? g[`${side}_jersey`];
    return g.primetime && chosen && hasKit(g[side], chosen) ? chosen : side;
  };
  return { home: wears('home'), away: wears('away') };
}

/**
 * May this side wear this jersey ('normal' = its home or away one) against what the other side wears now?
 * Returns null, or why not in a sentence. name: (code) -> the team's name.
 */
export function whyNot(g, side, jersey, name = (c) => c) {
  const other = side === 'home' ? 'away' : 'home';
  const wanted = jersey === 'normal' ? side : jersey;
  const label = JERSEYS[wanted]?.toLowerCase();
  if (wanted !== side && !g.primetime) return 'Alternates and color rush are for primetime games. This game is home and away jerseys.';
  if (!hasKit(g[side], wanted)) return `${name(g[side])} don't have ${wanted === 'alternate' ? 'an alternate' : `a ${label}`} jersey in the arena yet.`;
  const theirs = jerseysFor(g)[other];
  if (wanted === side && theirs === other) return null; // home against away is always allowed
  if (!looksAlike(g[side], wanted, g[other], theirs)) return null;
  const whose = (c) => `${name(c)}'${/s$/.test(name(c)) ? '' : 's'}`;
  return `${whose(g[side])} ${label} looks too much like ${whose(g[other])} ${JERSEYS[theirs].toLowerCase()} jersey.`;
}
