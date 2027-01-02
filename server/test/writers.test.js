// The beat writers: the saved weekly ladder, what each writer covers, and that nothing posts without staff.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createMedia } from '../src/media.js';
import { createSettings } from '../src/settings.js';
import { createWriters, checkCopy, face, WRITERS } from '../src/writers.js';
import { handleWriterButton, handleWriters, writerPosts } from '../src/bot/writer-commands.js';
import { commandDefinitions } from '../src/bot/commands.js';
import { config } from '../src/config.js';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const MON = Date.parse('2027-02-01T17:00:00Z'); // Monday noon in league time
const quiet = { log() {}, warn() {}, error() {} };
const NAMES = { PHI: 'Philadelphia Phantoms', NOR: 'Northern Nightmares', TOR: 'Toronto Wizards', KYO: 'Kyoto Kitsune' };
config.robloxLookup = false;
let db, league, settings, media, writers, clock, sent, hooks, useClaude, ask, failSend, n = 0;

const client = {
  user: { id: 'bot' },
  channels: {
    fetch: async (id) => ({
      id,
      send: async (m) => { if (failSend) throw new Error('Missing Access'); sent.push({ channel: id, m }); return { id: `s${sent.length}` }; },
      messages: { fetch: async (mid) => ({ edit: async (m) => sent.push({ edited: mid, m }) }) },
      fetchWebhooks: async () => hooks,
      createWebhook: async ({ name, avatar }) => {
        assert.ok(avatar.length > 1000);
        const h = { name, token: 't', owner: { id: 'bot' }, send: async (m) => { if (failSend) throw new Error('Unknown Channel'); sent.push({ channel: id, as: name, m }); return { id: `p${sent.length}` }; }, deleteMessage: async () => {} };
        hooks.push(h);
        return h;
      },
    }),
  },
};
const game = (away, as, home, hs, at, more = {}) => db('games').insert({ id: `g${++n}`, season: 31, home, away, home_score: hs, away_score: as, status: 'final', period: 2, starts_at: at, updated_at: at, ...more });
const move = (type, player, to, more = {}) => db('transactions').insert({ season: 31, created_at: clock, type, player, from_team: null, to_team: to, stars: 2, note: null, made_by: 'discord:1', ...more });
const signed = (player, team) => db('roster').insert({ season: 31, team, player_name: player, player_key: player.toLowerCase(), stars: 2, role: 'P', joined_at: clock });
const drafts = (writer) => db('writer_drafts').where({ writer }).orderBy('id');
const turnOn = async (...who) => { await settings.setWriters({ channel: 'news', staff: 'desk' }); for (const w of who) await writers.turn(w, true); };

after(() => db.destroy());
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  clock = MON; sent = []; hooks = []; useClaude = false; failSend = false; ask = async () => { throw new Error('no key'); };
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  for (const [code, name] of Object.entries(NAMES)) await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true, primary_color: '#111111', secondary_color: '#FF8C00' });
  league = createLeague(db, { resolveNames: null, now: () => clock });
  settings = createSettings(db);
  const renderer = { render: async (_t, _d, out) => fs.writeFileSync(out, 'png') };
  media = createMedia({ db, league, logger: quiet, renderer, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-writers-')) });
  writers = createWriters({ db, league, media, settings, logger: quiet, now: () => clock, ask: (...a) => ask(...a), ready: () => useClaude });
  writers.start(client, writerPosts(client, writers), { everyMs: 1e9 });
  writers.stop();
});

