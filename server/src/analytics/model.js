// How hard was that shot? The chance an average Flickball player scores it, from distance, angle, how much of the goal
// the keeper left open, and how close the nearest defender was. It starts from a reasoned guess and is refitted to the
// league's own shots as they come in, so early numbers lean on the guess and later ones on what really happened.

const HALF_GOAL = 11; // studs: the goal is 22 wide
const BALL_SPEED = 107.5; // studs a second, from the arena's ball script
const KEEPER_SPEED = 16;
const REACTION = 0.25; // seconds before a keeper moves
const REACH = 3.5; // studs a keeper covers without moving

export const TIGHT = 12; // a defender this close (studs) is a pressure shot
export const OPEN = 25; // nobody this close is an open shot

/** Share of the goal the keeper can't get to in time, 0 to 1. */
export function openGoal({ u, v, ku, kv }) {
  if (ku === undefined || ku === null || ku >= u) return 1; // no keeper, or the shooter is already past them
  let open = 0;
  const N = 21;
  for (let i = 0; i < N; i++) {
    const y = -HALF_GOAL + (2 * HALF_GOAL * (i + 0.5)) / N;
    // The ball's line from (u, v) to (0, y), and the keeper's nearest point on it.
    const dx = -u, dy = y - v, len2 = dx * dx + dy * dy || 1;
    const s = Math.min(1, Math.max(0, ((ku - u) * dx + (kv - v) * dy) / len2));
    const off = Math.hypot(u + dx * s - ku, v + dy * s - kv);
    const time = (Math.sqrt(len2) * s) / BALL_SPEED;
    const covers = REACH + KEEPER_SPEED * Math.max(0, time - REACTION);
    open += 1 / (1 + Math.exp(-(off - covers) / 1.5));
  }
  return open / N;
}

/** The goal's width as the shooter sees it, in degrees. */
export const goalAngle = ({ u, v }) => {
  const a = Math.abs(Math.atan2(v + HALF_GOAL, u) - Math.atan2(v - HALF_GOAL, u));
  return (a * 180) / Math.PI;
};
export const distance = ({ u, v }) => Math.hypot(u, v);
export const pressureOf = (s) => (s.gap !== null && s.gap !== undefined && s.gap < TIGHT ? 'tight' : s.gap !== null && s.gap !== undefined && s.gap < OPEN ? 'near' : 'open');

const features = (s) => [1, (s.open ?? openGoal(s)) - 0.5, Math.log(Math.max(1, goalAngle(s)) / 15), (distance(s) - 60) / 20, Math.exp(-(s.gap ?? 60) / 10)];

// Where each fit starts, and how far real shots have to pull to move it (smaller = harder to move).
// The 24 test-season games scored on 32% of shots and on half of the shots that reached the keeper.
const START = { b: [-0.7, 2.4, 0.5, -0.3, -0.6], sd: [1.5, 0.8, 0.4, 0.3, 0.4] };
const ON_GOAL = { b: [0.1, 2.4, 0.3, -0.2, 0], sd: [1.5, 0.8, 0.4, 0.3, 0.001] };
const NO_PRESSURE = { b: [-0.8, 2.4, 0.5, -0.3, 0], sd: [1.5, 0.8, 0.4, 0.3, 0.001] };

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

function solve(A, y) {
  const n = y.length;
  const M = A.map((row, i) => [...row, y[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Logistic regression pulled toward its start, by Newton's method. */
function fit(rows, start) {
  let b = [...start.b];
  const w = start.sd.map((s) => 1 / (s * s));
  for (let round = 0; round < 12 && rows.length; round++) {
    const grad = b.map((x, i) => (start.b[i] - x) * w[i]);
    const H = b.map((_, i) => b.map((__, j) => (i === j ? w[i] : 0)));
    for (const { x, y } of rows) {
      const p = sigmoid(dot(x, b));
      const q = p * (1 - p);
      for (let i = 0; i < b.length; i++) {
        grad[i] += (y - p) * x[i];
        for (let j = 0; j < b.length; j++) H[i][j] += q * x[i] * x[j];
      }
    }
    const step = solve(H, grad);
    b = b.map((x, i) => x + Math.max(-1, Math.min(1, step[i])));
    if (step.every((s) => Math.abs(s) < 1e-6)) break;
  }
  return b;
}

/** shots: every tracked shot to learn from. */
export function buildModel(shots) {
  const rows = shots.map((s) => ({ x: features(s), y: s.r === 'goal' ? 1 : 0, on: s.r !== 'miss' }));
  const all = fit(rows, START);
  const bare = fit(rows, NO_PRESSURE);
  const on = fit(rows.filter((r) => r.on), ON_GOAL);
  return {
    shots: shots.length,
    weights: { all, bare, on },
    chance: (s) => sigmoid(dot(features(s), all)), // the shot itself: for difficulty and goals over expected
    chanceBare: (s) => sigmoid(dot(features(s), bare)), // without the defender: for rating the defender
    chanceOn: (s) => sigmoid(dot(features(s), on)), // given it was on goal: for keepers, who get no credit for wide shots
  };
}

/** A word for a chance of scoring. */
export const difficulty = (chance) => (chance >= 0.5 ? 'Easy' : chance >= 0.3 ? 'Medium' : chance >= 0.15 ? 'Hard' : 'Very hard');

// ---- zones, as the shooter sees them
export const ZONES = [
  ...[['close', 'Close', 0, 45], ['mid', 'Mid-range', 45, 68], ['three', 'Three', 68, 95]].flatMap(([id, name, from, to]) =>
    [['L', 'left'], ['C', 'middle'], ['R', 'right']].map(([s, side]) => ({ id: `${id}-${s}`, name: `${name}, ${side}`, from, to, side: s }))
  ),
  { id: 'deep', name: 'Deep three', from: 95, to: Infinity, side: null },
];
export const ZONE_ANGLE = 25; // degrees off straight ahead where left and right begin
export function zoneOf({ u, v }) {
  const d = Math.hypot(u, v);
  if (d >= 95) return 'deep';
  const a = (Math.atan2(v, Math.max(u, 0.01)) * 180) / Math.PI;
  return `${d < 45 ? 'close' : d < 68 ? 'mid' : 'three'}-${a < -ZONE_ANGLE ? 'L' : a > ZONE_ANGLE ? 'R' : 'C'}`;
}
