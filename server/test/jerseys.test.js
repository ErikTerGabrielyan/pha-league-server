// Home and away jerseys, primetime, and the warnings when a change makes the season uneven.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createSettings } from '../src/settings.js';
import { createArenaGames } from '../src/arena-games.js';
import { createSeasonSchedule } from '../src/season-schedule.js';
import { config } from '../src/config.js';
import { hasKit, jerseysFor, looksAlike, whyNot } from '../src/kits.js';
import { handleSchedule, wireOfficeEvents } from '../src/bot/office-bot.js';
import { handleSeasonBuild } from '../src/bot/season-builder.js';
import { handleGm } from '../src/bot/gm-commands.js';

const T0 = Date.parse('2027-02-01T17:00:00Z');
const at = (d) => T0 + d * 86_400_000;
const staff = { staff: true, discordUserId: '1' };
const TEAMS = { PHI: 'Philadelphia Phantoms', TOR: 'Toronto Wizards', PHX: 'Phoenix Prophecy', NOR: 'Northern Nightmares', KYO: 'Kyoto Kitsune', EDM: 'Edmonton Elders' };
let db, league, linking, office, settings, arena, maker, posts, events, clock;
const saved = {};
const client = Object.assign(new EventEmitter(), { channels: { fetch: async (id) => ({ id, isTextBased: () => true, send: async (m) => { posts.push({ channel: id, ...m }); return { id: '1' }; } }) }, users: { fetch: async () => ({ send: async () => ({}) }) } });
before(() => { for (const k of ['scheduleChannelId', 'staffChannelId']) saved[k] = config[k]; Object.assign(config, { scheduleChannelId: 'schedule', staffChannelId: 'staff' }); });
after(async () => { Object.assign(config, saved); await db?.destroy(); });
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  clock = T0; posts = []; events = [];
  const now = () => clock;
  league = createLeague(db, { resolveNames: null, now });
  linking = createLinking(db);
  office = createOffice(db, league, linking, { now });
  settings = createSettings(db);
  await db('teams').del();
  for (const [code, name] of Object.entries(TEAMS)) await league.addTeam({ code, name, primary: '#112233', secondary: '#ffffff' });
  for (const [i, code] of ['TOR', 'KYO', 'PHI'].entries()) {
    const { code: c } = await linking.issueCode({ robloxUserId: `${100 + i}`, robloxUsername: `Owner${code}` });
    await linking.redeemCode({ discordUserId: `1000000000000000${i}`, discordUsername: `owner${i}`, code: c });
    await office.setOwner({ team: code, robloxUserId: `${100 + i}` });
  }
  arena = createArenaGames({ db, league, office, settings, now });
  maker = createSeasonSchedule({ db, league, office, settings, now });
  wireOfficeEvents(client, { office, league, linking, logger: { log() {}, warn(...a) { assert.fail(a.join(' ')); } } });
  office.events.on('schedule', (e) => events.push(e));
});
const settle = () => new Promise((r) => setTimeout(r, 40));
async function run(handler, sub, opts = {}, user = '1') {
  let last;
  const show = async (m) => { last = typeof m === 'string' ? { content: m } : m; };
  const get = (n) => opts[n] ?? null;
  await handler({ user: { id: user }, member: { permissions: { has: () => false }, roles: { cache: user === '1' ? [{ name: config.transactionRoleNames[0] }] : [] } }, options: { getSubcommand: () => sub, getString: get, getInteger: get, getBoolean: get, getUser: get }, deferReply: async () => {}, reply: show, editReply: show }, { office, league, linking, settings, seasonSchedule: maker });
  await settle();
  return last;
}
const add = (home, away, day, more = {}) => office.scheduleGame({ home, away, startsAt: at(day), actor: staff, ...more });

test('home wears home and away wears away, Kyoto in pink included', () => {
  for (const home of Object.keys(TEAMS)) for (const away of Object.keys(TEAMS)) {
    if (home === away) continue;
    const j = jerseysFor({ home, away });
    assert.deepEqual(j, { home: 'home', away: 'away' }, `${away} at ${home}`);
    assert.equal(looksAlike(home, j.home, away, j.away), home === 'KYO', 'the one look-alike the league accepts');
  }
  assert.deepEqual(jerseysFor({ home: 'XXX', away: 'PHI' }), { home: 'home', away: 'away' }, 'a team nobody checked yet');
  // A jersey chosen for a game that isn't primetime any more doesn't count.
  assert.equal(jerseysFor({ home: 'TOR', away: 'PHI', home_jersey: 'alternate', primetime: false }).home, 'home');
});