test('the ladder is saved once every Monday at noon, and the arrows compare with the one before', async () => {
  await game('PHI', 12, 'NOR', 4, MON - 3 * DAY);
  await game('TOR', 9, 'KYO', 7, MON - 2 * DAY);
  clock = MON - 30 * MIN;
  await writers.tick();
  assert.equal((await db('power_rankings')).length, 0, 'not before noon');
  clock = MON + MIN;
  await writers.tick();
  const first = await db('power_rankings').orderBy('rank');
  assert.deepEqual(first.map((r) => r.team), ['PHI', 'TOR', 'KYO', 'NOR']);
  assert.ok(first.every((r) => r.last_rank === null && r.week === '2027-02-01'));

  // A game on Monday night belongs to next week, and a late fix doesn't change what was saved.
  await game('NOR', 15, 'PHI', 2, MON + 8 * HOUR);
  await game('NOR', 11, 'TOR', 3, MON + 2 * DAY);
  clock = MON + 3 * DAY;
  await writers.tick();
  assert.equal((await db('power_rankings')).length, 4);

  clock = MON + 7 * DAY + MIN;
  await writers.tick();
  const next = Object.fromEntries((await db('power_rankings').where({ week: '2027-02-08' })).map((r) => [r.team, r]));
  assert.equal(next.NOR.rank, 1);
  assert.equal(next.NOR.last_rank, 4);
  assert.match(next.NOR.why, /Beat Philadelphia 15-2 and beat Toronto 11-3\. Jumped /);
  assert.equal(next.KYO.why.startsWith('No games this week.'), true);
  assert.equal(sent.length, 0, 'saving it posts nothing');
});

test('a server that was down on Monday still uses Monday noon', async () => {
  await game('PHI', 12, 'NOR', 4, MON - DAY);
  await game('NOR', 20, 'PHI', 1, MON + 30 * HOUR);
  clock = MON + 2 * DAY;
  await writers.tick();
  assert.equal((await db('power_rankings').where({ team: 'PHI' }).first()).record, '1-0');
});

test('everything is off at first, and a test season stays quiet and saves nothing', async () => {
  assert.deepEqual((await settings.writers()).on, { topper: false, penn: false, mike: false });
  await game('PHI', 12, 'NOR', 4, MON - DAY);
  await writers.tick();
  assert.equal(sent.length, 0);
  await db('power_rankings').del();
  await db('seasons').update({ is_test: true });
  await turnOn('topper', 'penn', 'mike');
  clock = MON + DAY + 5 * HOUR;
  await writers.tick();
  assert.equal(sent.length, 0);
  assert.equal((await db('power_rankings')).length, 0);
});

test('a draft waits for staff, posts once under the writer\'s own name, and only to the league channel', async () => {
  await game('PHI', 12, 'NOR', 4, MON - DAY);
  await turnOn('topper');
  await writers.tick();
  await writers.tick();
  assert.deepEqual(sent.map((s) => s.channel), ['desk'], 'one draft, staff only');
  assert.equal(sent[0].m.components[0].components.length, 3);
  const [d] = await drafts('topper');
  const both = await Promise.all([writers.approve(d.id, '1'), writers.approve(d.id, '2')]);
  assert.deepEqual(both.map((r) => r.ok).sort(), [false, true], 'two presses post it once');
  const posted = sent.filter((s) => s.channel === 'news');
  assert.equal(posted.length, 1);
  assert.equal(posted[0].as, 'Topper Shelf');
  assert.match(posted[0].m.content, /Automated FBL media/);
  assert.deepEqual(posted[0].m.allowedMentions, { parse: [] });
  assert.equal((await writers.skip(d.id, '1')).ok, false);
  clock += HOUR;
  await writers.tick();
  assert.equal(sent.length, 2);
});

test('a failed post goes back to staff, and a draft Discord refused is sent again later', async () => {
  await turnOn('mike');
  clock = MON + DAY + 5 * HOUR; // Tuesday 5 PM
  failSend = true;
  await writers.tick();
  assert.equal((await drafts('mike'))[0].status, 'failed');
  failSend = false;
  await writers.tick();
  assert.equal(sent.length, 0, 'not straight away');
  clock += 31 * MIN;
  await writers.tick();
  const [d] = await drafts('mike');
  assert.equal(d.status, 'draft');
  failSend = true;
  const r = await writers.approve(d.id, '1');
  assert.match(r.why, /Unknown Channel/);
  failSend = false;
  assert.equal((await writers.approve(d.id, '1')).ok, true);
  const [joke, poll] = sent.filter((s) => s.as === 'Hot Mike');
  assert.ok(joke.m.content && !joke.m.poll && poll.m.poll.answers.length >= 2 && !poll.m.files);
});

