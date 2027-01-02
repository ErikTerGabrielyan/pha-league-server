// The hub's test panel: made-up posts through the real posting code, with nothing saved and nobody pinged.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChannelType, Collection, PermissionFlagsBits as P } from 'discord.js';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createApi } from '../src/api.js';
import { createHub } from '../src/hub.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createDesk } from '../src/media-desk.js';
import { createMedia } from '../src/media.js';
import { createOffice } from '../src/office.js';
import { createSettings } from '../src/settings.js';
import { config } from '../src/config.js';
import { MARK, createTestPosts, marked } from '../src/bot/test-posts.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const quiet = { log() {}, warn() {}, error() {} };
const ERIK = '26400141', KEY = 'k'.repeat(32);
const KINDS = ['signup', 'draft', 'sign', 'release', 'trade', 'signrelease', 'hire', 'lft', 'lfp', 'block', 'pickcard', 'recap', 'matchup', 'featured', 'weekly'];
const saved = {};
let db, media, settings, testPosts, server, base, online = true, failDraw = false, failSend = null, lacks = [], officeEvents = 0, drawn = [];
const touched = []; // anything asked of Discord besides the channels
const channel = (id, name, hidden = false) => {
  const c = {
    id, name, type: ChannelType.GuildText, all: new Collection(),
    permissionsFor: (who) => ({ has: (bit) => (who === 'everyone' ? !(hidden && bit === P.ViewChannel) : !lacks.includes(bit)) }),
    add: (m) => void c.all.set(m.id, { author: { id: 'bot' }, delete: async () => void c.all.delete(m.id), ...m }),
    send: async (p) => {
      if (failSend) throw new Error(failSend);
      const m = { id: crypto.randomUUID(), url: `https://discord.test/${id}`, author: { id: 'bot' }, p, content: p.content, pics: p.files?.length ?? 0, edit: async (e) => (Object.assign(m, { p: e, content: e.content, pics: e.files?.length ?? 0 }), m), delete: async () => void c.all.delete(m.id) };
      c.all.set(m.id, m);
      return m;
    },
    messages: { fetch: async () => new Collection(c.all) },
  };
  return c;
};
const [lab, moves, lft, lfp, block] = [channel('1', 'bot-lab', true), channel('2', 'transactions'), channel('3', 'looking-for-team'), channel('4', 'looking-for-players'), channel('5', 'trade-block')];
const list = [lab, moves, lft, lfp, block];
const guild = { channels: { cache: new Collection(list.map((c) => [c.id, c])) }, members: { me: { id: 'bot' } }, roles: { everyone: 'everyone' } };
const trap = (name) => new Proxy({}, { get: (_t, k) => (...a) => { touched.push([name, k, a]); throw new Error('not allowed'); } });
const client = { isReady: () => online, guilds: { fetch: async () => guild }, users: trap('users'), channels: trap('channels') };

/** Every row of every table, to prove nothing was saved. */
async function everything() {
  const tables = (await db.raw("select name from sqlite_master where type = 'table'")).map((t) => t.name);
  const out = {};
  for (const t of tables) out[t] = JSON.stringify(await db(t));
  return out;
}
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'X-FBL-Game-Key': KEY, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, ...(await res.json()) };
};
const post = (kind, more = {}) => call('POST', '/v1/test-posts', { user: ERIK, name: 'GoatedErik', kind, channel: '1', ...more });

