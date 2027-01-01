// Player pages, league leaders and award races for the hub's Stats tab, worked out from the same feed the website
// reads (GET /public/league). Read-only. Contract: docs/STATS-API.md.
//
// A stat nobody tracked in a season stays null (the hub shows a dash), never 0. Test seasons can be looked at on their
// own, but never count toward a career.
import { LeagueError } from './league.js';
import { buildProfiles } from './profiles.js';

const key = (s) => String(s ?? '').trim().toLowerCase();
const round1 = (v) => Math.round(v * 10) / 10;
const FIELD = ['gp', 'min', 'pts', 'fgm', 'fga', 'ast', 'to', 'tka', 'int'];
const GOAL = ['gp', 'min', 'sv', 'ga', 'w', 'l', 'ast', 'to'];
const TOP = 25; // how many names a leaders list goes down to
const TTL = 60_000;

export const LEADERS = [
  { key: 'pts', from: 'f' },
  { key: 'ast', from: 'f' },
  { key: 'tka', from: 'f' },
  { key: 'int', from: 'f' },
  { key: 'sv', from: 'gk' },
  { key: 'svp', from: 'gk' },
];

/** Adds rows up. A stat missing from every row stays null. `per` holds each stat's average over games where it was tracked. */
export function addUp(rows, keys) {
  const o = Object.fromEntries(keys.map((k) => [k, null]));
  const games = {};
  const inGames = {};
  for (const r of rows) {
    for (const k of keys) {
      const v = r[k];
      if (v === null || v === undefined || !Number.isFinite(Number(v))) continue;
      o[k] = round1((o[k] ?? 0) + Number(v));
      if (Number(r.gp) > 0) {
        games[k] = (games[k] ?? 0) + Number(r.gp);
        inGames[k] = (inGames[k] ?? 0) + Number(v);
      }
    }
  }
  o.per = Object.fromEntries(Object.keys(games).map((k) => [k, { avg: inGames[k] / games[k], games: games[k] }]));
  return o;
}
const savePct = (o) => (o.sv !== null && o.ga !== null && o.sv + o.ga > 0 ? round1((o.sv / (o.sv + o.ga)) * 100) : null);

// ---------------------------------------------------------------- award races
// Each score was checked against who really won in Seasons 10 to 30 (docs/STATS-API.md has the numbers).
const n = (v) => Number(v ?? 0);
const field = (x) => n(x.pts) + 0.75 * n(x.ast) + 0.5 * n(x.tka) + 0.5 * n(x.int);
const carry = (x) => n(x.pts) + 0.5 * (n(x.ast) + n(x.tka) + n(x.int) + n(x.sv));

