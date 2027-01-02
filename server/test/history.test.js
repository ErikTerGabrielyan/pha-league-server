// Counting an old Roblox account's history for a new one, on a copy of the real FBL league.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createDraft } from '../src/draft.js';
import { createHistory } from '../src/history.js';
import { buildProfiles } from '../src/profiles.js';
import { mergeAccounts } from '../src/merge-accounts.js';
import { handleHistory } from '../src/bot/history-commands.js';
import { config } from '../src/config.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const NEW = '920001', OTHER = '920002', OLD = 'Optibloxxer', OLD_ID = '22786522';
let clock = Date.now();
let db, league, hub, draft, history;
const claim = (user, name, oldName) => hub.act({ user, action: 'claim_history', name, oldName });
const code = (c) => (e) => e.code === c;
async function staff(sub, opts = {}, isStaff = true) {
  let said;
  const i = {
    user: { id: '7' },
    member: { permissions: { has: () => false }, roles: { cache: isStaff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null },
    deferReply: async () => {}, reply: async (m) => (said = m), editReply: async (m) => (said = m),
  };
  await handleHistory(i, { history });
  return said.content;
}
const profile = async (q) => buildProfiles(await league.publicLeague()).find(q);

before(async () => {
  db = await freshDb();
  await db('history_claims').del();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db, { resolveNames: null });
  const linking = createLinking(db), office = createOffice(db, league, linking);
  history = createHistory({ db, league });
  hub = createHub({ db, league, office, linking, history });
  draft = createDraft({ db, league, office, now: () => (clock += 1e6) });
});
after(() => db.destroy());

test('a request changes nothing until staff approve it, and undo puts everything back', async () => {
  const feed = async () => JSON.stringify({ ...(await league.publicLeague()), updatedAt: 0 });
  const plain = await feed();
  const was = await profile({ name: OLD });

  await assert.rejects(claim(NEW, 'Fresh_Start', 'nobody_with_this'), code('no_player'));
  await assert.rejects(claim(NEW, 'Fresh_Start', 'fresh_start'), code('bad_request'));
  await assert.rejects(claim('26400141', 'GoatedErik', 'QuaintYoungT'), /already counts for you/);
  assert.ok((await hub.view('26400141')).history.aka.includes('QuaintYoungT'));

  assert.match(await claim(NEW, 'Fresh_Start', 'optibloxxer'), /League staff will check/);
  await claim(NEW, 'Fresh_Start', 'optibloxxer');
  assert.equal(await db('history_claims').count({ c: '*' }).first().then((r) => Number(r.c)), 1);
  assert.equal((await hub.view(NEW)).history.request.status, 'pending');
  assert.equal(await feed(), plain);

  assert.match(await staff('approve', { player: 'Fresh_Start' }, false), /^Only /);
  await claim(OTHER, 'Copy_Cat', OLD);
  assert.match(await staff('list'), /No proof yet[\s\S]*also claimed by Copy\\_Cat/);
  assert.match(await staff('approve', { player: 'fresh_start' }), /now count for/);
  assert.match(await staff('approve', { player: 'Copy_Cat' }), /already counts for Fresh_Start/);
  assert.match(await staff('decline', { player: 'Copy_Cat' }), /Declined/);
  assert.equal((await hub.view(OTHER)).history.request.status, 'declined');

  const now = await profile({ id: NEW });
  assert.equal(now.name, 'Fresh_Start');
  assert.deepEqual([now.career, now.awards, now.titles, now.allStar, now.hof, now.ranks], [was.career, was.awards, was.titles, was.allStar, was.hof, was.ranks]);
  assert.equal((await profile({ name: OLD })).name, 'Fresh_Start');
  const after = (await league.publicLeague());
  assert.ok(!after.players.some((p) => p.name === OLD));
  assert.deepEqual((await hub.view(NEW)).history, { aka: [OLD, ...was.aka], request: null });
  await assert.rejects(claim(OTHER, 'Copy_Cat', OLD), /already counts for Fresh_Start/);

  assert.match(await staff('undo', { 'old-name': OLD }), /separate again/);
  assert.equal(await feed(), plain);
});

test('the old account can confirm the request, and the draft lists one player, not two', async () => {
  const listed = async () => (await draft.view()).prospects.filter((p) => [OLD_ID, NEW].includes(p.id)).map((p) => p.id);
  assert.deepEqual(await listed(), [OLD_ID]);
  await claim(NEW, 'Fresh_Start', OLD);
  assert.match(await claim(OLD_ID, OLD, 'Fresh_Start'), /You confirmed/);
  assert.match(await staff('list'), /both accounts say so/);
  await staff('approve', { player: 'Fresh_Start' });
  assert.deepEqual(await listed(), [NEW]);
  assert.equal(await hub.act({ user: NEW, action: 'claim_withdraw' }), 'You have no open request.');
});

test('two accounts that both played are added together', () => {
  const feed = {
    players: [{ name: 'New', f: [{ s: 1, t: 'TOR', pts: 3, gp: 1 }], gk: [] }, { name: 'Old', f: [{ s: 1, t: 'TOR', pts: 4, gp: 2 }, { s: 2, t: 'EDM', pts: 5, gp: 1 }], gk: [] }],
    aka: { Old: ['Older'] }, avatars: { new: { id: 1, name: 'New' }, old: { id: 2, name: 'Old' } },
    hof: [{ player: 'New', class: 1 }, { player: 'Old', class: 2 }, { player: 'Else', class: 2 }], champRosters: { 1: ['Old', 'New'] },
  };
  mergeAccounts(feed, [{ roblox_user_id: '1', player_name: 'New', old_name: 'Old' }]);
  assert.deepEqual(feed.players.map((p) => [p.name, p.f.map((r) => [r.s, r.pts, r.gp])]), [['New', [[1, 7, 3], [2, 5, 1]]]]);
  assert.deepEqual(feed.aka, { New: ['Old', 'Older'] });
  assert.deepEqual([feed.hof.map((h) => h.player), feed.champRosters[1]], [['New', 'Else'], ['New']]);
});
