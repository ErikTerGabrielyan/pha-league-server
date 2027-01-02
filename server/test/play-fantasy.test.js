import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODES, DAY, HOUR, MON, world } from './play-helpers.js';
import { ROUNDS, onTheClock, rounds, weekName, weekOf } from '../src/play/rules.js';

const code = (c) => (e) => e.code === c;
const WEEK = 7 * DAY;
/** 6 teams of 4 fielders (ids 1001.. by team and star rating) and managers 1..n. */
async function ready(n = 4, o = {}) {
  const w = await world(o);
  for (const [i, c] of CODES.entries()) for (let p = 1; p <= 4; p++) await w.league.sign({ player: `P${c}${p}`, robloxUserId: `${i + 1}00${p}`, team: c, stars: 5 - p, by: 'test' });
  await w.play.configure({ on: true, regularEnd: '2027-03-14', playoffsFirst: '2027-03-22', playoffsEnd: '2027-04-04', playoffTeams: ['AAA', 'BBB', 'CCC'] });
  w.users = Array.from({ length: n }, (_, i) => String(i + 1));
  for (const u of w.users) await w.link(u);
  return w;
}
async function filled(w, o = {}) {
  await w.act('1', 'league_create', { stage: 'season', size: w.users.length, ...o });
  const l = (await w.db('play_leagues'))[0];
  for (const u of w.users.slice(1)) await w.act(u, 'league_join', { code: l.code.toLowerCase() });
  return Number(l.id);
}
const mine = async (w, u, stage = 'season') => (await w.play.view(u)).fantasy[stage];
/** Everybody lets the clock pick. */
async function drafted(w, o) {
  const id = await filled(w, o);
  await w.act('1', 'draft_start', { leagueId: id });
  w.clock.now += w.users.length * ROUNDS * 60_000;
  await w.play.fantasy.tick();
  return id;
}

test('snake order and the matchup plan', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((k) => onTheClock(['a', 'b', 'c'], k)), ['a', 'b', 'c', 'c', 'b', 'a', 'a']);
  for (const k of [2, 3, 4, 5, 6, 7, 8]) {
    const ids = Array.from({ length: k }, (_, i) => `${i}`);
    const pairs = rounds(ids).flat().filter(([, b]) => b !== null).map((p) => [...p].sort().join());
    assert.equal(new Set(pairs).size, (k * (k - 1)) / 2);
    for (const r of rounds(ids)) assert.deepEqual(r.flat().filter((x) => x !== null).sort(), ids);
  }
});

test('joining: one league of each kind, codes, full leagues, and leaving', async () => {
  const w = await ready(4);
  await w.act('1', 'league_create', { stage: 'season', size: 3 });
  const l = await mine(w, '1');
  await assert.rejects(w.act('1', 'league_create', { stage: 'season', size: 4 }), code('duplicate'));
  await w.play.configure({ playoffTeams: CODES });
  await w.act('1', 'league_create', { stage: 'playoffs', size: 4, open: true });
  await assert.rejects(w.act('2', 'league_join', { leagueId: l.id }), code('forbidden'));
  await assert.rejects(w.act('2', 'league_join', { code: 'NOPE22' }), code('no_league'));
  await w.act('2', 'league_join', { code: l.code });
  await w.act('3', 'league_join', { code: l.code });
  await assert.rejects(w.act('4', 'league_join', { code: l.code }), code('too_many'));
  const open = (await w.play.view('4')).openLeagues;
  assert.deepEqual(open.map((x) => [x.stage, x.managers]), [['playoffs', 1]]);
  await w.act('4', 'league_join', { leagueId: open[0].id });
  await assert.rejects(w.act('2', 'league_kick', { leagueId: l.id, managerId: '3' }), code('forbidden'));
  await assert.rejects(w.act('1', 'league_kick', { leagueId: l.id }), code('bad_request'));
  await w.act('1', 'league_kick', { leagueId: l.id, managerId: '3' });
  await w.act('1', 'league_leave', { leagueId: l.id });
  assert.equal((await mine(w, '2')).ownerId, '2');
  await w.act('2', 'league_leave', { leagueId: l.id });
  assert.equal(await mine(w, '2'), null);
  assert.equal((await w.db('play_leagues').where({ stage: 'season' })).length, 0);
});

