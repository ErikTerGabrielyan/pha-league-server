// Open offers after somebody moves: what ends, what waits for cap room, and what their Discord messages say.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHub } from '../src/hub.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { importLeague } from '../src/db/import-league.js';
import { config } from '../src/config.js';
import { wireOfficeEvents } from '../src/bot/office-bot.js';
import { freshDb } from './helpers.js';

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 2, starCap: 10 },
  teams: { TOR: { name: 'Toronto Wizards', primary: '#5AA9F8' }, KYO: { name: 'Kyoto Kitsune', primary: '#C8102E' } },
  seasons: [{ n: 2, name: 'Season 2' }],
  rosters: { 2: {} },
};
const D = (rid) => `9000${rid}`;
let db, league, office, linking, hub, dms, clock, down;
const settle = async () => { for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 15)); await office.sweepOffers(); } };
const msgOf = (rid) => dms.filter((m) => m.to === D(rid) && m.had);
const text = (m) => JSON.stringify(m.embeds[0].data);
const put = (player, rid, team, stars, role = 'P') => league.sign({ player, robloxUserId: rid, team, stars, role, by: 'test' });

before(async () => {
  db = await freshDb();
  config.discordGuildId = '';
  await importLeague(db, seed, { log() {} });
  clock = Date.now();
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking, { now: () => clock });
  hub = createHub({ db, league, office, linking });
  const client = {
    users: { fetch: async (id) => ({ send: async (p) => {
      const m = { to: id, id: String(dms.length + 1), channelId: `dm${id}`, embeds: p.embeds, components: p.components ?? [], had: !!p.components?.length, edits: 0 };
      m.edit = async (q) => { Object.assign(m, q); m.edits++; };
      dms.push(m);
      return m;
    } }) },
    channels: { fetch: async (ch) => {
      if (down) throw new Error('Discord is down');
      return { isTextBased: () => true, messages: { fetch: async (id) => dms.find((m) => m.channelId === ch && m.id === id) ?? Promise.reject(Object.assign(new Error('Unknown Message'), { code: 10008 })) } };
    } },
  };
  wireOfficeEvents(client, { office, league, linking, logger: { warn() {}, log() {} } });
  for (const [rid, name] of [['100', 'OwnerErik'], ['200', 'Star'], ['300', 'KyotoOwner'], ['400', 'Hank'], ['600', 'Kay'], ['800', 'BosOwner']]) {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: D(rid), discordUsername: name.toLowerCase(), code });
  }
});
beforeEach(async () => {
  for (const t of ['offers', 'roster', 'transactions']) await db(t).del();
  await league.ratePlayer({ player: 'Star', stars: 4, by: 'staff' });
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
  await office.setOwner({ team: 'KYO', robloxUserId: '300' });
  await put('Hank', '400', 'TOR', 3);
  [dms, down] = [[], false];
});
after(() => db.destroy());
const status = async (id) => { const o = await db('offers').where({ id: Number(id) }).first(); return [o.status, !!o.held, o.messages === null]; };
const sign = (team, rid) => office.offerSign({ team, robloxUserId: '200', actor: { robloxUserId: rid } });

test('a player signs with one team: the other offer ends in the hub and in Discord', async () => {
  const a = await sign('TOR', '100');
  const b = await sign('KYO', '300');
  await settle();
  const [first, second] = msgOf('200');
  assert.equal((await hub.view('200')).offers.length, 2);
  await office.answerOffer({ id: a.id, accept: true, actor: { robloxUserId: '200' } });
  await settle();
  assert.deepEqual(await status(a.id), ['accepted', false, true]);
  assert.deepEqual(await status(b.id), ['void', false, true]);
  assert.deepEqual([first.components, second.components], [[], []]);
  assert.match(text(first), /already accepted/);
  assert.match(text(second), /no longer open\. Star is on the Toronto Wizards now/);
  assert.equal((await hub.view('200')).offers.length, 0);
  await assert.rejects(office.answerOffer({ id: b.id, accept: true, actor: { robloxUserId: '200' } }), /no longer open\. Star is on the Toronto Wizards now/);
});

test('a team takes an offer back, or it runs out: the message says so', async () => {
  const a = await sign('TOR', '100');
  await settle();
  await office.withdrawOffer({ id: a.id, actor: { robloxUserId: '100' } });
  await settle();
  assert.match(text(msgOf('200')[0]), /The team took this back/);
  await sign('TOR', '100');
  await settle();
  clock += 4 * 86400_000;
  down = true;
  await settle();
  assert.equal(msgOf('200')[1].edits, 0);
  down = false;
  await settle();
  assert.match(text(msgOf('200')[1]), /ran out of time/, 'tried again once Discord is back');
  assert.equal(msgOf('200')[1].edits, 1);
});

test('no cap room: on hold in both places, and open again once there is room', async () => {
  const a = await sign('TOR', '100');
  await settle();
  await put('Kay', '600', 'TOR', 4); // 3 + 4, and Star is 4
  office.announce('transaction', { kind: 'staff' });
  await settle();
  assert.deepEqual(await status(a.id), ['pending', true, false]);
  const [m] = msgOf('200');
  assert.match(text(m), /On hold/);
  assert.equal(m.components.length, 1, 'the buttons stay');
  for (const rid of ['100', '200']) assert.match((await hub.view(rid)).offers[0].text, /On hold/);
  await assert.rejects(office.answerOffer({ id: a.id, accept: true, actor: { robloxUserId: '200' } }), { code: 'over_cap' });
  await office.releasePlayer({ robloxUserId: '600', actor: { robloxUserId: '100' } });
  await settle();
  assert.doesNotMatch(text(m), /On hold/);
  assert.equal(m.edits, 2);
  await office.answerOffer({ id: a.id, accept: true, actor: { robloxUserId: '200' } });
  assert.equal((await status(a.id))[0], 'accepted');
});

test('sign and release: who was to go has left already, so only the room counts', async () => {
  await put('Kay', '600', 'TOR', 4);
  const a = await office.offerSign({ team: 'TOR', robloxUserId: '200', release: ['600'], actor: { robloxUserId: '100' } });
  await office.releasePlayer({ robloxUserId: '600', actor: { robloxUserId: '100' } });
  await settle();
  assert.deepEqual((await status(a.id)).slice(0, 2), ['pending', false]);
});

test('a trade ends as soon as a player in it leaves, and an accepted trade is never taken for an old one', async () => {
  await put('Kay', '600', 'KYO', 3);
  const trade = () => office.offerTrade({ team: 'TOR', toTeam: 'KYO', give: ['400'], get: ['600'], actor: { robloxUserId: '100' } });
  const a = await trade();
  await settle();
  await office.releasePlayer({ robloxUserId: '400', actor: { robloxUserId: '100' } });
  await settle();
  assert.deepEqual(await status(a.id), ['void', false, true]);
  assert.match(text(msgOf('300')[0]), /Hank can't be traded by the Toronto Wizards any more/);
  assert.equal((await hub.view('100')).offers.length, 0);
  await put('Hank', '400', 'TOR', 3);
  const b = await trade();
  await settle();
  await office.answerOffer({ id: b.id, accept: true, actor: { robloxUserId: '300' } });
  await settle();
  assert.deepEqual(await status(b.id), ['accepted', false, true]);
  assert.match(text(msgOf('300')[1]), /already accepted/);
});
