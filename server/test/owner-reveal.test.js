// New owners: what the graphics say about the owner and the team, and that nothing shows before the reveal.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PermissionFlagsBits as P } from 'discord.js';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createMedia } from '../src/media.js';
import { createSettings } from '../src/settings.js';
import { createReveals, ownerCard } from '../src/owner-reveal.js';
import { handleOwnerReveal, handleRevealButton } from '../src/bot/owner-reveal-commands.js';
import { config } from '../src/config.js';

const feed = JSON.parse(fs.readFileSync(new URL('../seed/league.json', import.meta.url), 'utf8'));
const erik = { id: '26400141', name: 'GoatedErik' };
const has = (card, icon) => card.owner.trophies.find((t) => t.icon === icon)?.seasons;
const quiet = { log() {}, warn() {}, error() {} };

test('the owner: career, trophies, and titles the history can prove', () => {
  const c = ownerCard(feed, 'TOR', erik);
  assert.deepEqual(has(c, 'mvp'), [13, 17, 18, 23]);
  assert.deepEqual(has(c, 'champion'), [12, 13, 14, 21, 24, 26, 28, 29, 30]);
  assert.deepEqual(c.owner.here, [27, 28, 29], 'the test season is left out');
  assert.equal(c.owner.career.find((s) => s.label === 'Points').value, 2765);
  assert.deepEqual(c.notes, []);
  // A teammate's title that can't be proved is left out, and staff are told.
  const { 29: _, ...champRosters } = feed.champRosters;
  const unknown = { ...feed, champRosters }; // as if Season 29's title team had never been written down
  assert.ok(has(ownerCard(unknown, 'TOR', erik), 'champion').includes(29), 'Finals MVP for the champions');
  const mate = ownerCard(unknown, 'TOR', { id: null, name: 'Arciinin' });
  assert.ok(!has(mate, 'champion')?.includes(29));
  assert.ok(mate.notes.some((n) => /Season 29/.test(n)));
  assert.ok(has(ownerCard(feed, 'TOR', { id: null, name: 'toncah' }), 'champion').includes(28));
  assert.ok(has(ownerCard(feed, 'TOR', { id: null, name: 'Arciinin' }), 'champion').includes(29));
});

test('the team: titles, Finals, record and awards, also after a new name', () => {
  const f = ownerCard(feed, 'TOR', erik).franchise;
  assert.deepEqual([f.record.w, f.record.l, f.finals, f.lost], [78, 43, 4, [7, 8]]);
  assert.deepEqual(f.titles.map((t) => [t.s, t.beat, t.score]), [[28, 'Philadelphia Phantoms', '3-2'], [29, 'Phoenix Prophecy', '4-2']]);
  assert.deepEqual(f.awards.find((a) => a.icon === 'mvp').wins, [{ s: 7, player: 'Eael' }, { s: 9, player: 'bobe_rt' }]);
  const renamed = { ...feed, teams: { ...feed.teams, TOR: { ...feed.teams.TOR, name: 'Toronto Owls' } }, pastNames: { TOR: ['toronto wizards'] } };
  assert.deepEqual(ownerCard(renamed, 'TOR', erik).franchise, f);
  assert.deepEqual(ownerCard(feed, 'PHI', erik).franchise.record.missing, [30]);
  assert.equal(ownerCard(feed, 'KYO', erik).franchise, null, 'a new team has no history');
  const stranger = ownerCard(feed, 'KYO', { id: '9', name: 'NobodyKnown' });
  assert.deepEqual([stranger.owner.career, stranger.owner.trophies, stranger.notes.length], [[], [], 1]);
});

let db, league, linking, office, reveals, settings, sent, fail, rendered;
const was = config.robloxLookup;
config.robloxLookup = false;
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  sent = []; fail = null; rendered = [];
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  for (const code of ['TOR', 'KYO']) await db('teams').insert({ code, slug: code, name: `Team ${code}`, abbreviation: code, active: true, primary_color: '#55AAFF', secondary_color: '#FFFFFF' });
  for (const [id, name] of [['1', 'NewOwner'], ['2', 'OldOwner']]) await db('account_links').insert({ roblox_user_id: id, roblox_username: name, discord_user_id: `10${id}`, discord_username: name, link_type: 'main', linked_at: 1 });
  await db('teams').where({ code: 'TOR' }).update({ owner_roblox_id: '2' });
  league = createLeague(db, { resolveNames: null });
  linking = createLinking(db);
  office = createOffice(db, league, linking);
  const media = createMedia({ db, league, logger: quiet, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'reveal-')), renderer: { render: async (t, d, out) => { rendered.push([t, d]); fs.writeFileSync(out, 'png'); } } });
  settings = createSettings(db);
  reveals = createReveals({ db, league, office, media, settings, logger: quiet });
});
after(async () => { await db.destroy(); config.robloxLookup = was; });

const ownerOf = async (code) => (await db('teams').where({ code }).first()).owner_roblox_id;
function interaction(sub, opts = {}, admin = true) {
  const said = [];
  const channel = { id: '77', name: '👑franchise-owners', isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: async (m) => { const err = fail?.(m); if (err) throw err; sent.push(m); return { id: '1' }; } };
  const cache = { get: (id) => (id === '77' ? channel : undefined), find: (fn) => [channel].find(fn) };
  const say = (m) => { said.push(m); };
  return {
    said, id: '900', customId: opts.button, deferred: false, user: { id: '5', username: 'staff' },
    member: { permissions: { has: (bit) => admin && bit === P.Administrator }, roles: { cache: [] } },
    guild: { channels: { cache }, members: { me: {}, fetch: async () => null }, roles: { cache: [] } },
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getUser: (n) => opts[n] ?? null, getChannel: () => channel },
    deferReply: async function () { this.deferred = true; }, reply: async (m) => say(m), editReply: async (m) => say(m), update: async (m) => say(m),
  };
}
const ctx = () => ({ reveals, linking, league, logger: quiet });
const press = async (admin = true, button = 'reveal:TOR:1') => { const i = interaction(null, { button }, admin); await handleRevealButton(i, ctx()); return i.said.at(-1).content; };

