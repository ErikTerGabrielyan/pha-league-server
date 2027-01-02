// A made-up tracked season, for tests and sample pictures of the advanced analytics. Never point it at a real database.
// The truth behind every shot is kept, so tests can check that analytics/track.js finds it again.
import zlib from 'node:zlib';

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = (v) => Math.round(v * 10) / 10;

// skill: finishing, range: likes long shots, feed: gets the ball, guard: defending, side: where they shoot from (-1 left, 1 right)
export const SAMPLE_TEAMS = {
  PHI: [['SampleSniper', { skill: 0.9, range: 0.5, feed: 1.5, side: 0.7 }], ['SampleAce', { skill: 0.1, feed: 1, side: -0.5 }], ['SampleStopper', { guard: 1.3, feed: 0.6 }], ['SampleWall', { gk: 1, skill: 0.5 }], ['SampleSub', { feed: 0.9, skill: -0.3 }]],
  TOR: [['DemoDeadeye', { skill: 0.5, range: 0.8, feed: 1.2, side: 0 }], ['DemoDime', { feed: 1.1, side: 0.4 }], ['DemoHawk', { guard: 0.5, feed: 0.8 }], ['DemoGlove', { gk: 1, skill: 0 }], ['DemoBench', { feed: 0.8, skill: -0.5 }]],
  KYO: [['TestTornado', { skill: 0.2, feed: 1.4, side: -0.8 }], ['TestPasser', { feed: 1, side: 0.3 }], ['TestTackler', { guard: 0.2, feed: 0.8 }], ['TestKeeper', { gk: 1, skill: -0.4 }], ['TestExtra', { feed: 0.7 }]],
  NOR: [['MockMissile', { skill: -0.2, range: 0.9, feed: 1.3, side: 0.2 }], ['MockMaker', { feed: 1.1, side: -0.3 }], ['MockMuscle', { guard: 0.8, feed: 0.7 }], ['MockMitts', { gk: 1, skill: 0.2 }], ['MockReserve', { feed: 0.8, guard: -0.5 }]],
};