test('drafts nobody answers expire, and one cut off by a restart comes back', async () => {
  await turnOn('mike');
  clock = MON + DAY + 5 * HOUR;
  await writers.tick();
  const [d] = await drafts('mike');
  await db('writer_drafts').where({ id: d.id }).update({ status: 'making' });
  clock += 11 * MIN;
  await writers.tick();
  assert.equal((await drafts('mike'))[0].status, 'draft');
  clock += WRITERS.mike.keep;
  await writers.tick();
  assert.equal((await drafts('mike'))[0].status, 'expired');
  assert.match(sent.at(-1).m.content, /expired/);
  assert.equal((await writers.approve(d.id, '1')).ok, false);
});

test('Penn covers big moves and busy days, skips undone ones, and never the moves from before', async () => {
  await db('league_archive').insert({ key: 'league', json: JSON.stringify({ league: {}, teams: {}, seasons: [{ n: 5, short: 'S5' }], players: [{ name: 'BigStar', f: [{ s: 5, t: 'TOR', gp: 10, pts: 99, ast: 20 }] }], champions: [{ s: 5, team: 'Toronto Wizards', mvp: 'BigStar' }], awards: {}, hof: [] }), updated_at: 1 });
  await signed('OldMove', 'PHI');
  await move('SIGN', 'OldMove', 'PHI', { stars: 5 });
  await turnOn('penn');
  clock += HOUR;
  await writers.tick();
  assert.equal(sent.length, 0);

  await signed('Small', 'PHI');
  await move('SIGN', 'Small', 'PHI');
  clock += 21 * MIN;
  await writers.tick();
  assert.equal(sent.length, 0, 'one small signing is not news');

  await move('SIGN', 'Undone', 'NOR', { stars: 5 }); // not on the roster any more
  clock += 21 * MIN;
  await writers.tick();
  assert.equal(sent.length, 0);

  await signed('BigStar', 'PHI');
  await move('SIGN', 'BigStar', 'PHI');
  await writers.tick();
  assert.equal(sent.length, 0, 'moves get time to settle');
  clock += 21 * MIN;
  await writers.tick();
  const [d] = await drafts('penn');
  const facts = JSON.parse(d.facts);
  assert.equal(facts.moves[0].player, 'BigStar');
  assert.deepEqual(facts.about[0].finalsMvp, ['S5']);
  assert.match(sent[0].m.embeds[0].data.description, /BigStar signs with Philadelphia Phantoms/);
  await writers.tick();
  assert.equal((await drafts('penn')).length, 1);
});

