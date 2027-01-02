// What owners can do, on a copy of the real FBL league: through the hub's actions and through the Discord bot.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createApi } from '../src/api.js';
import { config } from '../src/config.js';
import { wireOfficeEvents, handleOfferButton } from '../src/bot/office-bot.js';
import { handleGm, handleGmButton, gmAutocomplete } from '../src/bot/gm-commands.js';
import { handleBackup } from '../src/bot/backup-commands.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const KEY = 'test-key-0123456789abcdefghijkl';
const ERIK = '26400141';
const FREE = '900001';
const discord = (rid) => `1${String(rid).padStart(17, '0')}`;
let db, league, linking, office, hub, server, base, teams, phx, phxOwner;
const dms = [];
const posts = [];
const finals = [];
const roles = [{ name: 'Toronto Test', edit: async (p) => roles[0].edits.push(p), edits: [] }];

const client = Object.assign(new EventEmitter(), {
  users: { fetch: async (id) => ({ send: async (m) => dms.push({ id, ...m }) }) },
  channels: { fetch: async (id) => ({ isTextBased: () => true, send: async (m) => posts.push({ channel: id, ...m }) }) },
  guilds: { fetch: async () => ({ roles: { cache: roles }, members: { fetch: async () => { throw new Error('not here'); } } }) },
});
const settle = () => new Promise((r) => setTimeout(r, 40));
const saved = {};

