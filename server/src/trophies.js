// The league's trophies, for every picture that shows what a player has won. Each has its picture in
// media/assets/trophies/<icon>.webp. Most important first: a graphic has room for a few.
const key = (s) => String(s ?? '').trim().toLowerCase();

/** [icon, short label, the award's name in the league's history] */
export const TROPHIES = [
  ['champion', 'Champion'],
  ['mvp', 'MVP', 'Most Valuable Player'],
  ['finals_mvp', 'Finals MVP', 'Finals MVP'],
  ['hall_of_fame', 'Hall of Fame'],
  ['owner', 'Owner of the Year', 'Owner of the Year'],
  ['opoty', 'Offensive Player', 'Offensive Player of the Year'],
  ['dpoty', 'Defensive Player', 'Defensive Player of the Year'],
  ['gkoty', 'Goalkeeper', 'Goalkeeper of the Year'],
  ['all_star', 'All-Star'],
  ['roty', 'Rookie of the Year', 'Rookie of the Year'],
  ['do_it_all', 'Mr. Do It All', 'Mr. Do It All'],
  ['most_improved', 'Most Improved', 'Most Improved Player'],
  ['fourth_man', '4th Man', '4th Man of the Year'],
  ['calvitronic', 'Calvitronic', 'Calvitronic Award'],
  ['oddpegasus', 'OddPegasus', 'OddPegasus Award'],
  ['official', 'Goodest Official', 'Goodest Official'],
];
export const byAward = new Map(TROPHIES.filter((t) => t[2]).map(([icon, label, award], i) => [key(award), { icon, label, i }]));

/**
 * What a player has won, each trophy once: [{ icon, label, count, seasons }], seasons oldest first ("S13").
 * titles and allStars are season labels, newest or oldest first. awards: [{ award, season }]. hof: { class } or true.
 * An award without a trophy of its own has no icon and comes last.
 */
export function trophyCase({ titles = [], awards = [], allStar = 0, allStars = [], hof = null }) {
  const won = new Map();
  const give = (icon, label, season) => {
    const k = icon ?? label;
    if (!won.has(k)) won.set(k, { icon, label, count: 0, seasons: [] });
    const t = won.get(k);
    t.count += 1;
    if (season) t.seasons.push(season);
  };
  for (const s of titles) give('champion', 'Champion', s);
  for (const a of awards) {
    const t = byAward.get(key(a.award));
    give(t?.icon ?? null, t?.label ?? a.award, a.season);
  }
  const stars = Math.max(allStar, allStars.length);
  if (stars) won.set('all_star', { icon: 'all_star', label: 'All-Star', count: stars, seasons: [...allStars] });
  const cls = typeof hof === 'object' ? hof?.class : hof;
  if (hof) won.set('hall_of_fame', { icon: 'hall_of_fame', label: 'Hall of Fame', count: 1, seasons: [], ...(cls && cls !== true ? { note: `Class ${cls}` } : {}) });
  const order = (t) => { const i = TROPHIES.findIndex(([icon]) => icon === t.icon); return i < 0 ? TROPHIES.length : i; };
  const n = (s) => Number(/\d+/.exec(s)?.[0] ?? 0);
  return [...won.values()].map((t) => ({ ...t, seasons: t.seasons.sort((a, b) => n(a) - n(b)) })).sort((a, b) => order(a) - order(b));
}