test('copy from Claude is thrown away when it has a number, player or link that is not in the facts', async () => {
  const facts = { moves: [{ player: 'Ace_9', to: 'Toronto Wizards' }], about: [{ career: { games: 40 } }], others: 0 };
  const say = (headline, body = ['Fine.']) => checkCopy('penn', { headline, body }, facts, { players: ['Ace_9', 'Rocket', 'Hunter77'] });
  assert.equal(say('Ace_9 signs with the Toronto Wizards after 40 games.'), null);
  assert.match(say('Ace_9 scored 300.'), /number 300/);
  assert.match(say('Ace_9 joins Hunter77.'), /Hunter77/);
  assert.match(say('Ace_9 joins Rocket.'), /Rocket/);
  assert.match(say('Ace_9 signs. https://x.com'), /link/);
  const poll = { banner: 'B', joke: 'J', question: 'Ace_9?', answers: ['a', 'b'] };
  assert.match(checkCopy('mike', poll, { a: 'Ace_9' }, { players: ['Ace_9'], leaveOut: ['ace_9'] }), /left out/);
  assert.match(checkCopy('mike', { ...poll, question: 'Q?', answers: ['a', 'x'.repeat(56)] }, {}), /too long/);

  await game('PHI', 12, 'NOR', 4, MON - DAY);
  useClaude = true;
  let asked = 0;
  ask = async (_w, f) => { asked++; return { headline: 'Philadelphia won 999 games', intro: '', teams: f.teams.map((t) => ({ code: t.code, line: 'Ok.' })) }; };
  await turnOn('topper');
  await writers.tick();
  assert.equal(asked, 2);
  assert.equal((await drafts('topper'))[0].by, 'built-in');

  ask = async (_w, f) => ({ headline: 'A new leader', intro: 'Here we go.', teams: f.teams.map((t) => ({ code: t.code, line: `Record: ${t.record}.` })) });
  const r = await writers.rewrite((await drafts('topper'))[0].id, '1');
  assert.equal(r.draft.by, 'claude');
  assert.equal(r.draft.copy.headline, 'A new leader');
});

test('Hot Mike does not repeat a question, and a rewrite asks another one', async () => {
  await turnOn('mike');
  clock = MON + DAY + 5 * HOUR;
  await writers.tick();
  clock += 3 * DAY;
  await writers.tick();
  const [a, b] = (await drafts('mike')).map((d) => JSON.parse(d.copy).question);
  assert.notEqual(a, b);
  const id = (await drafts('mike'))[1].id;
  const c = (await writers.rewrite(id, '1')).draft.copy.question;
  assert.ok(![a, b].includes(c));
  await writers.rewrite(id, '1');
  await writers.rewrite(id, '1');
  assert.equal((await writers.rewrite(id, '1')).ok, false, 'three rewrites at most');
});

const person = (staff) => ({ user: { id: '7' }, member: { roles: { cache: { some: (f) => staff && f({ name: config.transactionRoleNames[0] }) } } }, memberPermissions: { has: () => false } });
test('only staff can press the buttons or use /writers, and drafts need a private channel', async () => {
  let said = '';
  const reply = async (m) => { said = m.content; };
  await handleWriterButton({ ...person(false), customId: 'writer:post:1', reply }, { writers });
  assert.match(said, /^Only /);
  await handleWriters({ ...person(false), reply }, { writers, settings });
  assert.match(said, /^Only /);

  const channel = (id, { open = false, lacks = null } = {}) => ({ id, permissionsFor: (who) => ({ has: (bit) => (who === 'everyone' ? open : bit !== lacks) }) });
  const setup = (a, b) => handleWriters({ ...person(true), reply, guild: { members: { me: 'me' }, roles: { everyone: 'everyone' } }, options: { getSubcommand: () => 'setup', getString: () => null, getChannel: (k) => (k === 'channel' ? a : b) } }, { writers, settings });
  await setup(channel('news', { open: true }), channel('desk', { open: true }));
  assert.match(said, /private staff channel/);
  await setup(channel('news', { lacks: 1n << 29n }), channel('desk'));
  assert.match(said, /Manage Webhooks/);
  assert.equal((await settings.writers()).channel, '');
  await setup(channel('news', { open: true }), channel('desk'));
  assert.deepEqual([(await settings.writers()).channel, (await settings.writers()).staff], ['news', 'desk']);
  assert.ok(commandDefinitions.find((c) => c.name === 'writers'));
  for (const w of Object.keys(WRITERS)) assert.ok(face(w).length > 1000);
});

test('two drawings of the same kind never share a file', async () => {
  const [a, b] = [await media.renderCard('mike', { banner: 'A' }), await media.renderCard('mike', { banner: 'B' })];
  assert.notEqual(a.file, b.file);
  a.clean();
  assert.ok(!fs.existsSync(a.file) && fs.existsSync(b.file));
});
