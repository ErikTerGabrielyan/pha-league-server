// Works out a season's games from what staff choose: teams, groups, how often teams play and which nights.
// Pure functions, no database and no Discord. Nothing about the season's shape is fixed here.
import { LeagueError } from './league.js';
import { LEAGUE_TZ, parseLeagueTime } from './office.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_MS = 86_400_000;
const MAX_GAMES = 800;
const MAX_WEEKS = 104;
const MIN_GAP_MS = 30 * 60_000; // one team's two games on a night start at least this far apart
const bad = (message) => new LeagueError('bad_plan', message);
const pad = (x) => String(x).padStart(2, '0');

/** "Fri 7:30pm, Sat Sun 8pm 9pm" -> [{ day: 5, time: '19:30' }, ...] */
export function parseNights(text) {
  const how = 'Write nights like `Fri 7:30pm, Sat 8pm 9pm` (Eastern time).';
  const tokens = String(text ?? '').toLowerCase().replace(/(\d)\s+(am|pm)\b/g, '$1$2').split(/[\s,;&/]+/).filter((t) => t && t !== 'and' && t !== 'at');
  const out = new Map();
  let days = [], timed = false;
  for (const t of tokens) {
    const day = /^(sun|mon|tue|wed|thu|fri|sat)(day|s|sday|nesday|rs|rsday|urday|r)?s?$/.exec(t);
    if (day) {
      if (timed) days = [];
      timed = false;
      days.push(DAYS.indexOf(day[1]));
      continue;
    }
    const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(t);
    if (!m) throw bad(`I don't understand "${t}". ${how}`);
    if (!days.length) throw bad(`Which day is ${t}? ${how}`);
    let h = Number(m[1]);
    const mi = Number(m[2] ?? 0);
    if (mi > 59 || h > 23 || (m[3] && (h < 1 || h > 12)) || (!m[3] && !m[2])) throw bad(`"${t}" isn't a time I can use. ${how}`);
    if (!m[3] && h >= 1 && h <= 12) throw bad(`Is ${t} AM or PM? ${how}`);
    if (m[3]) h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
    for (const d of days) out.set(`${d} ${pad(h)}:${pad(mi)}`, { day: d, time: `${pad(h)}:${pad(mi)}` });
    timed = true;
  }
  if (!out.size) throw bad(how);
  if (!timed) throw bad(`What time on ${days.map((d) => DAYS[d][0].toUpperCase() + DAYS[d].slice(1)).join(' and ')}? ${how}`);
  return [...out.values()].sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
}

/** [{ day: 5, time: '19:30' }] -> "Fri 7:30 PM" */
export const nightText = (nights) => nights.map(({ day, time }) => {
  const h = Number(time.slice(0, 2));
  return `${DAYS[day][0].toUpperCase()}${DAYS[day].slice(1)} ${h % 12 || 12}${time.endsWith(':00') ? '' : time.slice(2)} ${h < 12 ? 'AM' : 'PM'}`;
}).join(', ');

/** "2027-02-05" -> days since 1970, so dates can be counted without time zones. */
export function parseDay(text) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(text ?? '').trim());
  const t = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!t || t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3]) throw bad(`"${text}" isn't a date. Write dates as YYYY-MM-DD, like 2027-02-05.`);
  return Math.round(t.getTime() / DAY_MS);
}
/** The league's date at a moment, as parseDay counts days. */
export const leagueDay = (ms) => parseDay(new Intl.DateTimeFormat('en-CA', { timeZone: LEAGUE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms));
export const dayText = (d) => new Date(d * DAY_MS).toISOString().slice(0, 10);

/** Everyone plays everyone once: rounds of pairs, where nobody plays twice in a round. */
function circle(teams) {
  const t = teams.length % 2 ? [...teams, null] : [...teams];
  const n = t.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const round = [];
    for (let i = 0; i < n / 2; i++) if (t[i] !== null && t[n - 1 - i] !== null) round.push([t[i], t[n - 1 - i]]);
    rounds.push(round);
    t.splice(1, 0, t.pop());
  }
  return rounds;
}

