// The schedule maker's planning: every shape of season staff might choose has to come out fair and playable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNights, planSeason } from '../src/season-plan.js';

const NOW = Date.parse('2027-01-01T12:00:00Z');
const T = (n, from = 0) => Array.from({ length: n }, (_, i) => `T${i + from}`);
const plan = (o) => planSeason({ groups: [T(8)], start: '2027-02-05', nights: 'Fri 8pm', now: NOW, ...o });
const et = (ms) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(ms);

/** Rules every schedule must keep, whatever its shape. */
function check(p, { perWeek = 1, perNight = 1, atOnce = Infinity } = {}) {
  const teams = Object.keys(p.perTeam);
  const day = (ms) => new Date(ms - 5 * 3600_000).toISOString().slice(0, 10);
  const most = (key) => { const c = {}; for (const g of p.games) for (const t of [g.home, g.away]) c[`${t} ${key(g)}`] = (c[`${t} ${key(g)}`] ?? 0) + 1; return Math.max(...Object.values(c)); };
  assert.equal(most((g) => g.at), 1, 'nobody plays twice at once');
  assert.ok(most((g) => day(g.at)) <= perNight, 'per night');
  assert.ok(most((g) => g.week) <= perWeek, 'per week');
  const at = {};
  for (const g of p.games) { assert.notEqual(g.home, g.away); at[g.at] = (at[g.at] ?? 0) + 1; }
  assert.ok(Math.max(...Object.values(at)) <= atOnce, 'at once');
  for (const t of teams) {
    const h = p.games.filter((g) => g.home === t).length, a = p.games.filter((g) => g.away === t).length;
    assert.ok(Math.abs(h - a) <= 1, `${t} has ${h} home and ${a} away`);
    assert.equal(h + a, p.perTeam[t]);
    if (h + a) assert.ok(p.games.some((g) => g.primetime && (g.home === t || g.away === t)), `${t} has no primetime game`);
  }
  return p;
}
const meets = (p) => { const c = {}; for (const g of p.games) { const k = [g.home, g.away].sort().join(' '); c[k] = (c[k] ?? 0) + 1; } return c; };

test('reads nights the way people write them', () => {
  const s = (x) => parseNights(x).map((n) => `${n.day}@${n.time}`).join(' ');
  assert.equal(s('Fri 7:30pm, Sat 8pm 9pm'), '5@19:30 6@20:00 6@21:00');
  assert.equal(s('Saturdays and Sundays at 8 PM'), '0@20:00 6@20:00');
  assert.equal(s('tues thurs 20:00'), '2@20:00 4@20:00');
  for (const x of ['', 'Fri', 'Fri 8pm Sat', '8pm', 'Fri 8', 'Fri 7:30', 'Fri 13pm', 'Fri 8:75pm', 'Someday 8pm']) assert.throws(() => parseNights(x), { code: 'bad_plan' }, x);
});

test('everyone plays everyone: no wasted weeks for any number of teams', () => {
  for (let n = 2; n <= 16; n++) for (const timesEach of [1, 2, 3]) {
    const p = check(plan({ groups: [T(n)], timesEach }));
    assert.equal(p.games.length, (timesEach * n * (n - 1)) / 2);
    assert.ok(Object.values(meets(p)).every((c) => c === timesEach));
    assert.equal(p.weeks, timesEach * (n % 2 ? n : n - 1), `${n} teams x${timesEach}`);
  }
});

test('a set number of games per team, for any number of teams', () => {
  for (let n = 2; n <= 13; n++) for (let g = 1; g <= 16; g++) {
    const p = check(plan({ groups: [T(n)], gamesPerTeam: g }));
    const counts = Object.values(p.perTeam).sort((a, b) => a - b);
    const short = n * g % 2;
    assert.deepEqual(counts, [...Array(short).fill(g - 1), ...Array(n - short).fill(g)], `${n} teams, ${g} games`);
    const m = Object.values(meets(p));
    assert.ok(Math.max(...m) <= Math.ceil(g / (n - 1)), 'opponents are spread evenly');
  }
});

test('groups, including uneven ones', () => {
  const p = check(plan({ groups: [T(4), T(3, 4), T(4, 7)], timesEach: 2, timesOther: 1, perWeek: 2, nights: 'Fri 8pm, Sat 8pm' }), { perWeek: 2 });
  const group = (t) => (Number(t.slice(1)) < 4 ? 0 : Number(t.slice(1)) < 7 ? 1 : 2);
  const m = meets(p);
  assert.equal(Object.keys(m).length, 55);
  for (const [k, c] of Object.entries(m)) { const [a, b] = k.split(' '); assert.equal(c, group(a) === group(b) ? 2 : 1); }
});

test('limits on nights, weeks and games at once are kept', () => {
  const p = check(plan({ timesEach: 2, perWeek: 2, nights: 'Fri 8pm, Sat 8pm' }), { perWeek: 2 });
  assert.equal(p.weeks, 7);
  check(plan({ timesEach: 1, atOnce: 1, nights: 'Fri 7pm 8pm 9pm, Sun 8pm' }), { atOnce: 1 });
  check(plan({ timesEach: 2, perWeek: 4, perNight: 2, nights: 'Fri 7pm 8pm, Sat 7pm 8pm' }), { perWeek: 4, perNight: 2 });
});

