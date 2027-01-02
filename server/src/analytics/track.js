// Turns one finished game's live coverage (positions 4 times a second and the play-by-play, see docs/LIVE-API.md) into
// what the advanced stats need: every shot with where everyone stood, who shared the field, and time on the ball.
// Pure functions: the same game always gives the same answer, so results can be worked out again after a fix.

export const TRACK_VERSION = 1; // raise it when the output changes: saved games are then worked out again

// Field coordinates (studs): x is 0 at Home's goal line and 240 at Away's, z is 0 to 188. Home attacks toward x = 240.
const LENGTH = 240;
const MIDDLE = 94;
const ARC = 68; // just outside the 67.5 arc plus half its line: a goal from here is worth 3
const AWAY_FOR = 5; // someone missing from the picture for less than this (seconds) never left: a respawn, a fall
const LOOK_BACK = 12; // a shot's release is at most this long before its result
const DEFENDER_MAX = 60; // nobody closer than this: nobody was defending

const r1 = (v) => Math.round(v * 10) / 10;
const sideAt = (g, i) => g.roster[i - 1]?.side ?? null;
const spotsOf = (f) => {
  const out = new Map();
  for (let i = 0; i + 2 < f[9].length; i += 3) out.set(f[9][i], [f[9][i + 1], f[9][i + 2]]);
  return out;
};
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Seen by the shooter: u = studs out from the goal line being attacked, v = studs to the right of the goal's middle. */
const facing = (side, [x, z]) => (side === 'H' ? [r1(LENGTH - x), r1(z - MIDDLE)] : [r1(x), r1(MIDDLE - z)]);

/** Who was in goal for a side: the recorded keeper changes, else whoever is marked as keeper, else who is nearest the goal. */
function keeperAt(g, side, t, spots) {
  let k = 0;
  for (const c of g.keepers ?? []) {
    if (c[0] > t) break;
    k = side === 'H' ? c[1] : c[2];
  }
  if (k && spots.has(k)) return k;
  if (g.keepers?.length) return null; // it is known who the keeper was, and they weren't on the field
  const mine = [...spots.keys()].filter((i) => sideAt(g, i) === side);
  const marked = mine.find((i) => g.roster[i - 1].gk);
  if (marked) return marked;
  const goal = [side === 'H' ? 0 : LENGTH, MIDDLE];
  const near = mine.sort((a, b) => gap(spots.get(a), goal) - gap(spots.get(b), goal))[0];
  return near && gap(spots.get(near), goal) < 40 ? near : null;
}

/** The moment the ball left the shooter's hands: everyone's positions then. */
function releaseOf(frames, end, shooters, play) {
  const holds = (j) => shooters.has(frames[j][8]);
  let j = end;
  while (j >= 0 && frames[j][0] >= play.t - LOOK_BACK) {
    if (!holds(j)) { j--; continue; }
    let first = j;
    while (first > 0 && holds(first - 1)) first--;
    // A miss is noticed when somebody picks the ball up. If that was the shooter, this is the rebound, not the shot.
    if (play.type === 'miss' && j === end && play.t - frames[first][0] < 0.6) { j = first - 1; continue; }
    const held = spotsOf(frames[j]);
    const id = frames[j][8];
    if (!held.has(id)) return null;
    const next = frames[j + 1];
    if (!next || next[0] - frames[j][0] > 0.6) return { t: frames[j][0], id, spots: held, f: frames[j] };
    const after = spotsOf(next);
    // Arenas that take an extra picture at every release: the ball is still at the shooter's hands in it.
    if (after.has(id) && gap(after.get(id), [next[5], next[6]]) < 5) return { t: next[0], id, spots: after, f: next };
    // Otherwise it happened between two pictures: halfway is at most an eighth of a second off.
    for (const [i, p] of held) if (after.has(i)) held.set(i, [(p[0] + after.get(i)[0]) / 2, (p[1] + after.get(i)[1]) / 2]);
    return { t: (frames[j][0] + next[0]) / 2, id, spots: held, f: frames[j] };
  }
  return null;
}

