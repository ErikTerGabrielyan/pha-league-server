// Signing somebody over the star cap: the team picks who to release, and that only happens if the player signs.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createHub } from '../src/hub.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { gmAutocomplete, handleGm, handleGmButton } from '../src/bot/gm-commands.js';
import { createPortalBot } from '../src/bot/portal-commands.js';
import { offerSummary } from '../src/bot/office-bot.js';

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 2, starCap: 10 },
  teams: { TOR: { name: 'Toronto Wizards', primary: '#5AA9F8' }, KYO: { name: 'Kyoto Kitsune', primary: '#C8102E' } },
  seasons: [{ n: 2, name: 'Season 2' }],
  rosters: { 2: {} },
};
let db, league, linking, office, hub, portalBot, moves, offers;
const D = (rid) => `1000000000000${rid}`;
const act = (user, action, more = {}) => hub.act({ user, action, ...more });
const fails = (job, re) => assert.rejects(job, (e) => (assert.match(e.message, re), true));
const onTeam = async (code) => (await league.teamSummary(code)).roster.map((r) => r.name).sort();
const offerTo = async (user, kind = 'sign') => (await hub.view(user)).offers.find((o) => o.kind === kind);
const parts = (i) => (i.components ?? []).flatMap((r) => r.toJSON().components);
function press(rid, { button, values, sub, opts = {}, member } = {}) { // no guild or member: a button in a DM
  const i = { customId: button, values, user: { id: D(rid) }, options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getUser: () => member }, deferReply: async () => {} };
  for (const k of ['reply', 'editReply', 'update']) i[k] = async (m) => Object.assign(i, { said: m.content, components: m.components });
  return i;
}

before(async () => {
  db = await freshDb();
  await importLeague(db, seed, { log() {} });
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking);
  hub = createHub({ db, league, office, linking });
  portalBot = createPortalBot({ client: {}, portal: hub.portal, office, linking, media: {}, logger: { log() {}, warn() {} }, guildId: 'g' });
  office.events.on('transaction', (e) => moves.push(`${e.kind} ${e.player}`));
  office.events.on('offer', (e) => offers.push(e));
  for (const [rid, name] of [['100', 'OwnerErik'], ['200', 'Star'], ['300', 'KyotoOwner'], ['400', 'Hank'], ['500', 'Coach'], ['600', 'Kay'], ['700', 'Small']]) {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: D(rid), discordUsername: name.toLowerCase(), code });
  }
});
beforeEach(async () => {
  for (const t of ['offers', 'roster', 'transactions']) await db(t).del();
  for (const [name, stars] of [['Star', 4], ['Small', 1]]) await league.ratePlayer({ player: name, stars, by: 'staff' });
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
  await office.setOwner({ team: 'KYO', robloxUserId: '300' });
  for (const [player, robloxUserId, stars, role] of [['OwnerErik', '100', 3, 'P'], ['Hank', '400', 3, 'P'], ['Coach', '500', 2, 'AHC'], ['Kay', '600', 1.5, 'P']]) if (!(await onTeam('TOR')).includes(player)) await league.sign({ player, robloxUserId, team: 'TOR', stars, role, by: 'test' });
  await db('roster').where({ roblox_user_id: '100' }).update({ role: 'OWN', stars: 3 });
  [moves, offers] = [[], []];
});
after(async () => { portalBot.stop(); await db.destroy(); });