test('a series keeps two teams together for the night and swaps home and away', () => {
  const p = check(plan({ series: 2, timesEach: 2, nights: 'Sat 8pm 8:45pm' }), { perWeek: 2, perNight: 2 });
  assert.equal(p.weeks, 7);
  const first = p.games.filter((g) => g.week === 1);
  for (const g of first) assert.ok(first.some((x) => x.home === g.away && x.away === g.home));
  assert.throws(() => plan({ series: 2, nights: 'Sat 8pm' }), /2 start times/);
  assert.throws(() => plan({ series: 2, timesEach: 3, nights: 'Sat 8pm 9pm' }), /split into series/);
});

test('games stay at the same league time through the clock change, and skipped dates have none', () => {
  const p = check(plan({ timesEach: 2, skip: '2027-02-12, 2027-03-05' }));
  assert.equal(new Set(p.games.map((g) => et(g.at))).size, 1);
  assert.match(et(p.games.at(-1).at), /Fri.*8:00/);
  const days = new Set(p.games.map((g) => new Date(g.at - 5 * 3600_000).toISOString().slice(0, 10)));
  assert.ok(!days.has('2027-02-12') && !days.has('2027-03-05'));
  assert.equal(p.weeks, 14);
  assert.equal(Math.max(...p.games.map((g) => g.week)), 14);
});

test("works around games that are already on the schedule", () => {
  const at = plan({ groups: [T(2)] }).games[0].at;
  assert.ok(plan({ groups: [T(2)], busy: new Map([['T0', [at]]]) }).games[0].at > at);
});

test('choices that cannot work are explained', () => {
  for (const [o, why] of [
    [{ groups: [['A']] }, /at least two/], [{ groups: [['A', 'B', 'A']] }, /twice/], [{ start: '2027-02-30' }, /isn't a date/],
    [{ start: '2026-12-01' }, /later start/], [{ timesEach: 2, gamesPerTeam: 5 }, /not both/], [{ timesOther: 1 }, /groups/],
    [{ groups: [T(30)], timesEach: 4 }, /most I can build/],
  ]) assert.throws(() => plan(o), why);
});

test('a big league plans quickly', () => {
  const t = performance.now();
  check(plan({ groups: [T(30)], timesEach: 1, perWeek: 2, nights: 'Fri 8pm, Sat 8pm' }), { perWeek: 2 });
  assert.ok(performance.now() - t < 3000);
});

const prime = (p) => p.games.filter((g) => g.primetime);
test('primetime is the start time nearest 8 PM unless staff choose, and at least one a week', () => {
  const at = (nights, primetime) => plan({ nights, primetime, timesEach: 2 }).primetimeAt.map((t) => `${t.day}@${t.time}`).join(' ');
  assert.equal(at('Fri 6pm 7:30pm 10pm, Sat 7pm 9pm'), '5@19:30 6@21:00');
  assert.equal(at('Sat 2pm 11:30pm'), '6@23:30');
  assert.equal(at('Fri 6pm 9pm, Sat 8pm', 'Fri 9pm'), '5@21:00');
  assert.throws(() => plan({ nights: 'Fri 8pm', primetime: 'Sat 8pm' }), /Sat 8 PM isn't/);
  const p = check(plan({ nights: 'Fri 7pm 8pm 9pm', atOnce: 2, timesEach: 2 }), { atOnce: 2 });
  assert.equal(prime(p).length, p.weeks);
  assert.ok(prime(p).every((g) => et(g.at).includes('8:00')));
});

test('a team that never plays at the primetime hour trades places to get its game', () => {
  for (let i = 0; i < 20; i++) {
    const p = check(plan({ groups: [T(6)], nights: 'Fri 7pm 8pm 9pm', atOnce: 1, timesEach: 1 }), { atOnce: 1 });
    assert.equal(prime(p).length, 5);
    assert.ok(prime(p).every((g) => et(g.at) === 'Fri 8:00 PM' || et(g.at) === 'Fri, 8:00 PM'), et(prime(p)[0].at));
  }
  // One week only: everybody needs theirs at once.
  assert.equal(prime(check(plan({ gamesPerTeam: 1 }))).length, 4);
  // No room for all of them in the one slot: the plan says who is left out.
  const p = plan({ gamesPerTeam: 1, nights: 'Fri 7pm 8pm 9pm 10pm', atOnce: 1 });
  assert.equal(prime(p).length, 1);
  assert.equal(p.noPrimetime.length, 6);
});

test('a season built in parts comes out even over the whole of it', () => {
  for (let n = 4; n <= 9; n++) for (let g = 1; g <= 5; g++) for (let i = 0; i < 5; i++) {
    const one = plan({ groups: [T(n)], gamesPerTeam: g });
    const ahead = new Map(T(n).map((t) => [t, 0]));
    const count = (p) => { for (const x of p.games) { ahead.set(x.home, ahead.get(x.home) + 1); ahead.set(x.away, ahead.get(x.away) - 1); } };
    count(one);
    const two = plan({ groups: [T(n)], gamesPerTeam: g, start: '2027-06-04', before: new Map(ahead), had: new Set(T(n)) });
    count(two);
    assert.ok([...ahead.values()].every((x) => Math.abs(x) <= 1), `${n} teams, ${g} and ${g}: ${[...ahead.values()]}`);
  }
});
