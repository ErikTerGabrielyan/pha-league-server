import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking, CODE_ALPHABET, LinkError } from '../src/linking.js';

let db, linking, clock;
const tick = (ms) => (clock += ms);

beforeEach(async () => {
  db = await freshDb();
  clock = 1_800_000_000_000;
  linking = createLinking(db, { now: () => clock, codeTtlSeconds: 600, maxFailedAttempts: 5, failedAttemptWindowSeconds: 600, maxAlts: 1 });
});

afterEach(() => db.destroy());

const player = (id = '111', name = 'FlickKing') => ({ robloxUserId: id, robloxUsername: name });
const discord = (code, id = '900000000000000001', name = 'flickfan') => ({ discordUserId: id, discordUsername: name, code });

test('issues a 6-character code from the safe alphabet', async () => {
  const r = await linking.issueCode(player());
  assert.equal(r.status, 'code');
  assert.equal(r.code.length, 6);
  for (const ch of r.code) assert.ok(CODE_ALPHABET.includes(ch));
  assert.ok(!/[O0I1]/.test(CODE_ALPHABET));
  assert.equal(r.ttlSeconds, 600);
});

test('asking again returns the same code while it is still valid', async () => {
  const a = await linking.issueCode(player());
  tick(60_000);
  const b = await linking.issueCode(player());
  assert.equal(a.code, b.code);
});

test('a new code is made when the old one is about to expire', async () => {
  const a = await linking.issueCode(player());
  tick(590_000);
  const b = await linking.issueCode(player());
  assert.notEqual(a.code, b.code);
});

test('redeeming links the accounts and registers the player', async () => {
  const { code } = await linking.issueCode(player());
  const r = await linking.redeemCode(discord(code.toLowerCase().split('').join(' ')));
  assert.equal(r.alreadyLinked, false);
  assert.equal(r.link.linkType, 'main');
  assert.equal(r.link.robloxUsername, 'FlickKing');
  const st = await linking.getStatuses(['111', '222']);
  assert.deepEqual(st['111'], { linked: true, discordUsername: 'flickfan', linkType: 'main' });
  assert.deepEqual(st['222'], { linked: false });
  assert.ok(await db('players').where({ roblox_user_id: '111' }).first());
  const again = await linking.issueCode(player());
  assert.equal(again.status, 'linked');
});

test('codes work only once', async () => {
  const { code } = await linking.issueCode(player());
  await linking.redeemCode(discord(code));
  await assert.rejects(linking.redeemCode(discord(code, '900000000000000002')), { code: 'invalid_code' });
});

test('codes expire after 10 minutes', async () => {
  const { code } = await linking.issueCode(player());
  tick(600_001);
  await assert.rejects(linking.redeemCode(discord(code)), { code: 'expired_code' });
});

test('wrong codes are rate limited per Discord user', async () => {
  for (let i = 0; i < 5; i++) await assert.rejects(linking.redeemCode(discord('ZZZZZZ')), { code: 'invalid_code' });
  const { code } = await linking.issueCode(player());
  await assert.rejects(linking.redeemCode(discord(code)), { code: 'rate_limited' });
  // a different Discord user is not affected
  await linking.redeemCode(discord(code, '900000000000000002'));
  tick(601_000);
  const p2 = await linking.issueCode(player('333', 'Keeper'));
  await linking.redeemCode(discord(p2.code)); // window passed, allowed again
});

test('second account becomes an alt that credits the main; third is refused', async () => {
  const a = await linking.issueCode(player('111', 'Main'));
  await linking.redeemCode(discord(a.code));
  const b = await linking.issueCode(player('222', 'MainAlt'));
  const r = await linking.redeemCode(discord(b.code));
  assert.equal(r.link.linkType, 'alt');
  const alt = await db('players').where({ roblox_user_id: '222' }).first();
  assert.equal(alt.main_roblox_user_id, '111');
  const c = await linking.issueCode(player('333', 'Third'));
  await assert.rejects(linking.redeemCode(discord(c.code)), { code: 'discord_full' });
  // the refused code was not burned
  const row = await db('link_codes').where({ code: c.code }).first();
  assert.equal(row.used_at, null);
});

test('a Roblox account linked to someone else cannot be stolen', async () => {
  const a = await linking.issueCode(player());
  await linking.redeemCode(discord(a.code));
  // Insert a stale code by hand, as if issued before the link existed.
  await db('link_codes').insert({ code: 'ABCDEF', roblox_user_id: '111', roblox_username: 'FlickKing', created_at: clock, expires_at: clock + 600_000 });
  await assert.rejects(linking.redeemCode(discord('ABCDEF', '900000000000000002')), { code: 'roblox_taken' });
});

test('unlinking a main promotes the alt', async () => {
  const a = await linking.issueCode(player('111', 'Main'));
  await linking.redeemCode(discord(a.code));
  const b = await linking.issueCode(player('222', 'Alt'));
  await linking.redeemCode(discord(b.code));
  await linking.unlink({ robloxUserId: '111', actor: 'admin:1' });
  const links = await linking.getLinksByDiscord('900000000000000001');
  assert.equal(links.length, 1);
  assert.equal(links[0].linkType, 'main');
  assert.equal(links[0].robloxUserId, '222');
  await assert.rejects(linking.unlink({ robloxUserId: '111' }), LinkError);
});

test('rejects bad input from the game', async () => {
  await assert.rejects(linking.issueCode({ robloxUserId: 'abc', robloxUsername: 'x' }), { code: 'bad_request' });
  await assert.rejects(linking.issueCode({ robloxUserId: '5', robloxUsername: 'no spaces allowed' }), { code: 'bad_request' });
});