/** One game in the shape live-feed.js saves, plus `truth`: where each shot was really taken. */
export function sampleGame({ home, away, seed = 1, minutes = 20, id = `live-sample-${seed}`, teams = SAMPLE_TEAMS }) {
  const rnd = random(seed);
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.2;
  const roster = [];
  const idOf = (name) => String(900000 + [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 90000, 7));
  for (const [side, code] of [['H', home], ['A', away]]) for (const [name, o] of teams[code]) roster.push({ name, id: idOf(name), side, gk: !!o.gk, o });
  const on = roster.map((r, i) => i % 5 !== 4);
  const pos = roster.map((r) => (r.side === 'H' ? [80, 94] : [160, 94]));
  const frames = [], plays = [], truth = [];
  const box = new Map(roster.map((r) => [r, { pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0, secs: 0 }]));
  let t = 0, run = 0;
  const score = { H: 0, A: 0 };
  let ball = [120, 94], holder = 0;
  const list = (side, field = true) => roster.map((r, i) => i).filter((i) => roster[i].side === side && on[i] && (!field || !roster[i].gk));
  const frame = () => {
    const spots = [];
    roster.forEach((r, i) => { if (on[i]) spots.push(i + 1, r1(pos[i][0]), r1(pos[i][1])); });
    const b = holder ? pos[holder - 1] : ball;
    frames.push([Math.round(t * 100) / 100, run < minutes * 30 ? 1 : 2, Math.floor(run), score.H, score.A, r1(b[0]), r1(b[1]), 1, holder, spots]);
  };
  const play = (p) => plays.push({ n: plays.length + 1, t: Math.round(t * 100) / 100, pd: run < minutes * 30 ? 1 : 2, ck: Math.floor(run), ...p, sc: { [home]: score.H, [away]: score.A } });
  const code = (side) => (side === 'H' ? home : away);
  // Everyone walks to a target over `secs`; pictures are taken 4 times a second.
  const go = (targets, secs, fly = null) => {
    const from = pos.map((p) => [...p]);
    const b0 = [...ball];
    const steps = Math.max(1, Math.round(secs * 4));
    for (let k = 1; k <= steps; k++) {
      const q = k / steps;
      for (const [i, to] of targets) pos[i] = [from[i][0] + (to[0] - from[i][0]) * q, from[i][1] + (to[1] - from[i][1]) * q];
      if (fly) ball = [b0[0] + (fly[0] - b0[0]) * q, b0[1] + (fly[1] - b0[1]) * q];
      t += 0.25; run += 0.25;
      for (const [r, o] of box) if (on[roster.indexOf(r)]) o.secs += 0.25;
      frame();
    }
  };
  let side = 'H', half = false;
  frame();
  while (run < minutes * 60) {
    if (!half && run >= minutes * 30) {
      half = true;
      for (const s of ['H', 'A']) { const first = roster.findIndex((r) => r.side === s); on[first + 4] = true; on[first + 1 + Math.floor(rnd() * 2)] = false; pos[first + 4] = [s === 'H' ? 80 : 160, 94]; }
    }
    const other = side === 'H' ? 'A' : 'H';
    const world = (u, v) => (side === 'H' ? [240 - u, 94 + v] : [u, 94 - v]);
    const mates = list(side), foes = list(other);
    const pick = (ids) => { let x = rnd() * ids.reduce((a, i) => a + (roster[i].o.feed ?? 1), 0); return ids.find((i) => (x -= roster[i].o.feed ?? 1) <= 0) ?? ids[0]; };
    const shooter = pick(mates);
    const passer = mates[Math.floor(rnd() * mates.length)];
    const o = roster[shooter].o;
    const long = rnd() < 0.15 + 0.35 * (o.range ?? 0);
    const d = long ? 70 + rnd() * 30 : 33 + rnd() * 33;
    const a = clamp((o.side ?? 0) * 22 + gauss() * 30, -65, 65) * (Math.PI / 180);
    const spot = [d * Math.cos(a), d * Math.sin(a)];
    const guard = foes[Math.floor(rnd() * foes.length)];
    const space = 4 + rnd() * rnd() * 45;
    const keeper = list(other, false).find((i) => roster[i].gk);
    const ku = 5 + rnd() * 14, kv = spot[1] * (ku / spot[0]) + gauss() * 4;
    const targets = [];
    for (const i of mates) targets.push([i, i === shooter ? world(...spot) : world(60 + rnd() * 50, (rnd() - 0.5) * 140)]);
    for (const i of foes) targets.push([i, i === guard ? world(Math.max(28, spot[0] - space * 0.8), spot[1] + space * 0.6) : world(40 + rnd() * 40, (rnd() - 0.5) * 120)]);
    targets.push([keeper, world(ku, kv)]);
    targets.push([list(side, false).find((i) => roster[i].gk), world(228, 0)]);
    holder = passer + 1;
    go(targets.map(([i, to]) => [i, [pos[i][0] + (to[0] - pos[i][0]) * 0.6, pos[i][1] + (to[1] - pos[i][1]) * 0.6]]), 7 + rnd() * 5);
    const turn = rnd();
    if (turn < 0.14) { // lost the ball
      const thief = foes[Math.floor(rnd() * foes.length)];
      play({ type: 'takeaway', team: code(other), p: roster[thief].name, q: roster[passer].name });
      box.get(roster[thief]).tka++; box.get(roster[passer]).to++;
      side = other; continue;
    }
    if (passer !== shooter) { holder = 0; ball = [...pos[passer]]; go(targets.map(([i, to]) => [i, [pos[i][0] + (to[0] - pos[i][0]) * 0.5, pos[i][1] + (to[1] - pos[i][1]) * 0.5]]), 0.5, pos[shooter]); }
    holder = shooter + 1;
    go(targets, 1 + rnd());
    // The shot
    const near = foes.map((i) => [i, Math.hypot(pos[i][0] - pos[shooter][0], pos[i][1] - pos[shooter][1])]).sort((x, y) => x[1] - y[1])[0];
    truth.push({ shooter: roster[shooter].name, u: r1(spot[0]), v: r1(spot[1]), ku: r1(ku), kv: r1(kv), defender: roster[near[0]].name, gap: near[1] });
    const shadow = Math.abs(kv - spot[1] * (ku / spot[0]));
    const z = -0.75 - (d - 45) / 28 + shadow / 9 + (o.skill ?? 0) - (roster[keeper].o.skill ?? 0) - 1.1 * Math.exp(-near[1] / 12) * (1 + (roster[near[0]].o.guard ?? 0));
    const goal = rnd() < 1 / (1 + Math.exp(-z));
    const wide = !goal && rnd() < 0.5;
    const s = box.get(roster[shooter]);
    s.sa++;
    holder = 0; ball = [...pos[shooter]];
    const still = pos.map((p, i) => [i, [...p]]);
    go(still, Math.max(0.25, d / 107), world(goal ? -6 : wide ? 0 : ku, goal ? gauss() * 5 : wide ? 25 : kv));
    if (goal) {
      const pts = d >= 68 ? 3 : 1;
      score[side] += pts;
      s.sm++; s.pts += pts;
      const assist = passer !== shooter ? roster[passer] : null;
      if (assist) box.get(assist).ast++;
      box.get(roster[keeper]).ga++;
      go(still, 0.5, ball);
      play({ type: 'goal', team: code(side), p: roster[shooter].name, ...(assist ? { a: assist.name } : {}), pts, dist: Math.round(d) });
    } else if (!wide) {
      holder = keeper + 1;
      box.get(roster[keeper]).sv++;
      play({ type: 'save', team: code(other), p: roster[keeper].name, q: roster[shooter].name });
    } else {
      go(still, 0.5, ball);
      play({ type: 'miss', team: code(side), p: roster[shooter].name });
    }
    truth.at(-1).r = plays.at(-1).type;
    side = other;
  }
  play({ type: 'final' });
  const gk = (s) => 1 + roster.findIndex((r) => r.side === s && r.gk);
  return {
    game: { id, home, away, status: 'final', roster: roster.map(({ o, ...r }) => r), frames, plays, box: [], keepers: [[0, gk('H'), gk('A')]] },
    score: { home: score.H, away: score.A },
    lines: roster.map((r) => ({ team: code(r.side), player_name: r.name, roblox_user_id: r.id, pos: r.gk ? 'GK' : 'F', min: r1(box.get(r).secs / 60), ...Object.fromEntries(Object.entries(box.get(r)).filter(([k]) => k !== 'secs')) })),
    truth,
  };
}

/** Writes a round robin of sample games into a database, as if they had been played and covered. */
export async function addSampleSeason(db, { season, rounds = 1, seed = 1, minutes = 20, at = Date.parse('2027-01-02T20:00:00Z') }) {
  if (!(await db.schema.hasTable('live_games'))) throw new Error('start the live feed once first: it makes the live_games table');
  const codes = Object.keys(SAMPLE_TEAMS);
  const out = [];
  for (let r = 0; r < rounds; r++) {
    for (const home of codes) for (const away of codes) {
      if (home === away) continue;
      const k = seed * 1000 + out.length;
      const g = sampleGame({ home, away, seed: k, minutes });
      const result = `SAMPLE-${season}-${k}`;
      await db('games').insert({ id: result, season, home, away, status: 'final', home_score: g.score.home, away_score: g.score.away, starts_at: at + out.length * 3_600_000, updated_at: at });
      await db('stat_lines').insert(g.lines.map((l) => ({ game_id: result, ...l })));
      await db('live_games').insert({ id: g.game.id, job: String(k), home, away, status: 'final', started_at: at, updated_at: at, result_id: result, data: zlib.gzipSync(JSON.stringify(g.game)) });
      out.push({ result, ...g });
    }
  }
  return out;
}