test('the draft: turns, rules of a team, lists, the clock, and a scheduled start', async () => {
  const w = await ready(4);
  const id = await filled(w, { draftAt: MON + 2 * HOUR });
  const pick = (u, ref) => w.act(u, 'draft_pick', { leagueId: id, ref });
  await assert.rejects(pick('1', '1001'), code('no_draft'));
  w.clock.now = MON + 2 * HOUR + 5000;
  await w.play.fantasy.tick();
  await assert.rejects(pick('2', '1001'), code('not_your_turn'));
  await pick('1', '1001');
  await assert.rejects(pick('2', '1001'), code('pick_taken'));
  await pick('2', 't:AAA');
  await w.act('3', 'draft_queue', { leagueId: id, refs: ['1001', '6004', '2001'] });
  w.clock.now += 61_000; // 3's time runs out: 1001 is gone, so the next on the list
  let v = await mine(w, '1');
  assert.deepEqual(v.teams['3'].map((a) => a.ref), ['6004']);
  assert.equal(v.draft.onClock, '4');
  await pick('4', '2001');
  await pick('4', '3001');
  await pick('3', 't:BBB');
  await assert.rejects(pick('2', 't:CCC'), code('no_room'));
  w.clock.now += 40 * 60_000;
  await assert.rejects(pick('1', '4001'), code('no_draft')); // the clock finished it
  v = await mine(w, '1');
  assert.equal(v.status, 'active');
  for (const u of w.users) {
    assert.equal(v.teams[u].filter((a) => a.kind === 'F').length, 4);
    assert.equal(v.teams[u].filter((a) => a.kind === 'GK').length, 1);
  }
  assert.equal(new Set(Object.values(v.teams).flat().map((a) => a.ref)).size, 20);
  assert.equal(v.startWeek, weekOf(MON) + 1);
  assert.equal(v.lineup.length, 3);
  await assert.rejects(w.act('1', 'league_leave', { leagueId: id }), code('too_late'));
});

test('a draft that would run out of players does not start', async () => {
  const w = await ready(4);
  for (const c of CODES) for (let p = 2; p <= 4; p++) await w.league.release({ player: `P${c}${p}`, by: 'test' });
  const id = await filled(w);
  await assert.rejects(w.act('1', 'draft_start', { leagueId: id }), code('too_few'));
  assert.equal((await mine(w, '1')).status, 'open');
});

