// Free agency after the draft, and waivers for late joiners (docs/FREE-AGENCY.md).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice, parseLeagueTime } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createDraft } from '../src/draft.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';
import { mondayNoon } from '../src/free-agency.js';
import { handleFreeAgency, handleFreeAgencyButton, handleWaivers, wireFreeAgency } from '../src/bot/free-agency-commands.js';
import { handleGm, handleGmButton } from '../src/bot/gm-commands.js';
import { leagueHandlers } from '../src/bot/league-commands.js';
import { config } from '../src/config.js';

const H = 3600_000;
let db, league, linking, office, settings, signups, hub, draft, fa, clock, news;
const at = (s) => parseLeagueTime(s);
async function join(id, name, discord = `1000000000000${id}`) {
  const { code } = await linking.issueCode({ robloxUserId: id, robloxUsername: name });
  await linking.redeemCode({ discordUserId: discord, discordUsername: name.toLowerCase(), code });
  return hub.act({ user: id, action: 'signup', name, position: 'Defense', experience: 'New' });
}
const final = (home, away, hs, as, when, week = 1) => db('games').insert({ id: `g${home}${away}${when}`, season: 31, week, home, away, status: 'final', home_score: hs, away_score: as, starts_at: when, updated_at: when });

beforeEach(async () => {
  clock = at('2027-01-08 20:00');
  const now = () => clock;
  db = await freshDb();
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 10 });
  for (const [code, name, owner] of [['TOR', 'Toronto Test', '9001'], ['KYO', 'Kyoto Test', '9002'], ['PHI', 'Philly Test', '9003']]) await db('teams').insert({ slug: code.toLowerCase(), code, name, abbreviation: code, active: true, owner_roblox_id: owner });
  league = createLeague(db, { resolveNames: null, now });
  linking = createLinking(db);
  office = createOffice(db, league, linking, { now });
  fa = office.freeAgency;
  settings = createSettings(db);
  signups = createSignups({ db, settings, now });
  hub = createHub({ db, league, office, linking, signups });
  draft = createDraft({ db, league, office, settings, signups, now });
  news = [];
  office.events.on('free_agency', (e) => news.push(e));
  await signups.setOpen(true, 'Season 1');
  for (const [id, name] of [['9001', 'OwnerTor'], ['9002', 'OwnerKyo'], ['9003', 'OwnerPhi'], ['101', 'Drafted'], ['102', 'Undrafted']]) await join(id, name);
  await settings.setDraftPool('signups');
});
afterEach(async () => {
  await office.sweepOffers();
  await new Promise((r) => setTimeout(r, 50)); // what a move sets off runs on its own
  await db.destroy();
});

const offer = (playerId, user = '9001') => hub.act({ user, action: 'offer_sign', playerId });
async function draftAndOpen() {
  clock += H;
  await draft.pick({ user: '9001', teamId: 'TOR', playerId: '101', name: 'Drafted', overall: 1, round: 1, season: 31, stars: 3 });
  clock += H;
  await join('201', 'GapGary'); // after the last pick, before staff run the command
  clock += H;
  return fa.open({ by: 'discord:1' });
}

test('teams cannot offer contracts until free agency opens, then everyone undrafted is released at once', async () => {
  await assert.rejects(offer('102'), /opens after the draft/);
  assert.equal((await hub.view('9001')).freeAgency.state, 'held');
  const r = await draftAndOpen();
  assert.deepEqual(r.free.map((p) => p.name), ['Undrafted']);
  assert.deepEqual(r.late, ['GapGary']);
  assert.match(await offer('102'), /Offer sent to Undrafted/);
  await assert.rejects(fa.open({}), /already open/);
});