/** Every team gets `each` opponents, as evenly as possible. With an odd total, the first team gets one fewer. */
function evenRounds(teams, each) {
  const n = teams.length, rounds = [];
  for (let i = 0; i < Math.floor(each / (n - 1)); i++) rounds.push(...circle(teams));
  const rest = each % (n - 1);
  if (n % 2 === 0) return [...rounds, ...circle(teams).slice(0, rest)];
  // Odd number of teams: seat them in a ring and play neighbours a fixed distance away. Each distance adds two games.
  const odd = rest % 2;
  for (let d = odd ? 2 : 1; d <= Math.floor((rest + 1) / 2); d++) {
    const seen = new Set();
    for (let s = 0; s < n; s++) for (let i = s; !seen.has(i); i = (i + d) % n) { seen.add(i); rounds.push([[teams[i], teams[(i + d) % n]]]); }
  }
  if (odd) for (let i = 1; i < n; i += 2) rounds.push([[teams[i], teams[i + 1]]]);
  return rounds;
}

/** Every team in one group against every team in another, once. */
function crossRounds(a, b) {
  const [big, small] = a.length >= b.length ? [a, b] : [b, a];
  return big.map((_, r) => small.map((t, i) => [t, big[(i + r) % big.length]]));
}

/** Who meets whom, in playing order. Each meeting is `series` games. */
function meetings(groups, { timesEach, timesOther, gamesPerTeam, series }) {
  if (gamesPerTeam) return evenRounds(groups[0], gamesPerTeam / series).flat();
  const inside = [], across = [];
  for (let k = 0; k < timesEach / series; k++) {
    const all = groups.map(circle);
    for (let r = 0; r < Math.max(...all.map((x) => x.length)); r++) inside.push(all.flatMap((x) => x[r] ?? []));
  }
  for (let k = 0; k < timesOther / series; k++) {
    for (const pairs of circle(groups.map((_, i) => i))) {
      const all = pairs.map(([x, y]) => crossRounds(groups[x], groups[y]));
      for (let r = 0; r < Math.max(...all.map((x) => x.length)); r++) across.push(all.flatMap((x) => x[r] ?? []));
    }
  }
  // Mix the two kinds through the season instead of playing one kind first.
  const total = inside.length + across.length, out = [];
  for (let i = 0, a = 0; i < total; i++) out.push(a < Math.round(((i + 1) * across.length) / total) ? across[a++] : inside[i - a]);
  return out.flat();
}

/** Places meetings in the earliest week that has room. Returns null if they don't fit. */
function place(list, weeks, { series, perWeek, perNight, atOnce, busy, spread }) {
  const load = new Map(), inWeek = new Map(), onDay = new Map(), plays = new Map(busy);
  const get = (m, k) => m.get(k) ?? 0;
  const add = (m, k, v = 1) => m.set(k, get(m, k) + v);
  const free = (t, at) => !(plays.get(t) ?? []).some((x) => Math.abs(x - at) < MIN_GAP_MS);
  const games = [];
  let last = 0;
  for (const pair of list) {
    let spot = null, w = 0;
    for (; w < weeks.length && !spot; w++) {
      if (pair.some((t) => get(inWeek, `${w} ${t}`) + series > perWeek)) continue;
      for (const night of weeks[w]) {
        if (pair.some((t) => get(onDay, `${night.day} ${t}`) + series > perNight)) continue;
        const open = night.slots.filter((at) => get(load, at) < atOnce && pair.every((t) => free(t, at)));
        for (let i = 0; i + series <= open.length; i++) {
          const pick = [open[i]];
          for (let j = i + 1; j < open.length && pick.length < series; j++) if (open[j] - pick.at(-1) >= MIN_GAP_MS) pick.push(open[j]);
          if (pick.length < series) break;
          const weight = spread ? pick.reduce((s, at) => s + get(load, at), 0) : 0;
          if (!spot || weight < spot.weight) spot = { pick, weight, day: night.day };
        }
      }
      if (spot) break;
    }
    if (!spot) return null;
    last = Math.max(last, w);
    for (const t of pair) {
      add(inWeek, `${w} ${t}`, series);
      add(onDay, `${spot.day} ${t}`, series);
      plays.set(t, [...(plays.get(t) ?? []), ...spot.pick]);
    }
    for (const at of spot.pick) { add(load, at); games.push({ pair, at, w }); }
  }
  const loads = [...load.values()];
  return { games, last, uneven: loads.reduce((s, x) => s + x * x, 0) };
}

/**
 * Home and away: teams that meet again swap, and everyone ends even, or one game off with an odd number of games.
 * Returns how many teams it couldn't get even.
 * before: Map team -> home games minus away games already on the schedule, so a season built in parts stays even.
 */