test('scoring, lineup locks, the bench, free agents and trades', async () => {
  const w = await ready(2);
  const id = await filled(w);
  await w.act('1', 'draft_start', { leagueId: id });
  const order = [['1', '1001'], ['2', '2001'], ['2', '2002'], ['1', '1002'], ['1', '3001'], ['2', '4001'], ['2', '4002'], ['1', '3002'], ['1', 't:AAA'], ['2', 't:BBB']];
  for (const [u, ref] of order) await w.act(u, 'draft_pick', { leagueId: id, ref });
  const week = MON + WEEK;
  w.clock.now = week + HOUR;
  const act = (u, a, r) => w.act(u, a, { leagueId: id, ...r });
  await act('1', 'lineup', { refs: ['1001', '1002', '3001'] });
  await act('2', 'lineup', { refs: ['2001', '2002', '4001'] });
  await w.schedule('AAA', 'BBB', week + DAY);
  await w.schedule('CCC', 'DDD', week + 3 * DAY);
  w.clock.now = week + DAY + 40 * 60_000;
  await w.result({
    home: 'AAA', away: 'BBB', score: [6, 2], gameId: 'R1',
    box: {
      AAA: [{ name: 'PAAA1', id: '1001', pts: 4, ast: 2, tka: 1, int: 3, to: 2 }, { name: 'Sub', id: '77', sv: 5, ga: 1 }, { name: 'PAAA3', id: '1003', sv: 3, ga: 1 }],
      BBB: [{ name: 'PBBB1', id: '2001', pts: 2 }, { name: 'PBBB2', id: '2002', min: 0 }, { name: 'PBBB4', id: '2004', sv: 4, ga: 6 }],
    },
  });
  let v = await mine(w, '1');
  // 8 + 3 + 1.5 + 3 - 1 = 14.5; goalkeeping 8 saves, 2 allowed, a win = 16 - 1 + 3 = 18
  assert.equal(v.scores['1'].points, 32.5);
  assert.equal(v.scores['2'].points, 4 + 8 - 3);
  // AAA and BBB have played: their players are stuck, CCC and DDD's aren't.
  await assert.rejects(act('1', 'lineup', { refs: ['1001', '3001', '3002'] }), code('locked'));
  await act('1', 'lineup', { refs: ['1001', '1002', '3002'] });
  await act('1', 'lineup', { refs: ['1001', '1002', '3001'] });
  await assert.rejects(act('1', 'add', { ref: '5001', dropRef: '1001' }), code('locked'));
  await assert.rejects(act('1', 'add', { ref: '2003', dropRef: '3002' }), code('locked'));
  await assert.rejects(act('1', 'add', { ref: '4001', dropRef: '3002' }), code('pick_taken'));
  await assert.rejects(act('1', 'add', { ref: 't:CCC', dropRef: '3002' }), code('bad_request'));
  await act('2', 'add', { ref: '5001', dropRef: '4001' });
  await act('2', 'add', { ref: '4003', dropRef: '4002' });
  await assert.rejects(act('2', 'add', { ref: '5002', dropRef: '5001' }), code('too_many'));
  assert.equal((await mine(w, '2')).movesLeft, 0);
  assert.equal((await mine(w, '1')).movesLeft, 2);
  // 1 offers 3001 for 5001.
  await act('1', 'trade_offer', { managerId: '2', giveRef: '3001', getRef: '5001' });
  v = await mine(w, '2');
  assert.deepEqual(v.trades.map((t) => [t.give, t.get, t.canAnswer]), [['PCCC1', 'PEEE1', true]]);
  await assert.rejects(w.act('1', 'trade_answer', { tradeId: v.trades[0].id, accept: true }), code('forbidden'));
  await w.act('2', 'trade_answer', { tradeId: v.trades[0].id, accept: true });
  v = await mine(w, '1');
  assert.deepEqual(v.lineup, ['1001', '1002', '5001']);
  assert.ok(v.teams['2'].some((a) => a.ref === '3001'));
  // 1002 never shows up and 3002 on the bench plays: on Monday the bench counts.
  w.clock.now = week + 3 * DAY + 40 * 60_000;
  const second = { home: 'CCC', away: 'DDD', score: [5, 5], gameId: 'R2', decided: 'TIE', box: { CCC: [{ name: 'PCCC2', id: '3002', pts: 3 }, { name: 'PCCC1', id: '3001', pts: 1 }], DDD: [{ name: 'PDDD1', id: '4001', pts: 5 }] } };
  await w.result(second);
  assert.equal((await mine(w, '1')).scores['1'].points, 32.5);
  w.clock.now = week + WEEK;
  v = await mine(w, '1');
  const m = v.weeks[0].matchups[0];
  assert.deepEqual([m.a, m.pa, m.pb, m.winner], ['1', 38.5, 11, '1']);
  assert.deepEqual(v.table.map((r) => [r.id, r.w, r.l, r.points]), [['1', 1, 0, 38.5], ['2', 0, 1, 11]]);
  // A corrected box score changes the table too. Only two managers: no Flickball Points.
  second.box.CCC[0].pts = 10;
  await w.result(second);
  w.clock.now += 20_000;
  assert.equal((await mine(w, '1')).table[0].points, 52.5);
  assert.deepEqual(await w.play.board('season'), []);
});

/** Plays a game between every pair of neighbours each week; team i's first fielder scores `10 - i`. */
async function season(w, from, to) {
  for (let k = from; k <= to; k++) {
    const at = MON + k * WEEK + DAY + 12 * HOUR;
    for (const [h, a] of [['AAA', 'BBB'], ['CCC', 'DDD'], ['EEE', 'FFF']]) {
      w.clock.now = at;
      const line = (c) => { const i = CODES.indexOf(c); return [1, 2, 3, 4].map((p) => ({ name: `P${c}${p}`, id: `${i + 1}00${p}`, pts: 12 - 2 * i - p + ((k + i) % 3) })); };
      await w.result({ home: h, away: a, score: [3, 1], box: { [h]: line(h), [a]: line(a) } });
    }
  }
}

