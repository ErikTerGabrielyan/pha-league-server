import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogos } from '../src/logos.js';

const url = 'https://tr.rbxcdn.com/180DAY-abc/420/420/Image/Png/noFilter';
const feed = () => ({ teams: { TOR: { logo: '11111' }, PHX: { logo: '22222' }, EDM: {} } });

test('a logo gets its picture address once, and one still in review gets none', async () => {
  let calls = 0;
  const add = createLogos({ fetchImpl: async () => (calls++, { ok: true, json: async () => ({ data: [{ targetId: 11111, state: 'Completed', imageUrl: url }, { targetId: 22222, state: 'Pending', imageUrl: null }] }) }) });
  await Promise.all([add(feed()), add(feed())]);
  assert.deepEqual((await add(feed())).teams, { TOR: { logo: '11111', logoUrl: url }, PHX: { logo: '22222' }, EDM: {} });
  assert.equal(calls, 1);
});

test('when Roblox is down the feed still works and keeps the last address', async () => {
  let up = true;
  let t = 0;
  const add = createLogos({ now: () => t, logger: {}, fetchImpl: async () => { if (!up) throw new Error('down'); return { ok: true, json: async () => ({ data: [{ targetId: 11111, state: 'Completed', imageUrl: url }] }) }; } });
  await add(feed());
  up = false;
  t = 7 * 3600_000;
  assert.equal((await add(feed())).teams.TOR.logoUrl, url);
});