test('over the cap needs a release, and enough of one', async () => { // Toronto is at 9.5 of 10, Star is 4
  await fails(act('100', 'offer_sign', { playerId: '200' }), /13.5★, over the 10★ cap .*Pick who to release/);
  await fails(act('100', 'offer_sign', { playerId: '200', releaseIds: ['600'] }), /12★ even after releasing Kay, over the 10★ cap. Release more/);
  await fails(act('100', 'offer_sign', { playerId: '200', releaseIds: ['100'] }), /owns the team/);
  await fails(act('100', 'offer_sign', { playerId: '200', releaseIds: ['300'] }), /isn't on the Toronto Wizards/);
  assert.match(await act('100', 'offer_sign', { playerId: '200', releaseIds: ['400', '500'] }), /Hank and Coach will only be released if they sign/);
  assert.equal((await onTeam('TOR')).length, 4); // nobody has gone yet
});

test('the release happens with the signing, and the player is not told', async () => {
  await act('100', 'offer_sign', { playerId: '200', releaseIds: ['400', '500'] });
  const o = await offerTo('200');
  assert.doesNotMatch(JSON.stringify(o), /Hank|Coach|elease/);
  assert.doesNotMatch(offerSummary(offers[0].offer), /Hank|Coach/);
  assert.match((await offerTo('100')).text, /Releases Hank and Coach if they sign/);
  await act('200', 'answer', { offerId: o.id, accept: true });
  assert.deepEqual(await onTeam('TOR'), ['Kay', 'OwnerErik', 'Star']);
  assert.deepEqual(moves, ['release Hank', 'release Coach', 'sign Star']);
  assert.equal((await league.teamSummary('TOR')).used, 8.5);
});

test('saying no releases nobody', async () => {
  await act('100', 'offer_sign', { playerId: '200', releaseIds: ['400', '500'] });
  await act('200', 'answer', { offerId: (await offerTo('200')).id, accept: false });
  assert.equal((await onTeam('TOR')).length, 4);
});

test('nobody is released who no longer has to be', async () => {
  await act('100', 'offer_sign', { playerId: '200', releaseIds: ['400', '500'] });
  await act('100', 'release', { playerId: '500' });
  await act('100', 'release', { playerId: '600' });
  await act('200', 'answer', { offerId: (await offerTo('200')).id, accept: true }); // 6 and 4 fit
  assert.deepEqual(await onTeam('TOR'), ['Hank', 'OwnerErik', 'Star']);
});

test('no room any more: nobody moves, the offer stays and the team hears once', async () => {
  await act('100', 'offer_sign', { playerId: '200', releaseIds: ['400', '500'] });
  await act('100', 'offer_sign', { playerId: '700', releaseIds: ['400'] });
  await act('700', 'answer', { offerId: (await offerTo('700')).id, accept: true }); // Hank goes for Small: 7.5
  await db('roster').where({ roblox_user_id: '600' }).update({ stars: 4 }); // and staff rate Kay higher: 10
  const id = (await offerTo('200')).id;
  for (let i = 0; i < 2; i++) await fails(act('200', 'answer', { offerId: id, accept: true }), /^Toronto Wizards don't have room/);
  assert.deepEqual(await onTeam('TOR'), ['Coach', 'Kay', 'OwnerErik', 'Small']);
  assert.equal(offers.filter((e) => e.action === 'no_room').length, 1);
  assert.ok(await offerTo('200'));
  await db('roster').where({ roblox_user_id: '600' }).update({ stars: 1 });
  await act('200', 'answer', { offerId: id, accept: true }); // 7, minus Coach if needed: 11 doesn't fit, 9 does
  assert.deepEqual(await onTeam('TOR'), ['Kay', 'OwnerErik', 'Small', 'Star']);
});

test('a release who was traded or now owns the team is left alone', async () => {
  await act('100', 'offer_sign', { playerId: '200', releaseIds: ['400', '500'] });
  await league.trade({ moves: [{ player: 'Hank', to: 'KYO' }], by: 'test' });
  await db('roster').where({ roblox_user_id: '500' }).update({ role: 'OWN', stars: 4 });
  await fails(act('200', 'answer', { offerId: (await offerTo('200')).id, accept: true }), /don't have room/);
  assert.deepEqual([await onTeam('KYO'), await onTeam('TOR')], [['Hank'], ['Coach', 'Kay', 'OwnerErik']]);
});

test('Discord: the portal button and /gm sign ask who to release, in a DM too', async () => {
  let i = press('100', { button: 'portal:send:200:TOR' });
  await portalBot.buttons(i);
  assert.match(i.said, /over the 10★ cap[\s\S]*only released if the player signs/);
  const [menu] = parts(i);
  assert.deepEqual(menu.options.map((o) => o.label).sort(), ['Coach', 'Hank', 'Kay']);
  i = press('300', { button: menu.custom_id, values: ['400', '500'] });
  await handleGmButton(i, { office, linking });
  assert.match(i.said, /Only TOR's owner/);
  i = press('100', { button: menu.custom_id, values: ['600'] });
  await handleGmButton(i, { office, linking });
  assert.match(i.said, /Release more stars/);
  i = press('100', { button: menu.custom_id, values: ['400', '500'] });
  await handleGmButton(i, { office, linking });
  assert.match(i.said, /Offer sent to \*\*Star\*\*.*\*\*Hank\*\* and \*\*Coach\*\* will only/);
  await db('offers').del();
  i = press('100', { sub: 'sign', opts: { role: 'HC' }, member: { id: D('200') } });
  await handleGm(i, { office, league, linking });
  assert.equal(parts(i)[0].custom_id, 'gm:drop:200:TOR:HC');
  await office.releasePlayer({ robloxUserId: '400', actor: { robloxUserId: '100' } });
  i = press('100', { button: 'portal:send:700:TOR' }); // fits, so no question
  await portalBot.buttons(i);
  assert.equal(i.said, 'Offer sent to **Small**. They have 3 days to answer.');
});

test('staff: /sign can release, and the draft is as before', async () => {
  const r = await league.sign({ player: 'Star', robloxUserId: '200', team: 'TOR', release: ['hank', 'Coach'], by: 'staff' });
  assert.deepEqual(r.released.map((x) => x.transaction.player), ['Hank', 'Coach']);
  await assert.rejects(league.sign({ player: 'Small', team: 'TOR', stars: 5, release: ['Kay'], by: 'staff' }), { code: 'over_cap' });
  assert.ok((await onTeam('TOR')).includes('Kay')); // rolled back
  await league.sign({ player: 'Small', team: 'TOR', stars: 5, override: true, release: ['Kay'], by: 'staff' });
  assert.ok((await onTeam('TOR')).includes('Kay'));
});

test('/gm sign picks from the free agents', async () => {
  const i = { commandName: 'gm', user: { id: D('100') }, options: { getSubcommand: () => 'sign', getFocused: () => ({ name: 'player', value: 's' }) }, respond: async (c) => (i.list = c) };
  await gmAutocomplete(i, { office, league, linking });
  assert.deepEqual(i.list, [{ name: 'Small · 1★', value: '700' }, { name: 'Star · 4★', value: '200' }]);
  const sign = async (opts) => { const p = press('100', { sub: 'sign', opts }); await handleGm(p, { office, league, linking }); return p.said; };
  assert.match(await sign({ player: 'Nobody' }), /isn't a free agent/);
  assert.match(await sign({ player: '400' }), /isn't a free agent/, 'on a team');
  assert.match(await sign({}), /Pick a free agent/);
  assert.match(await sign({ player: '700' }), /^TOR|over the 10★ cap|Offer sent to \*\*Small/);
  await office.releasePlayer({ robloxUserId: '400', actor: { robloxUserId: '100' } });
  await db('offers').del();
  assert.match(await sign({ player: 'small' }), /Offer sent to \*\*Small\*\*/);
});

test('/gm trade with only a team opens menus, and the offer follows the hub\'s rules', async () => {
  await league.sign({ player: 'Small', robloxUserId: '700', team: 'KYO', by: 'test' });
  await league.sign({ player: 'Star', robloxUserId: '200', team: 'KYO', by: 'test' });
  const tap = async (rid, button, values) => { const p = press(rid, { button, values }); await handleGmButton(p, { office, linking }); return p; };
  let i = press('100', { sub: 'trade', opts: { team: 'KYO' } });
  await handleGm(i, { office, league, linking });
  assert.match(i.said, /Trade with the \*\*Kyoto Kitsune\*\*[\s\S]*Toronto Wizards: 9.5\/10★/);
  assert.deepEqual(parts(i)[0].options.map((o) => o.label).sort(), ['Coach', 'Hank', 'Kay'], 'not the owner');
  const first = parts(i);
  assert.match((await tap('300', first[0].custom_id, ['400'])).said, /Only TOR's owner/);
  i = await tap('100', first[0].custom_id, ['400']);
  assert.match(i.said, /You send \*\*Hank\*\* \(3★\)/);
  const start = parts(i).at(-1).custom_id;
  i = await tap('100', parts(i)[0].custom_id, ['200']);
  assert.match(i.said, /You send: \*\*Hank\*\*.*\nYou get: \*\*Star\*\*/);
  assert.equal(offers.length, 0);
  assert.match((await tap('100', parts(i)[0].custom_id)).said, /Toronto Wizards would be at 10.5★/);
  i = await tap('100', start);
  i = await tap('100', parts(i)[0].custom_id, ['400', '600']);
  i = await tap('100', parts(i)[0].custom_id, ['200']);
  assert.match((await tap('100', parts(i)[0].custom_id)).said, /Trade offer sent/);
  const [o] = offers.map((e) => e.offer);
  assert.deepEqual([o.kind, o.fromTeam, o.toTeam, o.give, o.get], ['trade', 'TOR', 'KYO', ['400', '600'], ['200']]);
  assert.match((await tap('100', parts(i)[0].custom_id)).said, /already sent/);
  assert.deepEqual(moves.filter((m) => m.startsWith('trade')), [], 'nobody moves until the other team says yes');
  // A gift: nobody the other way.
  i = await tap('100', parts(await tap('100', start))[0].custom_id, ['600']);
  i = await tap('100', parts(i).find((c) => c.label === 'Nobody').custom_id);
  assert.match(i.said, /You get: nobody/);
  await league.release({ player: 'Kay', by: 'test' });
  assert.match((await tap('100', parts(i)[0].custom_id)).said, /isn't on the Toronto Wizards any more/);
  // The longest IDs still fit in a button (Discord allows 100 characters).
  const long = Array(3).fill('12345678901').join(',');
  assert.ok(`gm:tsend:TOR:KYO:${long}:${long}`.length <= 100);
});