/** data: a live_games row's JSON. -> { players, shots, lineups, missed } */
export function readGame(g) {
  const frames = g.frames ?? [];
  const players = [];
  const at = new Map();
  /** A person's place in `players`. The roster lists someone twice if they switched teams. */
  const who = (i) => {
    const r = g.roster[i - 1];
    if (!r) return null;
    const k = `${r.id ?? r.name.toLowerCase()}|${r.side}`;
    if (!at.has(k)) {
      at.set(k, players.length);
      players.push({ id: r.id ?? null, name: r.name, team: r.side === 'H' ? g.home : g.away, secs: 0, ball: 0, touches: 0 });
    }
    return at.get(k);
  };
  const numbers = (name, team) => new Set(g.roster.flatMap((r, i) => (r.name === name && (r.side === 'H' ? g.home : g.away) === team ? [i + 1] : [])));

  // ---- who shared the field, and what happened while they did
  const sides = {};
  for (const s of ['H', 'A']) {
    const sizes = {};
    for (const f of frames) {
      let n = 0;
      for (let i = 0; i < f[9].length; i += 3) if (sideAt(g, f[9][i]) === s) n++;
      sizes[n] = (sizes[n] ?? 0) + 1;
    }
    const usual = Number(Object.entries(sizes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 4);
    sides[s] = { usual: Math.min(5, Math.max(1, usual)), now: [], seen: new Map(), key: null };
  }
  const lineups = new Map();
  const line = (s, t, spots) => {
    const x = sides[s];
    if (!x.now.length) return null;
    const keeper = keeperAt(g, s, t, spots);
    const gk = keeper ? who(keeper) : null;
    const f = x.now.map(who).filter((p) => p !== gk).sort((a, b) => a - b);
    const team = s === 'H' ? g.home : g.away;
    const k = `${team}|${f.join(',')}|${gk}`;
    if (!lineups.has(k)) lineups.set(k, { team, f, gk, secs: 0, gf: 0, ga: 0, pf: 0, pa: 0 });
    return lineups.get(k);
  };
  const goals = (g.plays ?? []).filter((p) => p.type === 'goal' && p.pts && p.team);
  let before = null;
  let nextGoal = 0;
  let holder = 0;
  let moved = -99;
  const current = { H: null, A: null };
  const score = (until) => {
    for (; nextGoal < goals.length && goals[nextGoal].t <= until; nextGoal++) {
      const p = goals[nextGoal];
      for (const s of ['H', 'A']) {
        const l = current[s];
        if (!l) continue;
        const ours = l.team === p.team;
        l[ours ? 'gf' : 'ga']++;
        l[ours ? 'pf' : 'pa'] += p.pts;
      }
    }
  };
  for (const f of frames) {
    score(f[0]);
    const spots = spotsOf(f);
    // Only time the scoreboard clock counts. A long silence (the league server was away) counts for nobody.
    const ran = before && f[2] > before[2] && f[2] - before[2] <= 5 && f[0] - before[0] <= 5 ? f[2] - before[2] : 0;
    for (const s of ['H', 'A']) {
      const x = sides[s];
      if (current[s] && ran) {
        current[s].secs += ran;
        for (const i of new Set(x.now.map(who))) players[i].secs += ran;
      }
      const here = [...spots.keys()].filter((i) => sideAt(g, i) === s);
      for (const i of here) x.seen.set(i, f[0]);
      const kept = x.now.filter((i) => here.includes(i) || f[0] - (x.seen.get(i) ?? -99) < AWAY_FOR);
      // Subs overlap for a moment. Those on the field come first, then anyone who has only just gone.
      const next = [...x.now.filter((i) => here.includes(i)), ...here.filter((i) => !x.now.includes(i)), ...kept.filter((i) => !here.includes(i))].slice(0, x.usual);
      x.now = next;
      current[s] = line(s, f[0], spots);
    }
    // The scoreboard shows whole seconds, so the clock is running if it has moved in the last one.
    if (before && f[2] !== before[2]) moved = f[0];
    if (f[8] && g.roster[f[8] - 1]) {
      const p = players[who(f[8])];
      if (f[8] !== holder) p.touches++;
      else if (f[0] - before[0] <= 1.5 && f[0] - moved < 1.3) p.ball += f[0] - before[0];
    }
    if (f[8]) holder = f[8];
    before = f;
  }
  score(Infinity);

  // ---- every shot
  const shots = [];
  let missed = 0; // shots whose release isn't in the pictures
  let end = -1;
  for (const p of g.plays ?? []) {
    while (end + 1 < frames.length && frames[end + 1][0] <= p.t) end++;
    if (!['goal', 'save', 'miss'].includes(p.type) || p.own) continue;
    const shooter = p.type === 'save' ? p.q : p.p;
    const team = p.type === 'save' ? (p.team === g.home ? g.away : g.home) : p.team;
    if (!shooter || !team) continue;
    const rel = releaseOf(frames, end, numbers(shooter, team), p);
    if (!rel) { missed++; continue; }
    const side = team === g.home ? 'H' : 'A';
    const other = side === 'H' ? 'A' : 'H';
    const [u, v] = facing(side, rel.spots.get(rel.id));
    const k = p.type === 'save' ? [...numbers(p.p, p.team)].find((i) => rel.spots.has(i)) ?? null : keeperAt(g, other, rel.t, rel.spots);
    let near = null;
    for (const [i, spot] of rel.spots) {
      if (sideAt(g, i) !== other || i === k) continue;
      const d = gap(spot, rel.spots.get(rel.id));
      if (d < DEFENDER_MAX && (!near || d < near.d)) near = { i, d };
    }
    const d = Math.hypot(u, v);
    shots.push({
      n: p.n, t: r1(rel.t), pd: p.pd, ck: p.ck, team,
      p: who(rel.id), a: p.a ? who([...numbers(p.a, team)][0]) : null,
      gk: k ? who(k) : null, near: near ? who(near.i) : null, gap: near ? r1(near.d) : null,
      u, v, ...(k ? { ku: facing(side, rel.spots.get(k))[0], kv: facing(side, rel.spots.get(k))[1] } : {}),
      r: p.type, pts: p.type === 'goal' ? p.pts ?? 1 : 0, worth: p.type === 'goal' ? p.pts ?? 1 : d >= ARC ? 3 : 1,
      lead: team === g.home ? rel.f[3] - rel.f[4] : rel.f[4] - rel.f[3],
    });
  }
  for (const p of players) { p.ball = r1(p.ball); p.secs = r1(p.secs); }
  return { players, shots, lineups: [...lineups.values()].filter((l) => l.secs > 0 || l.gf + l.ga > 0).map((l) => ({ ...l, secs: r1(l.secs) })), missed };
}