function setHomes(games, before) {
  const byPair = new Map();
  for (const g of games) {
    const k = [...g.pair].sort().join(' ');
    byPair.set(k, [...(byPair.get(k) ?? []), g]);
  }
  // Pairs that meet an odd number of times each leave one game to settle. Walking those games as a loop,
  // home team to away team, gives every team as many of one as the other.
  const edges = [], at = new Map();
  const join = (a, b, list) => {
    const e = { a, b, list, used: false };
    edges.push(e);
    for (const t of [a, b]) at.set(t, [...(at.get(t) ?? []), e]);
  };
  for (const list of byPair.values()) if (list.length % 2) join(...list[0].pair, list);
  for (const [t, es] of [...at]) if (es.length % 2) join(t, null, null);
  const walk = (from) => {
    for (let t = from, e; (e = at.get(t)?.find((x) => !x.used)); ) {
      e.used = true;
      const next = e.a === t ? e.b : e.a;
      if (e.list) e.home = t;
      t = next;
    }
  };
  for (const t of at.keys()) while (at.get(t).some((e) => !e.used)) walk(t);
  const first = new Map(edges.filter((e) => e.list).map((e) => [e.list, e.home]));
  for (const list of byPair.values()) {
    const [x, y] = list[0].pair;
    const start = first.get(list) ?? x;
    list.forEach((g, i) => {
      g.home = i % 2 ? (start === x ? y : x) : start;
      g.away = g.home === x ? y : x;
    });
  }
  // What was there before can still tip a team over. Turn a chain of games around from a team with too many home games
  // to one with too few: teams in between stay as they were. Pairs that meet again only if nothing else works.
  const ahead = new Map(before);
  for (const g of games) { ahead.set(g.home, (ahead.get(g.home) ?? 0) + 1); ahead.set(g.away, (ahead.get(g.away) ?? 0) - 1); }
  const turn = (g) => { [g.home, g.away] = [g.away, g.home]; };
  for (const lists of [[...byPair.values()].filter((l) => l.length % 2), games.map((g) => [g])]) {
    for (let again = true; again; ) {
      again = false;
      for (const from of [...new Set(games.flatMap((g) => g.pair))].sort((a, b) => ahead.get(b) - ahead.get(a))) {
        const via = new Map([[from, null]]);
        for (const t of via.keys()) for (const l of lists) if (l[0].home === t && !via.has(l[0].away)) via.set(l[0].away, l);
        const to = [...via.keys()].reduce((a, b) => (ahead.get(b) < ahead.get(a) ? b : a));
        if (ahead.get(from) - ahead.get(to) <= 2) continue;
        for (let t = to, l; (l = via.get(t)); ) { t = l[0].home; l.forEach(turn); }
        ahead.set(from, ahead.get(from) - 2);
        ahead.set(to, ahead.get(to) + 2);
        again = true;
        break;
      }
    }
  }
  return [...new Set(games.flatMap((g) => g.pair))].filter((t) => Math.abs(ahead.get(t)) > 1).length;
}

const PRIME = 20 * 60; // 8 PM
const clock = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const noon = (time) => (clock(time) + 720) % 1440; // just after midnight is late, not early
/** Primetime unless staff choose: on each game night, the start time nearest 8 PM (the later of two as near). */
export function primetimeOf(times) {
  const off = (t) => Math.abs(noon(t.time) - (PRIME - 720));
  const best = new Map();
  for (const t of times) if (!best.has(t.day) || off(t) <= off(best.get(t.day))) best.set(t.day, t);
  return [...best.values()];
}

/**
 * Marks the primetime games: perWeek a week in the primetime start times, and more if that is what it takes to give every
 * team one. A game at another time trades places with one in primetime that week, or moves there if there's room.
 * had: teams that already have a primetime game. Returns the teams it couldn't give one.
 */