test('who signs up after the last pick is on waivers: no offers, no portal post, not in the free agent list', async () => {
  await draftAndOpen();
  assert.match(await join('202', 'LateLarry'), /on waivers\. You can't play until week 10.*worst record picks first/);
  for (const id of ['201', '202']) await assert.rejects(offer(id), /on waivers/);
  await assert.rejects(hub.act({ user: '202', action: 'lft_post', position: 'Defense', note: 'hi' }), /You're on waivers/);
  const v = await hub.view('9001');
  assert.deepEqual(v.freeAgents.map((p) => p.name).filter((x) => x !== 'OwnerTor'), ['Undrafted']);
  assert.deepEqual(v.freeAgency.waivers.players.map((p) => p.name), ['GapGary', 'LateLarry']);
  await assert.rejects(hub.act({ user: '9001', action: 'waiver_claim', playerId: '202' }), /Claims open in week 10/);
  // Somebody who was on a team and is released goes straight to free agency.
  await office.releasePlayer({ robloxUserId: '101', actor: { robloxUserId: '9001' } });
  assert.match(await offer('101', '9002'), /Offer sent/);
});

test('an offer made before the step is checked again when the player accepts', async () => {
  await draftAndOpen();
  await offer('102');
  await fa.close();
  const o = await db('offers').where({ kind: 'sign' }).first();
  await assert.rejects(office.answerOffer({ id: o.id, accept: true, actor: { robloxUserId: '102' } }), /opens after the draft/);
  assert.equal((await db('offers').first()).status, 'pending');
  await fa.open({});
  assert.deepEqual((await fa.status()).players.map((p) => p.name), ['GapGary'], 'opening again keeps late joiners late');
  await office.answerOffer({ id: o.id, accept: true, actor: { robloxUserId: '102' } });
  assert.equal((await hub.view('102')).me.teamId, 'TOR');
});

test('waivers open by themselves on Monday of week 10, and the worst team gets the player', async () => {
  await draftAndOpen();
  await join('202', 'LateLarry');
  await join('203', 'LateLucy');
  await db('ratings').insert({ season: 31, player_key: 'latelarry', player_name: 'LateLarry', stars: 4, rated_at: 1 });
  await final('TOR', 'KYO', 5, 1, at('2027-01-15 20:00'));
  await final('TOR', 'PHI', 5, 4, at('2027-01-16 20:00'));
  await db('games').insert({ id: 'w10', season: 31, week: 10, home: 'TOR', away: 'KYO', status: 'planned', home_score: 0, away_score: 0, starts_at: at('2027-03-19 20:00'), updated_at: 1 });
  clock = at('2027-03-15 11:59');
  await fa.tick();
  assert.equal((await fa.status()).state.waiversAt, null);
  clock = at('2027-03-15 12:00');
  await fa.tick();
  assert.deepEqual(news.at(-1).order, ['KYO', 'PHI', 'TOR']);
  assert.equal(news.at(-1).closesAt, clock + 48 * H);

  // Everybody wants Larry. Kyoto also wants Lucy, Philly has Lucy second, Gary is nobody's.
  const claim = (user, playerId, more = {}) => hub.act({ user, action: 'waiver_claim', playerId, ...more });
  for (const u of ['9001', '9002', '9003']) await claim(u, '202');
  await claim('9002', '203');
  await claim('9003', '203');
  assert.deepEqual((await hub.view('9003')).freeAgency.waivers.claims.map((c) => [c.teamId, c.claims.map((x) => x.name)]), [['PHI', ['LateLarry', 'LateLucy']]]);
  clock += 48 * H - 1;
  await fa.tick();
  assert.equal(await db('roster').where({ season: 31 }).whereNull('left_at').count({ c: '*' }).first().then((r) => r.c), 1);
  clock += 1;
  await fa.tick();
  const team = async (id) => (await db('roster').where({ season: 31, roblox_user_id: id }).whereNull('left_at').first())?.team ?? null;
  assert.deepEqual([await team('202'), await team('203'), await team('201')], ['KYO', 'PHI', null]);
  assert.match((await db('transactions').where({ player: 'LateLarry' }).first()).note, /Claimed off waivers · 4★/);
  assert.deepEqual(news.at(-1).cleared.map((p) => p.name), ['GapGary']);
  assert.match(await offer('201'), /Offer sent to GapGary/);

  // Joining after that still means 48 hours of their own.
  clock += 24 * H;
  assert.match(await join('204', 'VeryLate'), /Teams can claim you now/);
  assert.deepEqual([news.at(-1).action, news.at(-1).player.closesAt], ['joined', clock + 48 * H]);
  clock += 47 * H;
  await fa.tick();
  assert.equal((await fa.status()).players.length, 1);
  clock += H;
  await fa.tick();
  assert.match(await offer('204'), /Offer sent/);
  assert.equal(Number((await db('waiver_claims').count({ c: '*' }).first()).c), 0);
});

test('claims go in rounds, follow the order a team chose, and respect the star cap', async () => {
  await draftAndOpen();
  for (const [id, name, stars] of [['202', 'LateLarry', 4], ['203', 'LateLucy', 2], ['204', 'LateLeo', 1]]) {
    await join(id, name);
    await db('ratings').insert({ season: 31, player_key: name.toLowerCase(), player_name: name, stars, rated_at: 1 });
  }
  await final('TOR', 'KYO', 1, 5, at('2027-01-15 20:00'));
  await final('PHI', 'KYO', 3, 2, at('2027-01-16 20:00')); // TOR 0-1, KYO 1-1, PHI 1-0
  await league.sign({ player: 'BigBen', robloxUserId: '301', team: 'KYO', stars: 5, by: 'x' });
  await league.sign({ player: 'BigBo', robloxUserId: '302', team: 'KYO', stars: 3, by: 'x' });
  await fa.startWaivers();
  const claim = (team, user, player, more = {}) => fa.claim({ team, player, actor: { robloxUserId: user }, ...more });
  await claim('TOR', '9001', 'LateLucy');
  await claim('TOR', '9001', 'LateLeo');
  assert.equal((await claim('TOR', '9001', 'LateLarry', { choice: 1 })).choice, 1);
  assert.deepEqual((await fa.claims('TOR', { robloxUserId: '9001' })).map((c) => c.name), ['LateLarry', 'LateLucy', 'LateLeo']);
  await assert.rejects(fa.claims('TOR', { robloxUserId: '9002' }), /owner, coaches/);
  await assert.rejects(claim('KYO', '9002', 'LateLucy', { release: 'Drafted' }), /isn't on the Kyoto/);
  assert.deepEqual((await claim('KYO', '9002', 'LateLarry')).noRoom, { after: 12, cap: 10 });
  await claim('KYO', '9002', 'LateLarry', { release: '302' });
  await claim('KYO', '9002', 'LateLeo');
  await claim('PHI', '9003', 'LateLarry');
  clock += 48 * H;
  await fa.tick();
  const got = Object.fromEntries(news.at(-1).claimed.map((c) => [c.name, c.team.code]));
  // TOR takes Larry, KYO has lost Larry and takes Leo, then TOR goes again for Lucy.
  assert.deepEqual(got, { LateLarry: 'TOR', LateLeo: 'KYO', LateLucy: 'TOR' });
  assert.equal((await db('roster').where({ roblox_user_id: '302' }).first()).left_at, null, 'nobody is released for a claim that was not needed');
});

test('a claim releases its player only if it needs the room, and one without room fails', async () => {
  await draftAndOpen();
  await join('202', 'LateLarry');
  await db('ratings').insert({ season: 31, player_key: 'latelarry', player_name: 'LateLarry', stars: 4, rated_at: 1 });
  await final('KYO', 'PHI', 0, 5, at('2027-01-15 20:00'));
  await final('TOR', 'PHI', 0, 2, at('2027-01-16 20:00')); // worst first: KYO, TOR, PHI
  await league.sign({ player: 'BigBen', robloxUserId: '301', team: 'KYO', stars: 5, by: 'x' });
  await league.sign({ player: 'BigBo', robloxUserId: '302', team: 'KYO', stars: 5, by: 'x' });
  await league.sign({ player: 'BigBob', robloxUserId: '303', team: 'TOR', stars: 5, by: 'x' });
  await fa.startWaivers();
  await fa.claim({ team: 'KYO', player: '202', actor: { robloxUserId: '9002' } });
  await fa.claim({ team: 'TOR', player: '202', release: '303', actor: { robloxUserId: '9001' } });
  clock += 48 * H;
  await fa.tick();
  const e = news.at(-1);
  assert.deepEqual([e.failed.map((f) => f.team), e.claimed.map((c) => c.team.code)], [['KYO'], ['TOR']]);
  assert.ok((await db('roster').where({ roblox_user_id: '303' }).first()).left_at);
});

test('a test season, or a league without signups, works as before', async () => {
  await db('seasons').where({ number: 31 }).update({ is_test: true });
  assert.match(await offer('102'), /Offer sent/);
  await db('seasons').where({ number: 31 }).update({ is_test: false });
  await db('bot_settings').where({ key: 'signups' }).del();
  assert.match(await offer('101'), /Offer sent/);
  assert.equal((await hub.view('9001')).freeAgency.state, 'none');
  await fa.tick();
});

test('the waiver week starts at noon on Monday, also across a clock change', () => {
  assert.equal(mondayNoon(at('2027-03-14 20:00')), at('2027-03-08 12:00')); // Sunday
  assert.equal(mondayNoon(at('2027-03-15 00:30')), at('2027-03-15 12:00'));
});

// ---------------------------------------------------------------- Discord
function press(o = {}, { staff = true, user = '7', sub = null, customId = null } = {}) {
  const out = {};
  const say = async (m) => void (out.said = m);
  return { out, i: { user: { id: user }, customId, member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getSubcommand: () => sub, getString: (k) => o[k] ?? null, getInteger: (k) => o[k] ?? null, getBoolean: (k) => o[k] ?? null, getNumber: (k) => o[k] ?? null, getUser: () => null },
    reply: say, editReply: say, update: say, deferReply: async () => {} } };
}
const text = (m) => (m.embeds?.[0]?.toJSON().description ?? '') + (m.content ?? '');

test('the Discord commands: staff only, a button to confirm, waivers list, claims and news', async () => {
  const sent = [];
  const old = config.transactionsChannelId;
  config.transactionsChannelId = 'tx';
  wireFreeAgency({ channels: { fetch: async () => ({ send: async (m) => sent.push(['tx', text(m)]) }) }, users: { fetch: async (id) => ({ send: async (m) => sent.push([id, text(m)]) }) } }, { office, league, linking });
  try {
    let p = press({}, { staff: false, sub: 'open' });
    await handleFreeAgency(p.i, { office });
    assert.match(p.out.said.content, /^Only/);
    p = press({}, { sub: 'open' });
    await handleFreeAgency(p.i, { office });
    assert.match(text(p.out.said), /No draft picks are saved/);
    assert.equal(p.out.said.components[0].toJSON().components[0].custom_id, 'fa:open:31');
    assert.equal((await fa.status()).state, null, 'nothing happens before the button');
    p = press({}, { staff: false, customId: 'fa:open:31' });
    await handleFreeAgencyButton(p.i, { office });
    assert.equal((await fa.status()).state, null);
    p = press({}, { customId: 'fa:open:31' });
    await handleFreeAgencyButton(p.i, { office });
    assert.match(p.out.said.content, /\*\*2 players\*\* can sign/);
    clock += H;
    await join('202', 'Late_Larry');
    p = press({ roblox: 'Late_Larry', team: 'TOR', stars: 1 });
    await leagueHandlers.sign(p.i, { linking, league, office });
    assert.match(text(p.out.said), /skip_waivers:True/);
    p = press({ week: 8, hours: 24 }, { sub: 'settings' });
    await handleWaivers(p.i, { office, league });
    assert.match(p.out.said.content, /week 8.*24 hours/);
    p = press({}, { sub: 'open' });
    await handleWaivers(p.i, { office, league });
    p = press({}, { sub: 'list', staff: false });
    await handleWaivers(p.i, { office, league });
    assert.match(text(p.out.said), /Late\\_Larry\*\* · not rated · Defense[\s\S]*1\. /);
    const owner = '10000000000009001';
    p = press({ player: '202' }, { sub: 'claim', user: owner });
    await handleGm(p.i, { office, league, linking });
    assert.match(text(p.out.said), /Late_Larry is your number 1 claim/);
    p = press({}, { sub: 'claims', user: owner });
    await handleGm(p.i, { office, league, linking });
    const id = p.out.said.components[0].toJSON().components[0].custom_id;
    p = press({}, { customId: id, user: owner });
    await handleGmButton(p.i, { office, linking });
    assert.match(text(p.out.said), /no claims in/);
    await fa.claim({ team: 'TOR', player: '202', actor: { discordUserId: owner } });
    clock += 24 * H;
    await fa.tick();
    await new Promise((r) => setTimeout(r, 50));
    const tx = sent.filter(([to]) => to === 'tx').map(([, t]) => t).join('\n');
    assert.match(tx, /Free agency for Season 1 is open/);
    assert.match(tx, /Claims are open until/);
    assert.match(tx, /Late\\_Larry\*\* → Toronto Test/);
    assert.ok(sent.some(([to, t]) => to === owner && /Claims are open/.test(t)));
    assert.ok(sent.some(([to, t]) => to === '1000000000000202' && /claimed you off waivers/.test(t)));
  } finally {
    config.transactionsChannelId = old;
  }
});

test('an owner is no free agent to other teams, and can still join their own roster', async () => {
  await draftAndOpen();
  const seen = async (id) => (await hub.view(id)).freeAgents.map((p) => p.name).sort();
  assert.deepEqual(await seen('102'), ['Undrafted']);
  assert.deepEqual(await seen('9002'), ['OwnerKyo', 'Undrafted']);
  await assert.rejects(offer('9002'), /OwnerKyo owns the Kyoto Test/);
  assert.match(await offer('9001'), /Offer sent to OwnerTor/);
  await office.setOwner({ team: 'KYO', robloxUserId: null });
  assert.ok((await seen('102')).includes('OwnerKyo'));
});

test('an owner who signed themself to play cannot be traded for', async () => {
  await draftAndOpen();
  await offer('9001');
  const o = (await hub.view('9001')).offers[0];
  await hub.act({ user: '9001', action: 'answer', offerId: o.id, accept: true });
  await assert.rejects(hub.act({ user: '9002', action: 'offer_trade', teamId: 'TOR', giveIds: [], getIds: ['9001'] }), /owns TOR/);
});