const RACES = ['Most Valuable Player', 'Offensive Player of the Year', 'Defensive Player of the Year', 'Goalkeeper of the Year', 'Rookie of the Year', 'Mr. Do It All', 'Calvitronic Award'];
/** players: one entry per player for the season, see seasonPlayers(). Returns the races, best first. */
export function awardRaces(players, { top = 5 } = {}) {
  const most = (fn) => Math.max(0, ...players.map(fn));
  const mostField = most(field);
  const mostSaves = most((p) => n(p.sv));
  const teams = {};
  for (const p of players) for (const t of p.byTeam) teams[t.t] = (teams[t.t] ?? 0) + carry(t);
  // Biggest carry of a team: how many times as much as the next best teammate. Someone with little of their own isn't
  // carrying anybody, however little the teammates did.
  const mates = {};
  for (const p of players) for (const t of p.byTeam) (mates[t.t] ??= []).push({ p, v: carry(t) });
  const mostCarry = Math.max(0, ...Object.values(mates).flat().map((x) => x.v));
  const carried = new Map(players.map((p) => {
    const best = p.byTeam
      .filter((t) => t.t && t.t !== 'FA' && carry(t) > 0 && carry(t) >= mostCarry / 4)
      .map((t) => {
        const next = Math.max(0, ...mates[t.t].filter((x) => x.p !== p).map((x) => x.v));
        return { team: t.t, share: carry(t) / teams[t.t], times: next > 0 ? carry(t) / next : Infinity };
      })
      .filter((t) => t.times >= 1) // only a team's own best player can be carrying it
      .sort((a, b) => b.times - a.times)[0];
    return [p, best ?? { times: 0 }];
  }));

  const rank = (list, score) =>
    list
      .map((p) => ({ p, score: score(p) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || n(a.p.gp) - n(b.p.gp) || (key(a.p.name) < key(b.p.name) ? -1 : 1));

  const mvp = rank(players, field);
  const first = mvp[0]?.p;
  const races = [
    ['mvp', 'Most Valuable Player', mvp],
    // Nobody has ever won both in one season, so whoever leads for MVP isn't in this race.
    ['opoty', 'Offensive Player of the Year', rank(players.filter((p) => p !== first), (p) => n(p.pts) + n(p.ast))],
    ['dpoty', 'Defensive Player of the Year', rank(players, (p) => 1.5 * n(p.tka) + n(p.int))],
    ['gkoty', 'Goalkeeper of the Year', rank(players.filter((p) => n(p.sv) > 0), (p) => n(p.sv) - n(p.ga) / 2 + 5 * n(p.w))],
    ['roty', 'Rookie of the Year', rank(players.filter((p) => p.rookie), field)],
    ['mdia', 'Mr. Do It All', rank(players, (p) => (mostField && mostSaves ? Math.min(field(p) / mostField, n(p.sv) / mostSaves) : 0))],
    ['calvitronic', 'Calvitronic Award', rank(players, (p) => carried.get(p).times)],
  ];
  return races.map(([id, name, list]) => ({
    id,
    name,
    players: list.slice(0, top).map(({ p }) => ({
      name: p.name,
      id: p.id,
      team: id === 'calvitronic' ? carried.get(p).team : p.team,
      gp: p.gp,
      pts: p.pts, ast: p.ast, tka: p.tka, int: p.int, sv: p.sv, ga: p.ga, w: p.w, l: p.l,
      ...(id === 'calvitronic' ? { share: Math.round(carried.get(p).share * 100), times: Number.isFinite(carried.get(p).times) ? round1(carried.get(p).times) : null } : {}),
    })),
  }));
}

export function createStats({ league, now = () => Date.now() }) {
  let cache = null;
  let loading = null;
  /** Everything worked out from the feed, kept for a minute: building it is slow, and many hubs ask at once. */
  async function book() {
    if (cache && now() - cache.at < TTL) return cache;
    loading ??= (async () => {
      const data = await league.publicLeague();
      cache = build(data, now());
      return cache;
    })().finally(() => { loading = null; });
    return loading;
  }

  function build(data, at) {
    const profiles = buildProfiles(data);
    const seasons = (data.seasons ?? []).map((s) => ({ n: Number(s.n), name: s.name ?? `Season ${s.n}`, short: s.short ?? `S${s.n}`, test: !!s.test }));
    const byN = new Map(seasons.map((s) => [s.n, s]));
    const current = Number(data.league?.currentSeason);
    // Newest first. The current season is the newest whatever its number is: seasons can start again from 1.
    const age = (s) => (s === current ? Infinity : byN.get(s)?.test ? -Infinity : s);
    const newest = (a, b) => (age(a) === age(b) ? 0 : age(b) > age(a) ? 1 : -1);
    const people = new Map();
    const person = (name) => {
      const prof = profiles.find({ name });
      const shown = prof?.name ?? String(name);
      if (!people.has(key(shown))) people.set(key(shown), { name: shown, prof, f: [], gk: [] });
      return people.get(key(shown));
    };
    for (const p of data.players ?? []) {
      const o = person(p.name);
      for (const k of ['f', 'gk']) o[k].push(...(p[k] ?? []));
    }
    for (const prof of profiles.byKey.values()) person(prof.name); // somebody with an award but no stat line still has a page
    const played = [...new Set([...people.values()].flatMap((p) => [...p.f, ...p.gk].map((r) => Number(r.s))))].filter((s) => byN.has(s)).sort(newest);
    return { at, data, profiles, people, byN, current, newest, played, counts: (s) => !byN.get(Number(s))?.test, lists: new Map() };
  }

  const idOf = (p) => p.prof?.id ?? null;
  const teamOf = (rows, newest) => [...rows].sort((a, b) => newest(Number(a.s), Number(b.s))).find((r) => r.t && r.t !== 'FA')?.t ?? null;

  function seasonPlayers(b, s) {
    const out = [];
    for (const p of b.people.values()) {
      const f = p.f.filter((r) => Number(r.s) === s);
      const gk = p.gk.filter((r) => Number(r.s) === s);
      if (!f.length && !gk.length) continue;
      const byTeam = [...new Set([...f, ...gk].map((r) => r.t))].map((t) => {
        const a = addUp(f.filter((r) => r.t === t), FIELD);
        const g = addUp(gk.filter((r) => r.t === t), GOAL);
        // Goalkeepers are often in the field stats too, with the same games and assists.
        return { t, gp: Math.max(n(a.gp), n(g.gp)), pts: a.pts, ast: a.ast ?? g.ast, tka: a.tka, int: a.int, sv: g.sv, ga: g.ga, w: g.w, l: g.l };
      });
      const sum = addUp(byTeam, ['gp', 'pts', 'ast', 'tka', 'int', 'sv', 'ga', 'w', 'l']);
      delete sum.per;
      const main = [...byTeam].sort((x, y) => n(y.gp) - n(x.gp) || carry(y) - carry(x)).find((t) => t.t !== 'FA');
      // A rookie has no stats in any earlier season. Test seasons don't count, and old usernames are already joined.
      const before = [...p.f, ...p.gk].some((r) => Number(r.s) !== s && b.counts(r.s) && (s === b.current || !b.counts(s) || Number(r.s) < s));
      out.push({ name: p.name, id: idOf(p), team: main?.t ?? null, ...sum, byTeam, rookie: !before });
    }
    return out;
  }

  function leaders(b, s, per) {
    return LEADERS.map(({ key: k, from }) => {
      const keys = from === 'gk' ? GOAL : FIELD;
      const rows = [];
      for (const p of b.people.values()) {
        const mine = p[from].filter((r) => (s === 'all' ? b.counts(r.s) : Number(r.s) === s));
        if (!mine.length) continue;
        const o = addUp(mine, keys);
        let value;
        if (k === 'svp') value = n(o.sv) + n(o.ga) >= (s === 'all' ? 200 : 25) ? savePct(o) : null;
        else if (per) value = o.per[k] && o.per[k].games >= (s === 'all' ? 10 : 3) ? round1(o.per[k].avg) : null;
        else value = o[k];
        if (value > 0) rows.push({ name: p.name, id: idOf(p), team: teamOf(mine, b.newest), value });
      }
      rows.sort((x, y) => y.value - x.value || (key(x.name) < key(y.name) ? -1 : 1));
      rows.forEach((r, i) => { r.rank = i && rows[i - 1].value === r.value ? rows[i - 1].rank : i + 1; });
      return { key: k, players: rows.slice(0, TOP) };
    });
  }

  /** The best single seasons ever, test seasons left out. Somebody can be in a list more than once. */
  function bestSeasons(b, per) {
    return LEADERS.map(({ key: k, from }) => {
      const rows = [];
      for (const p of b.people.values()) {
        for (const s of new Set(p[from].map((r) => Number(r.s)))) {
          if (!b.counts(s)) continue;
          const mine = p[from].filter((r) => Number(r.s) === s);
          const o = addUp(mine, from === 'gk' ? GOAL : FIELD);
          let value;
          if (k === 'svp') value = n(o.sv) + n(o.ga) >= 100 ? savePct(o) : null; // a few lucky games aren't a best season
          else if (per) value = o.per[k] && o.per[k].games >= 5 ? round1(o.per[k].avg) : null;
          else value = o[k];
          if (value > 0) rows.push({ name: p.name, id: idOf(p), team: teamOf(mine, b.newest), season: label(b, s), s, value });
        }
      }
      rows.sort((x, y) => y.value - x.value || x.s - y.s || (key(x.name) < key(y.name) ? -1 : 1));
      rows.forEach((r, i) => { r.rank = i && rows[i - 1].value === r.value ? rows[i - 1].rank : i + 1; });
      return { key: k, players: rows.slice(0, TOP).map(({ s, ...r }) => r) };
    });
  }

  /** Names and colors of the teams on a page: most past teams aren't in the hub's own list. */
  const looks = (b, codes) => Object.fromEntries([...new Set(codes)].filter((t) => b.data.teams?.[t]).map((t) => [t, { name: b.data.teams[t].name, color: b.data.teams[t].primary ?? null, color2: b.data.teams[t].secondary ?? null }]));
  const codeOf = (b) => (team) => (team ? Object.entries(b.data.teams ?? {}).find(([c, t]) => c === team || key(t.name) === key(team))?.[0] ?? null : null);
  const label = (b, s) => b.byN.get(Number(s))?.short ?? `S${s}`;
  const once = (b, name, make) => {
    if (!b.lists.has(name)) b.lists.set(name, make());
    return b.lists.get(name);
  };

  /** season: a number, "all" (every season that counts), "best" (best single seasons) or nothing for the current one. */
  async function leadersView({ season, per } = {}) {
    const b = await book();
    const perGame = per === true || /^(1|true|game)$/i.test(String(per ?? ''));
    const s = season === 'all' || season === 'best' ? season : season === undefined || season === null || season === '' ? b.current : Number(season);
    if (typeof s === 'number' && s !== b.current && !b.played.includes(s)) throw new LeagueError('bad_request', "There are no stats for that season.");
    return once(b, `leaders|${s}|${perGame}`, () => {
      const lists = s === 'best' ? bestSeasons(b, perGame) : leaders(b, s, perGame);
      return {
        season: s,
        name: s === 'all' ? 'All-time' : s === 'best' ? 'Best seasons ever' : b.byN.get(s)?.name ?? `Season ${s}`,
        per: perGame,
        seasons: [...new Set([b.current, ...b.played])].map((x) => ({ n: x, name: b.byN.get(x)?.name ?? `Season ${x}` })),
        leaders: lists,
        teams: looks(b, lists.flatMap((l) => l.players.map((p) => p.team))),
      };
    });
  }

  /** The current season's award races, each with who won it last. */
  async function racesView() {
    const b = await book();
    return once(b, 'races', () => {
      const won = {};
      const past = Object.keys(b.data.awards ?? {}).map(Number).filter((s) => s !== b.current).sort((x, y) => y - x);
      for (const s of past) for (const a of b.data.awards[s]) won[a.award] ??= { name: person(b, a.player), season: label(b, s) };
      const races = awardRaces(seasonPlayers(b, b.current)).map((r) => ({ ...r, last: won[r.name] ?? null }));
      return {
        season: b.current,
        name: b.byN.get(b.current)?.name ?? `Season ${b.current}`,
        test: !b.counts(b.current),
        races,
        teams: looks(b, races.flatMap((r) => r.players.map((p) => p.team))),
      };
    });
  }
  const person = (b, name) => b.profiles.find({ name })?.name ?? name;

  /** Everybody who has won each award, newest first. The awards with a race come first. */
  async function awardsView() {
    const b = await book();
    return once(b, 'awards', () => {
      const code = codeOf(b);
      const lists = new Map(RACES.map((name) => [name, []]));
      const add = (s, award, player, team) => {
        if (!player) return;
        if (!lists.has(award)) lists.set(award, []);
        const prof = b.profiles.find({ name: player });
        lists.get(award).push({ s: Number(s), season: label(b, s), name: prof?.name ?? player, id: prof?.id ?? null, team: code(team) });
      };
      for (const c of b.data.champions ?? []) for (const who of [c.mvp, c.coMvp]) add(c.s, 'Finals MVP', who, c.team);
      for (const [s, won] of Object.entries(b.data.awards ?? {})) for (const a of won) add(s, a.award, a.player, a.team);
      const awards = [...lists].filter(([, w]) => w.length).map(([name, w]) => ({
        name,
        winners: w.sort((x, y) => b.newest(x.s, y.s)).map(({ s, ...x }) => x),
      }));
      return { awards, teams: looks(b, awards.flatMap((a) => a.winners.map((w) => w.team))) };
    });
  }

  /** Everyone with a page, most seasons first, for the search box. */
  async function playersView() {
    const b = await book();
    return once(b, 'players', () => ({
      players: [...b.people.values()]
        .map((p) => {
          const rows = [...p.f, ...p.gk];
          const real = [...new Set(rows.filter((r) => b.counts(r.s)).map((r) => Number(r.s)))].sort((x, y) => x - y);
          return { name: p.name, team: teamOf(rows, b.newest), seasons: real.length, first: real.length ? label(b, real[0]) : null, last: real.length ? label(b, real.at(-1)) : null, aka: p.prof?.aka ?? [], now: rows.some((r) => Number(r.s) === b.current) };
        })
        .sort((x, y) => y.now - x.now || y.seasons - x.seasons || (key(x.name) < key(y.name) ? -1 : 1)),
    }));
  }

  /** One player's page, by Roblox ID or any name they have used. */
  async function playerView({ id, name } = {}) {
    const b = await book();
    const prof = b.profiles.find({ id, name });
    const p = prof && b.people.get(key(prof.name));
    if (!p) throw new LeagueError('no_player', "There are no league stats for that player yet.");
    const line = (r, keys, goal) => {
      const o = Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));
      if (goal) o.svp = savePct(o);
      else o.shp = o.fgm !== null && o.fga ? round1((o.fgm / o.fga) * 100) : null;
      return { season: label(b, r.s), test: !b.counts(r.s), team: r.t, ...o, ...(r.as && key(r.as) !== key(p.name) ? { as: r.as } : {}) };
    };
    const part = (rows, keys, goal) => {
      const list = [...rows].sort((x, y) => b.newest(Number(x.s), Number(y.s)));
      const real = list.filter((r) => b.counts(r.s));
      const total = addUp(real, keys);
      delete total.per;
      if (goal) total.svp = savePct(total);
      else {
        // Shots have only been tracked lately, so the share counts the seasons that have both.
        const shots = addUp(real.filter((r) => r.fgm != null && r.fga != null), ['fgm', 'fga']);
        total.shp = shots.fga ? round1((shots.fgm / shots.fga) * 100) : null;
      }
      return { seasons: list.map((r) => line(r, keys, goal)), career: real.length ? total : null };
    };
    const same = (x) => b.profiles.find({ name: x }) === prof;
    const mvps = (b.data.champions ?? []).filter((c) => (c.mvp && same(c.mvp)) || (c.coMvp && same(c.coMvp)));
    const code = codeOf(b);
    const named = (team) => b.data.teams?.[team]?.name ?? team ?? null;
    const inHof = (b.data.hof ?? []).find((h) => same(h.player));
    const counted = new Set([...p.f, ...p.gk].filter((r) => b.counts(r.s)).map((r) => Number(r.s)));
    const titles = prof.titles.map((t) => ({ season: label(b, t.s), team: named(t.team), code: code(t.team) }));
    const awards = [
      ...mvps.map((c) => ({ s: Number(c.s), award: 'Finals MVP', team: c.team ?? null })),
      ...prof.awards,
    ].sort((x, y) => y.s - x.s || (x.award < y.award ? -1 : 1)).map((a) => ({ season: label(b, a.s), award: a.award, team: named(a.team), code: code(a.team) }));
    return {
      name: p.name,
      id: prof.id,
      aka: prof.aka,
      team: teamOf([...p.f, ...p.gk], b.newest),
      plays: prof.plays,
      seasons: counted.size,
      hof: inHof ? { class: inHof.class || null } : null,
      ranks: prof.ranks,
      teams: looks(b, [...[...p.f, ...p.gk].map((r) => r.t), ...[...titles, ...awards].map((x) => x.code)]),
      field: part(p.f, FIELD, false),
      goal: part(p.gk, GOAL, true),
      titles,
      awards,
      allStar: prof.allStar,
    };
  }

  return { leaders: leadersView, races: racesView, players: playersView, player: playerView, awards: awardsView };
}
