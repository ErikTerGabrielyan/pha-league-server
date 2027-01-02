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
  // Seasons 28 and 29 have no title roster, but Erik owned one champion and was Finals MVP for both.
  assert.deepEqual(has(c, 'champion'), [12, 13, 14, 21, 24, 26, 28, 29, 30]);
  assert.deepEqual(c.owner.here, [27, 28, 29], 'the test season is left out');
  assert.equal(c.owner.career.find((s) => s.label === 'Points').value, 2765);
  assert.deepEqual(c.notes, []);
  // A teammate's title that can't be proved is left out, and staff are told.
  const mate = ownerCard(feed, 'TOR', { id: null, name: 'toncah' });
  assert.ok(!has(mate, 'champion')?.includes(28));
  assert.ok(mate.notes.some((n) => /Season 28/.test(n)));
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

let db, league, linking, office, reveals, sent, fail, rendered;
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
  reveals = createReveals({ db, league, office, media, settings: createSettings(db), logger: quiet });
});
after(async () => { await db.destroy(); config.robloxLookup = was; });

const ownerOf = async (code) => (await db('teams').where({ code }).first()).owner_roblox_id;
function interaction(sub, opts = {}, admin = true) {
  const said = [];
  const channel = { id: '77', name: '👑franchise-owners', isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: async (m) => { if (fail?.(m)) throw new Error('Missing Access'); sent.push(m); return { id: '1' }; } };
  const cache = { get: (id) => (id === '77' ? channel : undefined), find: (fn) => [channel].find(fn) };
  const say = (m) => { said.push(m); };
  return {
    said, customId: opts.button, deferred: false, user: { id: '5', username: 'staff' },
    member: { permissions: { has: (bit) => admin && bit === P.Administrator }, roles: { cache: [] } },
    guild: { channels: { cache }, members: { me: {}, fetch: async () => null }, roles: { cache: [] } },
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getUser: (n) => opts[n] ?? null, getChannel: () => channel },
    deferReply: async function () { this.deferred = true; }, reply: async (m) => say(m), editReply: async (m) => say(m), update: async (m) => say(m),
  };
}
const ctx = () => ({ reveals, linking, league, logger: quiet });
const press = async (admin = true) => { const i = interaction(null, { button: 'reveal:TOR:1' }, admin); await handleRevealButton(i, ctx()); return i.said.at(-1).content; };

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
  fail = () => true;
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