before(async () => {
  for (const k of ['transactionsChannelId', 'robloxLookup', 'discordGuildId']) saved[k] = config[k];
  Object.assign(config, { transactionsChannelId: '2', robloxLookup: false, discordGuildId: 'g' });
  db = await freshDb();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  const league = createLeague(db, { resolveNames: null }), linking = createLinking(db);
  const office = createOffice(db, league, linking);
  for (const e of ['transaction', 'offer', 'portal', 'block', 'schedule', 'brand', 'final']) office.events.on(e, () => officeEvents++);
  settings = createSettings(db);
  const renderer = { render: async (t, d, out) => { if (failDraw) throw new Error('no browser'); drawn.push({ t, d }); fs.writeFileSync(out, 'png'); } };
  media = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-test-posts-')), renderer, logger: quiet });
  const desk = createDesk({ db, league, media, settings, logger: quiet });
  testPosts = createTestPosts({ client: () => client, league, media, settings, desk, renderer, waitMs: 1500 });
  const app = createApi({ linking, league, hub: createHub({ db, league, office, linking }), testPosts, gameApiKey: KEY, logger: quiet });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => { [online, failDraw, failSend, lacks, drawn] = [true, false, null, [], []]; for (const c of list) c.all.clear(); });
after(async () => {
  Object.assign(config, saved);
  server.close();
  fs.rmSync(media.dir, { recursive: true, force: true });
  await db.destroy();
});

test('every kind posts through the real code, marked, with nothing saved and nobody told', async () => {
  const was = await everything();
  for (const kind of KINDS) {
    const r = await post(kind);
    assert.equal(r.ok, true, `${kind}: ${r.message}`);
    assert.equal(r.picture, true, `${kind}: ${r.message}`);
    assert.equal(r.posts, kind === 'signrelease' ? 2 : 1);
    for (const m of lab.all.values()) {
      assert.ok(m.content.startsWith(MARK), kind);
      assert.deepEqual(m.p.allowedMentions, { parse: [] });
      for (const b of (m.p.components ?? []).flatMap((row) => row.components)) assert.ok(b.disabled && b.custom_id.startsWith('test:off:'), kind);
    }
    assert.deepEqual(await everything(), was, `${kind} saved something`);
    lab.all.clear();
  }
  assert.equal(officeEvents, 0);
  assert.deepEqual(touched, []);
  assert.deepEqual(list.slice(1).map((c) => c.all.size), [0, 0, 0, 0]); // only the chosen channel
  assert.deepEqual(fs.readdirSync(path.join(media.dir, 'bars')), []);
});

test('the chosen teams and player are drawn, and "usual" is where that kind really goes', async () => {
  const r = await post('trade', { channel: 'usual', team: 'TOR', toTeam: 'PHX', player: 'Caz_Ez' });
  assert.equal(r.channel, 'transactions');
  assert.deepEqual(drawn[0].d.bars.map((b) => [b.player, b.from, b.to]), [['Caz_Ez', 'TOR', 'PHX'], ['builderman', 'PHX', 'TOR']]);
  for (const [kind, c] of [['lft', lft], ['lfp', lfp], ['block', block]]) {
    await post(kind, { channel: 'usual' });
    assert.equal(c.all.size, 1, kind);
  }
  assert.match((await post('pickcard', { channel: 'usual' })).message, /no channel yet/);
});

test('only Erik, and only with the key', async () => {
  const was = await everything();
  for (const user of ['1', '', undefined]) {
    assert.equal((await post('sign', { user })).status, 403);
    assert.equal((await call('POST', '/v1/test-posts/delete', { user })).status, 403);
  }
  assert.equal((await call('GET', '/v1/test-posts?user=1')).status, 403);
  assert.equal((await fetch(`${base}/v1/test-posts?user=${ERIK}`)).status, 401);
  assert.equal(lab.all.size, 0);
  assert.equal((await call('GET', `/v1/hub?user=${ERIK}`)).testPanel, true);
  assert.equal('testPanel' in (await call('GET', '/v1/hub?user=1')), false);
  assert.deepEqual(await everything(), was);
});

test('what the panel is told', async () => {
  const v = await call('GET', `/v1/test-posts?user=${ERIK}`);
  assert.deepEqual(v.kinds.map((k) => k.key), KINDS);
  assert.equal(v.kinds.find((k) => k.key === 'sign').usual, 'transactions');
  assert.deepEqual(v.channels[0], { id: '1', name: 'bot-lab', private: true, problem: null });
  assert.equal(v.channels[1].private, false);
  assert.ok(v.teams.length > 1);
});

test('a plain reason when it does not work', async () => {
  failDraw = true;
  const words = await post('sign');
  assert.deepEqual([words.ok, words.picture], [true, false]);
  assert.match(words.message, /only as words.*no browser/);
  assert.equal((await post('lft')).picture, false);
  failDraw = false;
  failSend = 'Missing Access';
  for (const kind of ['sign', 'lft', 'block', 'pickcard']) assert.match((await post(kind)).message, /Missing Access|wasn't posted/, kind);
  failSend = null;
  lacks = [P.AttachFiles];
  assert.match((await post('sign')).message, /Attach Files in #bot-lab/);
  online = false;
  const off = await post('sign');
  assert.equal(off.ok, false);
  assert.match(off.message, /reached the league server.*offline/);
  online = true;
  lacks = [];
  for (const bad of [{ channel: '' }, { player: 'a b <@1>' }, { team: 'TOR', toTeam: 'TOR' }]) assert.equal((await post('trade', bad)).status, 400);
  assert.equal((await post('constructor')).status, 400);
  assert.match((await post('sign', { channel: '999' })).message, /can't find that channel/);
});

test('delete takes every test post and nothing else', async () => {
  await post('sign');
  await post('lft', { channel: 'usual' });
  lab.add({ id: 'real', content: 'a real post' });
  lab.add({ id: 'copy', content: MARK, author: { id: 'someone' } });
  const r = await call('POST', '/v1/test-posts/delete', { user: ERIK });
  assert.deepEqual([r.ok, r.deleted], [true, 2]);
  assert.deepEqual([...lab.all.keys()], ['real', 'copy']);
  assert.equal(lft.all.size, 0);
  lacks = [P.ReadMessageHistory];
  assert.match((await call('POST', '/v1/test-posts/delete', { user: ERIK })).message, /can't read old messages in #bot-lab/);
});

test('a long post still fits with the mark', () => {
  assert.equal(marked({ content: 'x'.repeat(2000) }).content.length, 2000);
});

test('with no finished games, the recap and the week in review use made-up ones that are never saved', async () => {
  await db('games').update({ status: 'scheduled' });
  const was = await everything(), temp = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('test-games-')).length;
  const before = temp();
  for (const [kind, templates] of [['recap', ['final', 'boxscore', 'potg']], ['weekly', ['potg-week', 'standings']]]) {
    drawn = [];
    lab.all.clear();
    const r = await post(kind, { team: 'TOR', toTeam: 'PHX' });
    assert.deepEqual([r.ok, r.picture], [true, true], r.message);
    assert.deepEqual(drawn.map((d) => d.t), templates);
    const [m] = lab.all.values();
    assert.ok(m.content.startsWith(MARK));
    assert.match(JSON.stringify([m.content, m.p.embeds]), /Toronto Wizards/);
  }
  assert.deepEqual(await everything(), was);
  assert.equal(temp(), before);
});
