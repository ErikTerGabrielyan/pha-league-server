// All-time player profiles for the draft hall: career totals, all-time ranks, awards, titles, draft history and
// season-by-season lines, worked out from the same league data the website reads (GET /public/league).
// Test seasons (test: true) are listed but never counted in career totals, the same rule as the website.

const COUNTED = ['pts', 'ast', 'tka', 'int', 'sv'];
const key = (s) => String(s ?? '').trim().toLowerCase();
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** league data -> { byKey: Map(lowercase name -> profile), find({ id, name }) } */
export function buildProfiles(data) {
  const testSeasons = new Set((data.seasons ?? []).filter((s) => s.test).map((s) => Number(s.n)));
  const shortOf = Object.fromEntries((data.seasons ?? []).map((s) => [s.n, s.short ?? `S${s.n}`]));

  // Every name an account has used -> the one it's listed under.
  const display = new Map();
  for (const p of data.players ?? []) display.set(key(p.name), p.name);
  for (const [name, olds] of Object.entries(data.aka ?? {})) {
    if (!display.has(key(name))) display.set(key(name), name);
    for (const o of olds ?? []) display.set(key(o), name);
  }

  const byKey = new Map();
  const get = (raw) => {
    const name = display.get(key(raw)) ?? String(raw).trim();
    const k = key(name);
    if (!k) return null;
    if (!byKey.has(k)) {
      byKey.set(k, {
        name,
        id: null,
        aka: data.aka?.[name] ?? [],
        career: { seasons: 0, gp: 0, pts: 0, ast: 0, tka: 0, int: 0, sv: 0, ga: 0 },
        ranks: {},
        plays: null, // 'Goalkeeper', 'Field' or 'Both', from their seasons so far
        best: null,
        teams: [],
        awards: [],
        titles: [],
        finalsMvp: [],
        allStar: 0,
        allStars: [], // which seasons
        hof: null,
        drafted: [],
        rows: [],
      });
    }
    return byKey.get(k);
  };

  for (const p of data.players ?? []) {
    const prof = get(p.name);
    const rows = new Map();
    const row = (r) => {
      const k = `${r.s}|${r.t}`;
      if (!rows.has(k)) rows.set(k, { s: Number(r.s), label: shortOf[r.s] ?? `S${r.s}`, t: r.t, gp: 0, pts: 0, ast: 0, tka: 0, int: 0, sv: 0, ga: 0 });
      return rows.get(k);
    };
    for (const r of p.f ?? []) {
      const o = row(r);
      o.gp = Math.max(o.gp, num(r.gp));
      for (const c of ['pts', 'ast', 'tka', 'int']) o[c] += num(r[c]);
    }
    for (const r of p.gk ?? []) {
      const o = row(r);
      o.gp = Math.max(o.gp, num(r.gp));
      o.sv += num(r.sv);
      o.ga += num(r.ga);
    }
    // Newest first; a test season always sorts last season's numbers above it by its real place (it is the current one).
    const newest = (s) => (testSeasons.has(s) ? 1000 + s : s);
    prof.rows = [...prof.rows, ...rows.values()].sort((a, b) => newest(b.s) - newest(a.s));
    const counted = prof.rows.filter((r) => !testSeasons.has(r.s));
    prof.career.seasons = new Set(counted.map((r) => r.s)).size;
    for (const c of ['gp', 'pts', 'ast', 'tka', 'int', 'sv', 'ga']) prof.career[c] = counted.reduce((a, r) => a + r[c], 0);
    // Goalkeepers are listed in the field stats too, so a season in goal is one with more saves than everything else.
    const weigh = (list) => list.reduce((a, r) => a + Math.max(r.gp, 1), 0);
    const inGoal = weigh(prof.rows.filter((r) => r.sv > r.pts + r.ast + r.tka + r.int));
    const share = prof.rows.length ? inGoal / weigh(prof.rows) : 0;
    if (prof.rows.length) prof.plays = share >= 0.7 ? 'Goalkeeper' : share <= 0.3 ? 'Field' : 'Both';
    prof.best = counted.reduce((b, r) => (r.pts > (b?.pts ?? 0) ? { s: r.s, label: r.label, t: r.t, pts: r.pts } : b), null);
    prof.teams = [...new Set(prof.rows.map((r) => r.t).filter((t) => t && t !== 'FA'))];
  }

  for (const [s, list] of Object.entries(data.awards ?? {})) for (const a of list) get(a.player)?.awards.push({ s: Number(s), award: a.award, team: a.team ?? null });
  const champion = Object.fromEntries((data.champions ?? []).map((c) => [c.s, c]));
  for (const c of data.champions ?? []) for (const p of new Set([c.mvp, c.coMvp].filter(Boolean).map((x) => get(x)))) p?.finalsMvp.push(Number(c.s));
  for (const [s, names] of Object.entries(data.champRosters ?? {})) {
    for (const name of new Set(names.map((x) => get(x)))) name?.titles.push({ s: Number(s), team: champion[s]?.team ?? null });
  }
  // A title with no list of who won it: being the champion's owner, or Finals MVP while playing for them, settles it.
  const codesOf = (name) => Object.keys(data.teams ?? {}).filter((c) => key(data.teams[c].name) === key(name) || (data.pastNames?.[c] ?? []).some((n) => key(n) === key(name)));
  for (const c of data.champions ?? []) {
    if (data.champRosters?.[c.s]?.length) continue;
    const known = (n) => (n ? byKey.get(key(display.get(key(n)) ?? n)) : null);
    const mvps = [c.mvp, c.coMvp].map(known).filter((p) => p?.rows.some((r) => r.s === Number(c.s) && codesOf(c.team).includes(r.t)));
    for (const p of new Set([known(c.owner), ...mvps].filter(Boolean))) p.titles.push({ s: Number(c.s), team: c.team ?? null });
  }
  for (const [s, lists] of Object.entries(data.allstars ?? {})) {
    for (const p of new Set(lists.flatMap((l) => l.players ?? []).map((x) => get(x)))) {
      if (!p) continue;
      p.allStar += 1;
      p.allStars.push(Number(s));
    }
  }
  for (const h of data.hof ?? []) {
    const p = get(h.player);
    if (p) p.hof = h.class || true; // a member whose class isn't known is still in
  }
  for (const [s, picks] of Object.entries(data.draft ?? {})) for (const d of picks) get(d.player)?.drafted.push({ s: Number(s), pick: d.pick, round: d.round, team: d.team });
  for (const [k, a] of Object.entries(data.avatars ?? {})) {
    const p = byKey.get(k) ?? byKey.get(key(display.get(k)));
    if (p && a?.id && !p.id) p.id = String(a.id);
  }

  const all = [...byKey.values()];
  for (const c of COUNTED) {
    const sorted = all.filter((p) => p.career[c] > 0).sort((a, b) => b.career[c] - a.career[c]);
    let rank = 0;
    sorted.forEach((p, i) => {
      if (i === 0 || p.career[c] < sorted[i - 1].career[c]) rank = i + 1;
      p.ranks[c] = rank;
    });
  }
  for (const p of all) {
    p.awards.sort((a, b) => b.s - a.s);
    p.titles.sort((a, b) => b.s - a.s);
    p.drafted.sort((a, b) => b.s - a.s);
  }

  const byId = new Map(all.filter((p) => p.id).map((p) => [p.id, p]));
  return {
    byKey,
    find: ({ id, name } = {}) => (id && byId.get(String(id))) || (name && byKey.get(key(display.get(key(name)) ?? name))) || null,
  };
}
