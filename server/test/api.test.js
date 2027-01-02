import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createApi } from '../src/api.js';
import { createLeague } from '../src/league.js';
import { createSignups } from '../src/signups.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let server, base, linking, db;

before(async () => {
  db = await freshDb();
  linking = createLinking(db);
  const app = createApi({ linking, league: createLeague(db), gameApiKey: KEY, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const call = (path, { key = KEY, ...init } = {}) =>
  fetch(base + path, { ...init, headers: { 'Content-Type': 'application/json', ...(key ? { 'X-FBL-Game-Key': key } : {}) } });

test('health needs no key', async () => {
  const r = await call('/health', { key: null });
  assert.equal(r.status, 200);
});

test('v1 routes need the game key', async () => {
  assert.equal((await call('/v1/link/status?ids=1', { key: null })).status, 401);
  assert.equal((await call('/v1/link/status?ids=1', { key: 'wrong' })).status, 401);
});

test('full flow: game asks for code, Discord redeems it, game sees linked', async () => {
  const r1 = await call('/v1/link/code', { method: 'POST', body: JSON.stringify({ robloxUserId: 4242, robloxUsername: 'GoalieGod' }) });
  assert.equal(r1.status, 200);
  const { status, code, expiresAt } = await r1.json();
  assert.equal(status, 'code');
  assert.ok(expiresAt > Date.now());

  let s = await (await call('/v1/link/status?ids=4242,77')).json();
  assert.equal(s.statuses['4242'].linked, false);

  await linking.redeemCode({ discordUserId: '123456789012345678', discordUsername: 'erik', code });

  s = await (await call('/v1/link/status?ids=4242,77')).json();
  assert.deepEqual(s.statuses['4242'], { linked: true, discordUsername: 'erik', linkType: 'main' });
  const single = await (await call('/v1/link/status/4242')).json();
  assert.equal(single.linked, true);

  const r2 = await (await call('/v1/link/code', { method: 'POST', body: JSON.stringify({ robloxUserId: '4242', robloxUsername: 'GoalieGod' }) })).json();
  assert.equal(r2.status, 'linked');
});

test('bad bodies get 400', async () => {
  assert.equal((await call('/v1/link/code', { method: 'POST', body: '{nope' })).status, 400);
  assert.equal((await call('/v1/link/code', { method: 'POST', body: JSON.stringify({ robloxUserId: 'x' }) })).status, 400);
});

test('public feeds are readable without a key and allow the website (CORS)', async () => {
  const r = await fetch(base + '/public/live');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  const body = await r.json();
  assert.ok(Array.isArray(body.games) && Array.isArray(body.transactions) && Array.isArray(body.stories));
  const l = await fetch(base + '/public/league');
  assert.equal(l.status, 200);
  assert.equal((await fetch(base + '/public/live', { method: 'POST' })).status, 405);
});

test('game routes need the key', async () => {
  assert.equal((await call('/v1/games', { method: 'POST', key: null, body: '{}' })).status, 401);
  assert.equal((await call('/v1/games/nope/final', { method: 'POST', body: JSON.stringify({ players: [] }) })).status, 404);
});

test('health says whether signups are open and since when, and survives a database problem', async () => {
  const signups = createSignups({ db });
  let status = signups.status;
  const app = createApi({ linking, league: createLeague(db), gameApiKey: KEY, signupStatus: () => status(), logger: { error() {} } });
  const s2 = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const health = async () => (await fetch(`http://127.0.0.1:${s2.address().port}/health`)).json();
  try {
    assert.deepEqual((await health()).signups, { open: false, since: null });
    const before = Date.now();
    await signups.setOpen(true);
    const h = (await health()).signups;
    assert.equal(h.open, true);
    assert.ok(h.since >= before && h.since <= Date.now());
    await signups.setOpen(false);
    assert.equal((await health()).signups.open, false);
    status = async () => { throw new Error('database is locked'); };
    const h2 = await health();
    assert.equal(h2.ok, true);
    assert.equal(h2.signups, undefined);
  } finally {
    s2.closeAllConnections();
    s2.close();
  }
});