test('a league starts in the week of the next first game, also for people who come late', async () => {
  const w = await ready(4, { start: MON - 10 * DAY });
  const start = async () => (await w.play.view('1')).nextStart;
  const draft = async (a, b) => {
    await w.act(a, 'league_create', { stage: 'season', size: 2 });
    const l = await mine(w, a);
    await w.act(b, 'league_join', { code: l.code });
    await w.act(a, 'draft_start', { leagueId: l.id });
    w.clock.now += 2 * ROUNDS * 60_000;
    await w.play.fantasy.tick();
    return (await mine(w, a)).startWeek;
  };
  assert.equal((await start()).week, null); // nothing scheduled yet
  const first = MON + 3 * DAY + 20 * HOUR; // Thursday night of week 1
  await w.db('games').insert({ id: 'PLAN1', season: 31, home: 'AAA', away: 'BBB', status: 'planned', starts_at: first, updated_at: w.clock.now });
  assert.deepEqual(await start(), { week: null, from: null, firstGameAt: null, tooLate: false }); // not released: nothing about it is shown
  await w.db('games').where({ id: 'PLAN1' }).del();
  await w.schedule('AAA', 'BBB', first);
  await w.schedule('CCC', 'DDD', first + 8 * DAY);
  assert.deepEqual(await start(), { week: weekOf(MON), from: weekName(weekOf(MON)), firstGameAt: first, tooLate: false });

  // Drafted an hour before opening night: week 1 counts.
  w.clock.now = first - HOUR;
  assert.equal(await draft('1', '2'), weekOf(MON));
  // Once it has begun, a new league starts the week after.
  w.clock.now = first + HOUR;
  assert.equal(await draft('3', '4'), weekOf(MON) + 1);
});

test('a whole season: table, top four, final and Flickball Points', async () => {
  const w = await ready(4);
  const id = await drafted(w);
  await season(w, 1, 6); // five weeks to play: 8 February to 14 March
  w.clock.now = MON + 6 * WEEK + DAY;
  const v = await mine(w, '1');
  assert.equal(v.endWeek - v.startWeek + 1, 5);
  assert.equal(v.over, true);
  assert.deepEqual(v.weeks.map((x) => x.matchups.map((m) => m.round)), [[null, null], [null, null], [null, null], ['Semifinal', 'Semifinal'], ['Final', 'Third place']]);
  assert.equal(v.table.reduce((s, r) => s + r.w + r.l + r.t, 0), 12);
  const final = v.weeks.at(-1).matchups[0];
  assert.ok([final.a, final.b].includes(v.champion));
  assert.equal(new Set(v.places).size, 3);
  const board = await w.play.board('season');
  const won = v.weeks.flatMap((x) => x.matchups).filter((m) => m.winner === v.champion).length;
  assert.equal(board.find((r) => r.id === v.champion).fantasy, 100 + 15 * won);
  assert.equal(board.reduce((s, r) => s + r.points, 0), 175 + 15 * v.weeks.flatMap((x) => x.matchups).filter((m) => m.winner && m.winner !== 'tie').length + 10 * v.weeks.flatMap((x) => x.matchups).filter((m) => m.winner === 'tie').length);
  await assert.rejects(w.act('1', 'lineup', { leagueId: id, refs: [] }), code('too_late'));
  await assert.rejects(w.act('1', 'league_create', { stage: 'season', size: 4 }), code('not_open'));
});

test('five managers: one plays the average each week', async () => {
  const w = await ready(5);
  await drafted(w);
  await season(w, 1, 2);
  w.clock.now = MON + 2 * WEEK + 2 * DAY;
  const v = await mine(w, '1');
  const m = v.weeks[0].matchups.find((x) => x.b === null);
  const rest = w.users.filter((u) => u !== m.a).map((u) => v.weeks[0].matchups.find((x) => x.a === u || x.b === u)).map((x, i) => (x.a === w.users.filter((u) => u !== m.a)[i] ? x.pa : x.pb));
  assert.equal(m.pb, Math.round((rest.reduce((a, b) => a + b, 0) / 4) * 10) / 10);
});

