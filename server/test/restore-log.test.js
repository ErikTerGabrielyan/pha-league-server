// A restored arena game is logged in Discord, and changes nothing else.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createApi } from '../src/api.js';
import { createSettings } from '../src/settings.js';
import { postRestore } from '../src/bot/restore-log.js';
import { commandDefinitions } from '../src/bot/commands.js';

const KEY = 'k'.repeat(32);
const GOOD = { code: 'FBL-7K3Q', save: 41, home: 'Philadelphia Phantoms', away: 'Northern Nightmares', homeScore: 3, awayScore: 1, period: 2, clock: 750, savedAt: 1798800000, by: { id: 43481169, name: 'Ref_One' }, sameServer: false, server: 'abc123' };
const quiet = { warn() {}, error() {} };
let db, settings, server, base, sent = [], broken = false;
const client = { channels: { fetch: async (id) => { if (broken) throw new Error('Discord is down'); return { isTextBased: () => true, send: async (m) => sent.push({ id, m }) }; } } };
const post = async (body, key = KEY) => {
  const r = await fetch(`${base}/v1/restores`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': key }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

before(async () => {
  db = await freshDb();
  settings = createSettings(db);
  const app = createApi({ linking: {}, league: null, gameApiKey: KEY, onRestore: (r) => postRestore(client, settings, r, quiet), logger: quiet });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); server.close(); await db.destroy(); });

test('nothing is posted until staff pick a channel, then each restore is one post that pings nobody', async () => {
  assert.deepEqual(await post(GOOD), { status: 200, ok: true, posted: false });
  assert.equal(sent.length, 0);
  await settings.setChannel('restores', 'staff-log');
  assert.deepEqual(await post(GOOD), { status: 200, ok: true, posted: true });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 'staff-log');
  assert.deepEqual(sent[0].m.allowedMentions, { parse: [] });
  const e = sent[0].m.embeds[0].toJSON();
  assert.equal(e.title, 'Philadelphia Phantoms 3 - 1 Northern Nightmares');
  assert.match(e.description, /\*\*Ref\\_One\*\*.*2nd half 12:30.*\n.*new server.*`FBL-7K3Q`, save #41/);
});

test('it needs the game key and a sensible message', async () => {
  const n = sent.length;
  assert.equal((await post(GOOD, 'wrong')).status, 401);
  for (const bad of [{ code: 'nope' }, { home: '' }, { homeScore: -1 }, { period: 3 }, { clock: 1.5 }, { by: null }, { by: { id: 'x', name: 'a' } }, { savedAt: 'now' }]) {
    assert.equal((await post({ ...GOOD, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal(sent.length, n);
});

test('a Discord problem never reaches the arena', async () => {
  broken = true;
  assert.deepEqual(await post(GOOD), { status: 200, ok: true, posted: false });
  broken = false;
});

test('/posts can turn the log on and off, but has no picture of it to preview', () => {
  const posts = commandDefinitions.map((c) => c.toJSON?.() ?? c).find((c) => c.name === 'posts');
  const choices = (sub) => posts.options.find((o) => o.name === sub).options.find((o) => o.name === 'what').choices.map((c) => c.value);
  assert.ok(choices('on').includes('restores') && choices('off').includes('restores'));
  assert.deepEqual(choices('preview'), ['recaps', 'picks']);
});