function setPrimetime(games, weeks, isPrime, { perWeek, perNight, atOnce, series, busy, had, random }) {
  const byWeek = [...new Set(games.map((g) => g.w))].map((w) => games.filter((g) => g.w === w));
  const slots = new Map(byWeek.map((list) => [list, weeks[list[0].w].flatMap((n) => n.slots.filter((at) => isPrime.has(at)))]));
  const teams = [...new Set(games.flatMap((g) => g.pair))];
  const dayOf = new Map(weeks.flatMap((w) => w.flatMap((n) => n.slots.map((at) => [at, n.day]))));
  /** Is every one of these teams' games still playable? */
  const fine = (changed) => changed.every((t) => {
    const mine = games.filter((g) => g.pair.includes(t)).map((g) => g.at);
    const nights = {};
    for (const at of mine) nights[dayOf.get(at)] = (nights[dayOf.get(at)] ?? 0) + 1;
    const all = [...mine, ...(busy.get(t) ?? [])].sort((a, b) => a - b);
    return Object.values(nights).every((c) => c <= perNight) && all.every((at, i) => !i || at - all[i - 1] >= MIN_GAP_MS);
  });
  /** Gets a game into primetime that week. False if there's no way, and then nothing changed. */
  function lift(g, list) {
    if (isPrime.has(g.at)) return true;
    if (series > 1) return false; // the games of a series stay together
    const from = g.at;
    for (const at of slots.get(list)) {
      const there = list.filter((x) => x.at === at);
      for (const other of [...there.filter((x) => !x.primetime), ...(there.length < atOnce ? [null] : [])]) {
        g.at = at;
        if (other) other.at = from;
        if (fine([...g.pair, ...(other?.pair ?? [])])) return true;
        g.at = from;
        if (other) other.at = at;
      }
    }
    return false;
  }
  const start = games.map((g) => g.at);
  let best = null;
  for (let i = 0; i < 20; i++) {
    games.forEach((g, k) => { g.at = start[k]; g.primetime = false; });
    const times = new Map(teams.map((t) => [t, had.has(t) ? 1 : 0]));
    const mark = (g) => { g.primetime = true; for (const t of g.pair) times.set(t, times.get(t) + 1); };
    // Teams without one first, then whoever had the fewest, then a game that is in primetime already.
    const rank = (g) => [-g.pair.filter((t) => !times.get(t)).length, times.get(g.pair[0]) + times.get(g.pair[1]), isPrime.has(g.at) ? 0 : 1];
    const order = (list) => shuffled(list, random).map((g) => [g, rank(g)]).sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(([g]) => g);
    for (const list of shuffled(byWeek, random)) {
      for (let n = 0; n < perWeek; n++) {
        const g = order(list.filter((x) => !x.primetime)).find((x) => lift(x, list));
        if (g) mark(g);
      }
    }
    for (let more = true; more; ) {
      const g = order(games.filter((x) => !x.primetime && x.pair.some((t) => !times.get(t)))).find((x) => lift(x, byWeek.find((l) => l.includes(x))));
      more = !!g;
      if (g) mark(g);
    }
    const counts = [...times.values()];
    const missing = teams.filter((t) => !times.get(t));
    const score = [missing.length, games.filter((g) => g.primetime).length, Math.max(...counts) - Math.min(...counts), games.filter((g, k) => g.at !== start[k]).length];
    const better = !best || score.reduce((r, x, k) => r || x - best.score[k], 0) < 0;
    if (better) best = { score, missing, games: games.map((g) => [g.at, g.primetime]) };
  }
  games.forEach((g, k) => { [g.at, g.primetime] = best.games[k]; });
  return best.missing;
}