test('lining one up changes nothing until the button is pressed', async () => {
  const add = interaction('add', { team: 'TOR', member: { id: '101' } });
  await handleOwnerReveal(add, ctx());
  const shown = add.said.at(-1);
  assert.match(shown.content, /Only you can see this/);
  assert.equal(shown.components[0].components[0].data.custom_id, 'reveal:TOR:1');
  assert.deepEqual([await ownerOf('TOR'), sent.length], ['2', 0]);
  assert.equal(rendered.at(-1)[1].stage, 'Season 1');

  assert.match(await press(false), /^Only /);
  assert.equal(sent.length, 0);
  assert.match(await press(), /NewOwner now owns Team TOR/);
  assert.equal(await ownerOf('TOR'), '1');
  assert.match(sent[0].content, /<@101> takes over the \*\*Team TOR\*\*/);
  assert.deepEqual(sent[0].allowedMentions, { parse: [] });
  assert.deepEqual([sent.length, sent[0].files.length, sent[0].nonce, sent[0].enforceNonce], [1, 1, '900', true], 'one message, one picture, and a retry of it is dropped');
  const posts = sent.length;
  assert.match(await press(), /already posted/);
  assert.equal(sent.length, posts);
});

test('in a test season, staff are told that clear_owners would undo a reveal', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  const warned = async () => (await reveals.draw('TOR')).notes.some((n) => /clear_owners/.test(n));
  assert.equal(await warned(), false);
  await db('seasons').update({ is_test: true });
  assert.equal(await warned(), true);
});

test('two presses at once post one reveal', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  const said = await Promise.all([press(), press()]);
  assert.equal(said.filter((s) => /now owns/.test(s)).length, 1);
  assert.equal(sent.filter((m) => m.content).length, 1);
});

test('a post that fails leaves the owner as it was, and can be tried again', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  fail = () => Object.assign(new Error('Missing Access'), { status: 403 });
  assert.match(await press(), /didn't post: Missing Access/);
  assert.equal(await ownerOf('TOR'), '2');
  fail = null;
  assert.match(await press(), /now owns/);
});

test('an old preview cannot post somebody else', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  await reveals.lineUp({ team: 'TOR', robloxUserId: '2' });
  assert.match(await press(), /changed since this preview/);
  assert.equal(sent.length, 0);
});

const unsettled = async () => {
  const i = interaction('preview', { team: 'TOR' });
  await handleOwnerReveal(i, ctx());
  return Object.fromEntries((i.said.at(-1).components[0]?.components ?? []).map((b) => [b.data.label, b.data.custom_id]));
};
const main = () => sent.filter((m) => m.content).length;

test('a post that timed out is never sent again by itself; staff finish it or post it again', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  fail = () => new Error('timed out');
  assert.match(await press(), /can't tell if it posted/);
  fail = null;
  assert.match(await press(), /can't tell if/, 'the plain button no longer posts');
  assert.deepEqual([main(), await ownerOf('TOR')], [0, '2']);
  await assert.rejects(reveals.lineUp({ team: 'TOR', robloxUserId: '2' }), /settle that first/);
  await assert.rejects(reveals.remove('TOR'), /settle that first/);
  const buttons = await unsettled();
  assert.match(await press(true, buttons["It isn't there, post again"]), /now owns/);
  assert.match(await press(true, buttons["It isn't there, post again"]), /already posted/);
  assert.deepEqual([main(), await ownerOf('TOR')], [1, '1']);
});

test('a post that went out but could not be saved is finished without a second post', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  const set = settings.set;
  settings.set = async (k, v) => { if (v.teams.TOR.postedAt) throw new Error('disk full'); return set(k, v); };
  assert.match(await press(), /The post is up, but/);
  settings.set = set;
  assert.match(await press(), /can't tell if/);
  const buttons = await unsettled();
  assert.match(await press(true, buttons["It's there, finish"]), /now owns/);
  assert.equal(main(), 1);
  assert.ok((await reveals.saved()).teams.TOR.postedAt);
});

test('two teams revealed together are both remembered', async () => {
  await Promise.all([reveals.lineUp({ team: 'TOR', robloxUserId: '1' }), reveals.lineUp({ team: 'KYO', robloxUserId: '2' })]);
  await Promise.all([reveals.reveal('TOR', async () => {}), reveals.reveal('KYO', async () => {})]);
  const { teams } = await reveals.saved();
  assert.ok(teams.TOR.postedAt && teams.KYO.postedAt);
});

test('nobody else can be lined up while a post is going out, and a preview then leaves its pictures alone', async () => {
  await reveals.lineUp({ team: 'TOR', robloxUserId: '1' });
  await reveals.reveal('TOR', async (file) => {
    await assert.rejects(reveals.lineUp({ team: 'TOR', robloxUserId: '2' }), /being posted right now/);
    await assert.rejects(reveals.remove('TOR'), /being posted right now/);
    const p = await reveals.draw('TOR');
    assert.notEqual(p.file, file);
    p.clean();
    assert.ok(fs.existsSync(file));
    sent.push({ file });
  });
  assert.equal(await ownerOf('TOR'), '1');
  assert.equal((await reveals.saved()).teams.TOR.name, 'NewOwner');
  assert.ok(!fs.existsSync(sent[0].file), 'the pictures are deleted afterwards');
});