test('playoffs edition: only playoff teams, only playoff games, most points wins', async () => {
  const w = await ready(3, { start: MON + 6 * WEEK });
  const id = await drafted(w, { stage: 'playoffs' });
  let v = await mine(w, '1', 'playoffs');
  assert.ok(v.players.every((p) => ['AAA', 'BBB', 'CCC'].includes(p.team)));
  assert.equal(v.startWeek, weekOf(MON + 7 * WEEK));
  const box = (pts) => ({ AAA: [{ name: 'PAAA1', id: '1001', pts }] });
  w.clock.now = MON + 6 * WEEK + 2 * DAY;
  await w.result({ home: 'AAA', away: 'BBB', score: [9, 1], box: box(9) }); // before the playoffs
  w.clock.now = MON + 7 * WEEK + 2 * DAY;
  await w.result({ home: 'AAA', away: 'BBB', score: [5, 1], box: box(5) });
  w.clock.now = MON + 8 * WEEK + 2 * DAY;
  await w.result({ home: 'AAA', away: 'CCC', score: [2, 1], box: box(2) });
  v = await mine(w, '1', 'playoffs');
  const owner = v.players.find((p) => p.ref === '1001').owner;
  assert.equal(v.table[0].id, owner);
  assert.equal(v.table[0].points, 14);
  assert.equal(v.champion, null);
  await w.play.configure({ playoffsEnd: '2027-04-11' }); // the playoffs run a week longer
  w.clock.now = MON + 9 * WEEK + DAY;
  assert.equal((await mine(w, '1', 'playoffs')).over, false);
  w.clock.now = MON + 10 * WEEK;
  assert.equal((await mine(w, '1', 'playoffs')).champion, owner);
  assert.ok(id);
});

test('games played on a linked alt count for the main', async () => {
  const w = await ready(2);
  await w.linking.redeemCode({ discordUserId: '100000000000000055', discordUsername: 'x', code: (await w.linking.issueCode({ robloxUserId: '1001', robloxUsername: 'PAAA1' })).code });
  await w.linking.redeemCode({ discordUserId: '100000000000000055', discordUsername: 'x', code: (await w.linking.issueCode({ robloxUserId: '9001', robloxUsername: 'SneakyAlt' })).code });
  w.clock.now = MON + DAY;
  await w.result({ home: 'AAA', away: 'BBB', score: [3, 1], box: { AAA: [{ name: 'SneakyAlt', id: '9001', pts: 2 }], BBB: [{ name: 'PBBB1', id: '2001', pts: 1 }] } });
  const list = await w.play.fantasy.pool('season', await w.play.book());
  const games = (ref) => list.find((p) => p.ref === ref).games;
  assert.deepEqual([games('1001'), games('1002'), games('2001')], [1, 0, 1]);
});

test('a league is never bigger than the number of teams to draft from', async () => {
  const w = await ready(4);
  await assert.rejects(w.act('1', 'league_create', { stage: 'season', size: 7 }), code('bad_request'));
  await w.play.configure({ playoffTeams: ['AAA', 'BBB', 'CCC'] });
  const row = await w.db('bot_settings').where({ key: 'play' }).first();
  await w.db('bot_settings').where({ key: 'play' }).update({ value: JSON.stringify({ ...JSON.parse(row.value), playoffTeams: [] }) });
  await assert.rejects(w.act('1', 'league_create', { stage: 'playoffs', size: 3 }), code('not_open')); // dates, but no teams yet
  await w.db('bot_settings').where({ key: 'play' }).update({ value: row.value });
  await assert.rejects(w.act('1', 'league_create', { stage: 'playoffs', size: 4 }), code('bad_request'));
  await w.act('1', 'league_create', { stage: 'playoffs', size: 3 });
  assert.deepEqual((await w.play.view('1')).rules.sizes, { min: 2, max: 6, playoffs: 3 });
});

test('closing the games stops the draft clocks and drops draft times that pass', async () => {
  const w = await ready(4);
  await w.act('1', 'league_create', { stage: 'season', size: 2 });
  const a = await mine(w, '1');
  await w.act('2', 'league_join', { code: a.code });
  await w.act('1', 'draft_start', { leagueId: a.id });
  await w.act('3', 'league_create', { stage: 'season', size: 2, draftAt: w.clock.now + HOUR });
  w.clock.now += 20_000;
  await w.play.configure({ on: false });
  w.clock.now += 5 * HOUR;
  await w.play.configure({ on: true });
  await w.play.fantasy.tick();
  const d = (await mine(w, '1')).draft;
  assert.deepEqual([d.overall, d.endsAt - w.clock.now], [1, 40_000]);
  assert.equal((await mine(w, '3')).draftAt, null);
});