function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * groups: [['PHI', 'TOR', ...], ...] (one group = everyone together)
 * start: 'YYYY-MM-DD'; nights: text for parseNights; skip: dates with no games
 * timesEach: games against each team in the same group; timesOther: against each team in the other groups
 * gamesPerTeam: instead of timesEach, a number of games per team
 * series: games in a row against the same team; perWeek / perNight: most games per team; atOnce: most games at one time
 * primetime: text for parseNights, which of the nights are primetime (default: see primetimeOf); primetimeWeek: how many a week
 * busy: Map team -> [start times] already on the schedule; before and had: see setHomes and setPrimetime
 * Returns { games: [{ home, away, at, week, primetime }], weeks, perTeam: { PHI: 10 }, primetimeAt: [{ day, time }],
 * noPrimetime: [teams it couldn't give one] } sorted by time.
 */
export function planSeason({ groups, start, nights, skip = '', timesEach, timesOther, gamesPerTeam, series = 1, perWeek, perNight, atOnce, primetime, primetimeWeek = 1, busy = new Map(), before = new Map(), had = new Set(), now = Date.now(), random = Math.random }) {
  const teams = groups.flat();
  if (groups.some((g) => g.length < 2)) throw bad(groups.length > 1 ? 'Each group needs at least two teams.' : 'A schedule needs at least two teams.');
  if (new Set(teams).size !== teams.length) throw bad('A team is listed twice.');
  if (gamesPerTeam && timesEach) throw bad('Choose times_each or games_per_team, not both.');
  if (gamesPerTeam && groups.length > 1) throw bad('With groups, use times_each and times_other instead of games_per_team.');
  if (timesOther && groups.length < 2) throw bad('times_other needs groups. Split the teams with a slash, like `PHI TOR / NOR KYO`.');
  if (!gamesPerTeam) timesEach ??= series;
  timesOther ??= 0;
  for (const [name, v] of [['times_each', timesEach], ['times_other', timesOther], ['games_per_team', gamesPerTeam]]) {
    if (v && v % series) throw bad(`${name} is ${v}, which doesn't split into series of ${series}.`);
  }
  perNight ??= series;
  perWeek ??= Math.max(series, perNight);
  atOnce ??= Infinity;
  if (perNight < series || perWeek < series) throw bad(`A series of ${series} needs per_night and per_week of at least ${series}.`);

  const first = parseDay(start);
  const off = new Set(String(skip ?? '').split(/[\s,;]+/).filter(Boolean).map(parseDay));
  const times = parseNights(nights);
  const same = (a, b) => a.day === b.day && a.time === b.time;
  const primetimeAt = primetime ? parseNights(primetime) : primetimeOf(times);
  const notOne = primetimeAt.find((p) => !times.some((t) => same(t, p)));
  if (notOne) throw bad(`Primetime has to be one of the start times in nights, and ${nightText([notOne])} isn't. Add it to nights, or leave primetime empty.`);
  const isPrime = new Set();
  const weeks = [];
  for (let w = 0; w < MAX_WEEKS; w++) {
    const week = [];
    for (let day = first + w * 7; day < first + w * 7 + 7; day++) {
      if (off.has(day)) continue;
      const weekday = (day + 4) % 7; // day 0, January 1, 1970, was a Thursday
      const slots = times.filter((t) => t.day === weekday).map((t) => parseLeagueTime(`${dayText(day)} ${t.time}`)).sort((a, b) => a - b);
      if (slots.length) week.push({ day, slots });
      for (const t of primetimeAt) if (t.day === weekday) isPrime.add(parseLeagueTime(`${dayText(day)} ${t.time}`));
    }
    weeks.push(week);
  }
  const opening = weeks.flat()[0]?.slots[0];
  if (!opening || opening <= now) throw bad('The first game would already be over. Pick a later start date.');
  const fits = (slots) => slots.reduce(([c, prev], at) => (at - prev >= MIN_GAP_MS ? [c + 1, at] : [c, prev]), [0, -Infinity])[0];
  if (!weeks.flat().some((x) => fits(x.slots) >= series)) throw bad(`A series of ${series} needs ${series} start times on the same night, at least 30 minutes apart.`);

  const count = meetings(groups, { timesEach, timesOther, gamesPerTeam, series }).length * series;
  if (!count) throw bad('That makes no games.');
  if (count > MAX_GAMES) throw bad(`That is ${count} games. The most I can build at once is ${MAX_GAMES}.`);

  // Try different team orders and keep the best: fewest weeks, then home and away together with what's on the schedule already, then the most even nights.
  let best = null;
  const tries = Math.max(8, Math.min(200, Math.floor(12_000 / count)));
  for (let i = 0; i < tries; i++) {
    const list = meetings(groups.map((g) => shuffled(g, random)), { timesEach, timesOther, gamesPerTeam, series });
    const r = place(list, weeks, { series, perWeek, perNight, atOnce, busy, spread: i % 2 === 0 });
    if (!r || (best && r.last > best.last)) continue;
    r.tilted = before.size ? setHomes(r.games, before) : 0;
    if (!best || r.last < best.last || r.tilted < best.tilted || (r.tilted === best.tilted && r.uneven < best.uneven)) best = r;
  }
  if (!best) throw bad(`${count} games don't fit in ${MAX_WEEKS / 52} years. Add nights or start times, or raise per_week or at_once.`);

  const games = best.games;
  const inOrder = () => games.sort((a, b) => a.at - b.at || (a.pair.join() < b.pair.join() ? -1 : 1));
  inOrder();
  const noPrimetime = setPrimetime(games, weeks, isPrime, { perWeek: primetimeWeek, perNight, atOnce, series, busy, had, random });
  inOrder();
  setHomes(games, before);
  const used = [...new Set(games.map((g) => g.w))].sort((a, b) => a - b);
  const perTeam = Object.fromEntries(teams.map((t) => [t, games.filter((g) => g.pair.includes(t)).length]));
  return { games: games.map((g) => ({ home: g.home, away: g.away, at: g.at, week: used.indexOf(g.w) + 1, primetime: g.primetime })), weeks: used.length, perTeam, primetimeAt, noPrimetime };
}