/** A stand-in for a Discord slash command. */
function slash(rid, sub, opts = {}, { staff = false } = {}) {
  const out = {};
  return Object.assign(out, {
    commandName: 'gm',
    user: { id: discord(rid), username: 'u' },
    member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: {
      getSubcommand: () => sub,
      getString: (n) => (typeof opts[n] === 'string' ? opts[n] : null),
      getUser: (n) => opts[n] ?? null,
      getFocused: () => opts.focused,
    },
    deferReply: async () => {},
    editReply: async (m) => (out.said = typeof m === 'string' ? { content: m } : m),
    reply: async (m) => (out.said = m),
    respond: async (m) => (out.choices = m),
  });
}
function button(rid, customId, { staff = false, components = [] } = {}) {
  const i = slash(rid, '', {}, { staff });
  return Object.assign(i, { customId, message: { embeds: [], components }, update: async (m) => (i.updated = m) });
}
const gm = async (rid, sub, opts, o) => {
  const i = slash(rid, sub, opts, o);
  await handleGm(i, { office, league, linking });
  return i.said;
};
const act = async (user, action, body = {}) => {
  const r = await fetch(`${base}/v1/hub/action`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': KEY }, body: JSON.stringify({ user, action, ...body }) });
  return { status: r.status, ...(await r.json()) };
};
const offers = (kind) => db('offers').where({ kind, status: 'pending' }).orderBy('id', 'desc');
const teamOf = async (rid) => (await db('roster').where({ season: (await league.currentSeason()).number, roblox_user_id: rid }).whereNull('left_at').first())?.team ?? null;

before(async () => {
  for (const k of ['discordGuildId', 'transactionsChannelId', 'scheduleChannelId', 'staffChannelId']) saved[k] = config[k];
  Object.assign(config, { discordGuildId: '1', transactionsChannelId: 'transactions', scheduleChannelId: 'schedule', staffChannelId: 'staff' });
  db = await freshDb();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db, { resolveNames: null });
  linking = createLinking(db);
  office = createOffice(db, league, linking);
  office.events.on('final', (f) => finals.push(f));
  wireOfficeEvents(client, { office, league, linking, logger: { warn() {} } });
  hub = createHub({ db, league, office, linking });
  const app = createApi({ linking, league, hub, gameApiKey: KEY, onFinal: (g) => office.announceFinal(g), logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
  teams = Object.fromEntries((await office.teamsWithRosters()).teams.map((t) => [t.code, t]));
  roles[0].name = teams.TOR.name;
  phxOwner = teams.PHX.ownerRobloxId;
  phx = teams.PHX.roster.find((p) => p.role !== 'OWN');
  for (const [rid, name] of [[ERIK, 'GoatedErik'], [phxOwner, teams.PHX.roster.find((p) => p.role === 'OWN').name], [FREE, 'Fresh_Face']]) {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: discord(rid), discordUsername: name.toLowerCase(), code });
  }
});
after(async () => {
  Object.assign(config, saved);
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

test('sign: an unrated free agent gets a DM, accepts there, and is on the team', async () => {
  const said = await gm(ERIK, 'sign', { member: { id: discord(FREE) } });
  assert.match(said.content, /Offer sent to \*\*Fresh_Face/);
  await settle();
  const dm = dms.find((d) => d.id === discord(FREE));
  const accept = dm.components[0].components[0].data.custom_id;
  const wrong = button(phxOwner, accept);
  await handleOfferButton(wrong, { office, linking });
  assert.match(wrong.said.content, /isn't yours/);
  const b = button(FREE, accept);
  await handleOfferButton(b, { office, linking });
  assert.ok(b.updated);
  assert.equal(await teamOf(FREE), 'TOR');
  await settle();
  const post = posts.find((p) => p.channel === 'transactions');
  assert.match(post.embeds[0].data.title, /sign Fresh_Face/);
  assert.doesNotMatch(JSON.stringify(post.embeds), /null/);
  assert.ok(dms.some((d) => d.id === discord(ERIK) && d.embeds[0].data.title === 'Accepted'), 'the owner hears back');
});

test('trade: made in Discord, answered in the hub', async () => {
  const said = await gm(ERIK, 'trade', { give: 'fresh_face', get: phx.name });
  assert.match(said.content, /Trade offer sent/);
  await settle();
  assert.ok(dms.some((d) => d.id === discord(phxOwner) && /give Fresh_Face/.test(d.embeds[0].data.description)));
  assert.match((await gm(ERIK, 'trade', { give: 'Fresh_Face', get: phx.name })).content, /already sent/);
  const [o] = await offers('trade');
  assert.equal((await act(ERIK, 'answer', { offerId: String(o.id), accept: true })).status, 403, 'not your own offer');
  const r = await act(phxOwner, 'answer', { offerId: String(o.id), accept: true });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual([await teamOf(FREE), await teamOf(phx.robloxUserId)], ['PHX', 'TOR']);
  assert.match((await gm(ERIK, 'trade', { get: teams.PHX.roster.find((p) => p.role === 'OWN').name })).content, /owns PHX/);
});

test('game: asked for in the hub, accepted from /gm offers, then moved', async () => {
  const day = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const r = await act(ERIK, 'offer_game', { teamId: 'PHX', at: `${day} 19:30`, venue: 'Arena 2' });
  assert.equal(r.status, 200, JSON.stringify(r));
  const list = await gm(phxOwner, 'offers');
  assert.equal(list.components.length, 1);
  const b = button(phxOwner, list.components[0].components[0].data.custom_id);
  await handleOfferButton(b, { office, linking });
  const [game] = await office.upcoming({ team: 'PHX' });
  const answer = b.updated.embeds[0].data.fields.at(-1).value;
  // Toronto asked, but Phoenix are shorter of home games this season.
  const short = Object.fromEntries((await office.balance()).teams.map((t) => [t.code, t.home - t.away]));
  assert.ok(short.PHX - 1 < short.TOR + 1);
  assert.match(answer, /^Game on: Toronto .+ at Phoenix .+, \w{3}, \w{3} \d+, 7:30\sPM E[SD]T\.$/);
  assert.ok(!answer.includes(game.id));
  assert.deepEqual([game.home, game.away, game.venue], ['PHX', 'TOR', 'Arena 2']);
  const typing = slash(ERIK, 'move', { focused: { name: 'game', value: '' } });
  await gmAutocomplete(typing, { office, league, linking });
  assert.equal(typing.choices[0].value, game.id);
  const signing = slash(ERIK, 'sign', { focused: { name: 'player', value: '' } });
  await gmAutocomplete(signing, { office, league, linking });
  assert.ok(Array.isArray(signing.choices), 'the free agents while typing in /gm sign');
  assert.match((await gm(ERIK, 'move', { game: game.id, when: `${day} 21:00` })).content, /Request sent/);
  const [o] = await offers('move');
  await act(phxOwner, 'answer', { offerId: String(o.id), accept: true });
  assert.equal((await office.upcoming({ team: 'PHX' }))[0].startsAt - game.startsAt, 90 * 60000);
  await settle();
  assert.deepEqual(posts.filter((p) => p.channel === 'schedule').map((p) => p.embeds[0].data.author.name.split('·')[1].trim()), ['GAME AGREED', 'GAME MOVED']);
});

test('team: an owner asks, only staff can approve, and the old name still works', async () => {
  const old = teams.TOR.name;
  assert.match((await gm(ERIK, 'team', { color: 'blue' })).content, /hex|colou?r/i);
  assert.match((await gm(ERIK, 'team', { name: 'Toronto Test Club', color: '#112233', logo: 'rbxassetid://123456' })).content, /Sent to league staff/);
  await settle();
  const req = posts.find((p) => p.channel === 'staff');
  const id = req.components[0].components[0].data.custom_id;
  const notStaff = button(ERIK, id);
  await handleOfferButton(notStaff, { office, linking });
  assert.match(notStaff.said.content, /isn't yours/);
  const staff = button('777', id, { staff: true }); // staff don't need a linked account
  await handleOfferButton(staff, { office, linking });
  await settle();
  const t = (await league.listTeams()).find((x) => x.code === 'TOR');
  assert.deepEqual([t.name, t.primary, t.logo], ['Toronto Test Club', '#112233', '123456']);
  assert.equal(roles[0].edits[0].name, 'Toronto Test Club');
  const view = await hub.view({ user: ERIK });
  assert.equal(view.teams.find((x) => x.id === 'TOR').logo, '123456');
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  assert.equal((await league.listTeams()).find((x) => x.code === 'TOR').name, 'Toronto Test Club', 'a restart keeps the change');
  const g = await league.ingestResult({ gameId: 'after-rename', teams: [old, teams.PHX.name], score: { [old]: 3, [teams.PHX.name]: 1 }, awards: {}, box: {} }, { season: 0 });
  assert.ok([g.home, g.away].includes('TOR'));
});

test('release: asks first, and an owner cannot be released or release others', async () => {
  const p = teams.TOR.roster.find((x) => x.role !== 'OWN');
  const said = await gm(ERIK, 'release', { player: p.name });
  const id = said.components[0].components[0].data.custom_id;
  assert.equal(await teamOf(p.robloxUserId), 'TOR');
  const other = button(phxOwner, id);
  await handleGmButton(other, { office, linking });
  assert.ok(other.said);
  const b = button(ERIK, id);
  await handleGmButton(b, { office, linking });
  assert.match(b.updated.content, /was released/);
  assert.equal(await teamOf(p.robloxUserId), null);
  await handleGmButton(button(ERIK, `gm:release:${ERIK}`), { office, linking });
  assert.equal(await teamOf(ERIK), 'TOR');
});

test('someone without a team gets told why, not an error', async () => {
  assert.match((await gm('555', 'offers')).content, /Nothing is waiting/);
  assert.match((await gm('555', 'sign', { member: { id: discord(FREE) } })).content, /Link your Roblox account/);
});

test("an owner's own request can be withdrawn from /gm offers", async () => {
  await gm(ERIK, 'team', { name: 'Toronto Other' });
  const list = await gm(ERIK, 'offers');
  const id = list.components[0].components[0].data.custom_id;
  assert.match(id, /^gm:withdraw:/);
  await handleGmButton(button(ERIK, id), { office, linking });
  assert.equal((await offers('brand')).length, 0);
});

test("handing over a team moves the owner's roster spot too", async () => {
  const next = teams.NOR.roster.find((p) => p.role !== 'OWN');
  await office.setOwner({ team: 'NOR', robloxUserId: next.robloxUserId });
  const own = (await office.teamsWithRosters()).teams.find((t) => t.code === 'NOR').roster.filter((p) => p.role === 'OWN');
  assert.deepEqual(own.map((p) => p.robloxUserId), [next.robloxUserId]);
});

test('final: fires once as new, then as a repeat', async () => {
  finals.length = 0;
  const [a, b] = [teams.EDM.name, teams.KYO.name];
  const body = { gameId: '20261230-200000-final1', home: { name: a, score: 2 }, away: { name: b, score: 1 }, awards: {}, players: [] };
  const send = () => fetch(`${base}/v1/results`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': KEY }, body: JSON.stringify(body) });
  const r = await send();
  assert.equal(r.status, 200, await r.clone().text());
  await send();
  assert.deepEqual(finals.map((f) => [f.source, f.created, f.backfill]), [['game', true, false], ['game', false, false]]);
  assert.ok(finals[0].gameId && finals[0].home && finals[0].away);
});

test('/backup is for staff only', async () => {
  const i = slash(ERIK, 'list');
  await handleBackup(i, { backups: null });
  assert.match(i.said.content, /^Only /);
});

test('FBL: a casual match between past or made-up teams never counts, and a league game still does', async () => {
  const strict = createLeague(db, { resolveNames: null, leagueTeamsOnly: true, teamAliases: { 'miami flamingos': 'KYO' } });
  const app = createApi({ linking, league: strict, gameApiKey: KEY, logger: { error() {} } });
  const srv = await new Promise((r) => { const x = app.listen(0, () => r(x)); });
  try {
    const four = teams.TOR.roster.slice(0, 4).map((p) => ({ name: p.name, id: p.robloxUserId, side: 'Home', secs: 600, pts: 1, shm: 1, sha: 2 }));
    const send = async (gameId, home, away) => (await fetch(`http://127.0.0.1:${srv.address().port}/v1/results`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': KEY }, body: JSON.stringify({ gameId, home: { name: home, score: 3 }, away: { name: away, score: 1 }, awards: {}, players: four }) })).json();
    const count = async () => [(await db('games')).length, (await db('teams')).length, (await db('stat_lines')).length];
    const was = await count();
    for (const [i, pair] of [['Lakeside Labradors', 'Atlantic Astros'], [teams.PHI.name, 'Atlantic Astros'], ['Team Blue', teams.PHI.name]].entries()) {
      const r = await send(`casual-${i}-abcdef`, ...pair);
      assert.equal(r.saved, false);
      assert.match(r.reason, /isn't in the league now/);
    }
    assert.deepEqual(await count(), was, 'nothing saved, no team made up');
    const real = await send('league-1-abcdef', 'Miami Flamingos', teams.TOR.name); // a nickname, and a name from before a rename
    assert.deepEqual([real.saved, real.game.home, real.game.away], [true, 'KYO', 'TOR']);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});