test('no choice a team may make ends in two jerseys that look alike', () => {
  for (const home of Object.keys(TEAMS)) for (const away of Object.keys(TEAMS)) {
    if (home === away) continue;
    for (const a of ['home', 'away']) for (const b of [null, 'alternate', 'color_rush']) {
      const g = { home, away, primetime: true };
      if (b && !whyNot(g, a, b)) g[`${a}Jersey`] = b;
      const other = a === 'home' ? 'away' : 'home';
      if (!whyNot(g, other, 'alternate')) g[`${other}Jersey`] = 'alternate';
      const j = jerseysFor(g);
      assert.ok((j.home === 'home' && j.away === 'away') || !looksAlike(home, j.home, away, j.away), `${away} ${j.away} at ${home} ${j.home}`);
      assert.ok(hasKit(home, j.home) && hasKit(away, j.away));
      for (const s of ['home', 'away']) if (g[`${s}Jersey`]) assert.equal(j[s], g[`${s}Jersey`]);
    }
  }
});

test('a jersey is checked against what the other team wears now, also going back to normal', () => {
  assert.match(whyNot({ home: 'KYO', away: 'PHX', primetime: true }, 'away', 'alternate'), /looks too much like/);
  assert.equal(whyNot({ home: 'KYO', away: 'PHX', primetime: true, homeJersey: 'alternate' }, 'away', 'alternate'), null);
  const g = { home: 'NOR', away: 'PHI', primetime: true, homeJersey: 'alternate', awayJersey: 'alternate' };
  assert.match(whyNot(g, 'home', 'normal'), /home looks too much like PHI's alternate/);
  assert.equal(whyNot(g, 'away', 'normal'), null);
});

test('a built season is even, gives every team primetime, and says so in the draft', async () => {
  const m = await run(handleSeasonBuild, 'build', { start: '2027-02-05', nights: 'Fri 7pm 8pm, Sat 9pm', times_each: 2 });
  const d = await maker.current();
  assert.match(m.embeds[0].data.description, /as many home as away games\n⭐ 10 primetime games, Fri 8 PM, Sat 9 PM\. Every team has at least one/);
  assert.match(m.files[0].attachment.toString(), /\[PRIMETIME\]/);
  await maker.publish(d.id, { actor: staff });
  const b = await office.balance();
  assert.deepEqual(b.problems, []);
  for (const t of b.teams) { assert.equal(t.home, 5); assert.equal(t.away, 5); assert.ok(t.primetime >= 1); }
  const again = await run(handleSchedule, 'balance');
  assert.match(again.embeds[0].data.description, /Home and away are even, and every team has a primetime game/);
  assert.match((await run(handleSchedule, 'list')).embeds[0].data.description, /⭐ Primetime/);
});

test('the arena, the hub and the website all get the jerseys and the primetime flag', async () => {
  const g = await add('KYO', 'TOR', 1, { primetime: true });
  await add('PHI', 'NOR', 1);
  await office.chooseJersey({ id: g.id, team: 'KYO', jersey: 'alternate', actor: staff });
  const want = { primetime: true, jerseys: { home: 'alternate', away: 'away' } };
  const pick = ({ primetime, jerseys }) => ({ primetime, jerseys });
  assert.deepEqual(pick((await arena.list()).games.find((x) => x.id === g.id)), want);
  assert.deepEqual(pick((await arena.game(g.id)).game), want);
  assert.deepEqual(pick((await createHub({ db, league, office, linking, arenaGames: arena }).view('100')).schedule.find((x) => x.id === g.id)), want);
  assert.deepEqual((await arena.list()).games.find((x) => x.home.code === 'PHI').alike, [['away', 'away'], ['alternate', 'home']]);
  const { alike } = (await arena.game(g.id)).game;
  assert.deepEqual(alike, [['home', 'away'], ['away', 'away']], 'Kyoto pink against Toronto white');
  const live = (await league.publicLive()).games;
  assert.deepEqual(pick(live.find((x) => x.id === g.id)), want);
  assert.deepEqual(pick(live.find((x) => x.home === 'PHI')), { primetime: false, jerseys: { home: 'home', away: 'away' } });
  // The result is filed as a row of its own, here with the sides the other way round.
  const { number: season } = await league.currentSeason();
  await db('games').insert({ id: 'R1', season, home: 'TOR', away: 'KYO', status: 'final', home_score: 9, away_score: 4, starts_at: g.startsAt, updated_at: clock, schedule_id: g.id });
  const done = (await league.publicLive()).games.find((x) => x.id === 'R1');
  assert.deepEqual(pick(done), { primetime: true, jerseys: { home: 'away', away: 'alternate' } });
  assert.deepEqual((await office.balance()).teams.find((t) => t.code === 'KYO'), { code: 'KYO', name: 'Kyoto Kitsune', home: 1, away: 0, primetime: 1 }, 'a played game counts once');
});

test('owners pick an alternate for their primetime game until it starts', async () => {
  const g = await add('TOR', 'PHI', 1, { primetime: true });
  const normal = await add('TOR', 'PHI', 3);
  const wear = (game, jersey, user = '10000000000000000') => run(handleGm, 'jersey', { game, jersey }, user).then((m) => m.content);
  assert.equal(await wear(g.id, 'alternate'), '⭐ Primetime. At home, Toronto Wizards wear their alternate jersey. Away, Philadelphia Phantoms wear their away jersey.');
  assert.deepEqual((await arena.game(g.id)).game.jerseys, { home: 'alternate', away: 'away' });
  assert.match(await wear(g.id, 'color_rush'), /don't have a color rush jersey in the arena yet/);
  assert.match(await wear(normal.id, 'alternate'), /are for primetime games/);
  assert.match(await wear(g.id, 'alternate', '10000000000000001'), /KYO don't play in that game/);
  const nor = await add('NOR', 'PHI', 5, { primetime: true });
  assert.equal(await wear(nor.id, 'alternate', '10000000000000002'), "Philadelphia Phantoms' alternate looks too much like Northern Nightmares' home jersey.");
  assert.match(await wear(g.id, 'normal'), /Toronto Wizards wear their home jersey/);
  assert.match((await run(handleSchedule, 'jersey', { game: g.id, team: 'PHI', jersey: 'alternate' })).content, /Phantoms wear their alternate/);
  await assert.rejects(office.chooseJersey({ id: g.id, team: 'PHI', jersey: 'normal', actor: { discordUserId: '10000000000000000' } }), { code: 'forbidden' });
  clock = at(1);
  assert.match(await wear(g.id, 'alternate'), /has started/);
  assert.ok(!posts.some((p) => /alternate/i.test(JSON.stringify(p))), 'choosing a jersey posts nothing');
});

test('only jerseys the arena has can be picked: no color rush in the menus, no alternate for Edmonton', async () => {
  const { commandDefinitions } = await import('../src/bot/commands.js');
  for (const name of ['gm', 'schedule']) {
    const option = commandDefinitions.find((c) => c.name === name).options.find((o) => o.name === 'jersey').options.find((o) => o.name === 'jersey');
    assert.deepEqual(option.choices.map((c) => c.value), ['alternate', 'normal']);
  }
  const primetime = { home: 'EDM', away: 'PHI', primetime: true };
  assert.match(whyNot(primetime, 'home', 'alternate'), /don't have an alternate jersey in the arena yet/);
  // Even if one was saved somehow, the arena is told to use the normal jersey.
  assert.deepEqual(jerseysFor({ ...primetime, home_jersey: 'alternate', away_jersey: 'color_rush' }), { home: 'home', away: 'away' });
});

test('a moved game stays primetime; changes that tip the balance warn staff', async () => {
  const g = await add('TOR', 'PHI', 1, { primetime: true });
  await add('PHI', 'TOR', 8);
  await office.chooseJersey({ id: g.id, team: 'TOR', jersey: 'alternate', actor: staff });
  const moved = await office.rescheduleGame({ id: g.id, startsAt: at(2), actor: staff });
  assert.ok(moved.primetime);
  assert.equal(moved.jerseys.home, 'alternate');

  const swapped = await run(handleSchedule, 'edit', { game: g.id, swap_sides: true });
  assert.match(swapped.content, /At home, Philadelphia Phantoms wear their home jersey\. Away, Toronto Wizards wear their alternate/);
  assert.match(swapped.content, /⚠️ Philadelphia Phantoms now have 2 home games and 0 away\.\n⚠️ Toronto Wizards now have 0 home games and 2 away\./);
  assert.match(JSON.stringify(posts.at(-1).embeds[0].data), /HOME AND AWAY SWITCHED.*Philadelphia Phantoms\*\* are now at home/);
  const back = await run(handleSchedule, 'edit', { game: g.id, swap_sides: true });
  assert.ok(!back.content.includes('⚠️'));

  const off = await run(handleSchedule, 'edit', { game: g.id, primetime: false });
  assert.match(off.content, /Toronto Wizards no longer have a primetime game/);
  assert.match(off.content, /Toronto Wizards wear their home jersey/);
  await office.editGame({ id: g.id, primetime: true, actor: staff });
  assert.match((await run(handleSchedule, 'cancel', { game: g.id })).content, /Philadelphia Phantoms no longer have a primetime game/);
  assert.match((await run(handleSchedule, 'add', { home: 'PHI', away: 'NOR', when: '2027-02-20 20:00' })).content, /⚠️ Philadelphia Phantoms now have 2 home games and 0 away/);
  // Black at home against Northern's white is fine. Away against their black it isn't, so the choice goes.
  const dark = await add('PHI', 'NOR', 30, { primetime: true });
  assert.equal((await office.chooseJersey({ id: dark.id, team: 'PHI', jersey: 'alternate', actor: staff })).jerseys.home, 'alternate');
  assert.deepEqual((await office.editGame({ id: dark.id, swap: true, actor: staff })).jerseys, { home: 'home', away: 'away' });
  await assert.rejects(office.editGame({ id: 'x', swap: true, actor: { robloxUserId: '100' } }), { code: 'forbidden' });
});

test('an extra game two owners agree on is at home for the team short of home games', async () => {
  await add('TOR', 'PHI', 1);
  await add('NOR', 'KYO', 1);
  const ask = async (team, toTeam, day, who, answerer) => {
    const o = await office.offerGame({ team, toTeam, at: at(day), actor: { robloxUserId: who } });
    return (await office.answerOffer({ id: o.id, accept: true, actor: { robloxUserId: answerer } })).message;
  };
  assert.match(await ask('TOR', 'KYO', 3, '100', '101'), /Toronto Wizards at Kyoto Kitsune/);
  assert.match(await ask('TOR', 'KYO', 4, '100', '101'), /Kyoto Kitsune at Toronto Wizards/, 'all even: the team that asked is at home');
  await settle();
  assert.ok(!posts.some((p) => p.channel === 'staff'));
  await add('KYO', 'NOR', 6);
  await add('KYO', 'NOR', 7); // both are a home game ahead now, so one of them has to go two ahead
  await ask('TOR', 'KYO', 9, '100', '101');
  await settle();
  const told = posts.filter((p) => p.channel === 'staff');
  assert.equal(told.length, 1);
  assert.match(told[0].content, /Toronto Wizards now have 3 home games and 1 away/);
});

test('a later part of the season evens out the first, hidden weeks included', async () => {
  const build = async (start) => { const d = await maker.build({ start, nights: 'Fri 8pm', gamesPerTeam: 3 }); await maker.publish(d.id, { weekly: true, actor: staff }); return d; };
  await build('2027-02-05');
  const two = await build('2027-03-05');
  const b = await office.balance();
  for (const t of b.teams) assert.equal(t.home, 3, t.code);
  assert.deepEqual(two.noPrimetime, []);
  assert.deepEqual(b.problems, []);
});

test('sides are fixed once the arena is open, or a server was already made for the game', async () => {
  const swap = (id) => office.editGame({ id, swap: true, actor: staff });
  const g = await add('TOR', 'PHI', 1);
  clock = at(1) - 61 * 60_000;
  assert.equal((await swap(g.id)).home, 'PHI');
  clock = at(1) - 60 * 60_000;
  await assert.rejects(swap(g.id), /arena is already open/);
  assert.ok((await office.editGame({ id: g.id, primetime: true, actor: staff })).primetime);
  const early = await add('NOR', 'EDM', 5);
  await arena.enter({ gameId: early.id, place: '123', staff: true });
  await assert.rejects(swap(early.id), /arena is already open/);
});

test('two teams choosing at the same moment never both save unchecked', async () => {
  const g = await add('TOR', 'PHI', 1, { primetime: true });
  const r = await Promise.allSettled([office.chooseJersey({ id: g.id, team: 'TOR', jersey: 'alternate', actor: staff }), office.chooseJersey({ id: g.id, team: 'PHI', jersey: 'alternate', actor: staff })]);
  for (const x of r) if (x.status === 'rejected') assert.match(x.reason.message, /just changed/);
  const worn = (await arena.game(g.id)).game.jerseys;
  assert.equal([worn.home, worn.away].filter((j) => j === 'alternate').length, r.filter((x) => x.status === 'fulfilled').length);
});
