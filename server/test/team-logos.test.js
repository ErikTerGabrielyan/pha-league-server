// Owners picking a team logo: the switch, who may pick, staff approval, Roblox, and what is kept.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createSettings } from '../src/settings.js';
import { pickedLogos } from '../src/media.js';
import { createTeamLogos } from '../src/team-logos.js';
import { wireOfficeEvents, handleOfferButton } from '../src/bot/office-bot.js';
import { handleGm, handleGmButton } from '../src/bot/gm-commands.js';
import { handleLogos } from '../src/bot/logo-commands.js';
import { config } from '../src/config.js';

const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`picture ${n}`)]);
const OWNER = '26400141', COACH = '900002';
const discord = (rid) => `1${String(rid).padStart(17, '0')}`;
const quiet = { log() {}, warn() {}, error() {} };
const settle = () => new Promise((r) => setTimeout(r, 40));
const designsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'designs-'));
const posts = [], drawn = [];
let db, league, linking, office, hub, settings, logos, roblox, clock = Date.now();

const client = Object.assign(new EventEmitter(), {
  users: { fetch: async () => ({ send: async () => {} }) },
  channels: { fetch: async (id) => ({ isTextBased: () => true, send: async (m) => void posts.push({ channel: id, ...m }) }) },
});
const renderer = { render: async (template, data, out) => { drawn.push(template); fs.writeFileSync(out, png(template)); } };
const fetchImpl = async (url, init) => {
  if (url.startsWith('https://cdn.discordapp.com/')) return { ok: true, arrayBuffer: async () => (url.includes('text') ? Buffer.from('<svg onload=alert(1)>') : png('sent')) };
  return roblox(url, init);
};
const make = (o = {}) => createTeamLogos({ db, league, office, settings, renderer, designsDir, fetchImpl, now: () => clock, wait: async () => {}, key: '', creator: '', logger: quiet, ...o });

function press(rid, { sub, opts = {}, staff = false, customId, values } = {}) {
  const i = {
    commandName: 'gm', customId, values, user: { id: discord(rid), username: 'u' },
    member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    message: { embeds: [], components: ['menu'] },
    guild: { roles: { everyone: 'everyone' }, members: { me: 'me' } },
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getUser: () => null, getAttachment: (n) => opts[n] ?? null, getChannel: (n) => opts[n] },
    deferReply: async () => {},
  };
  for (const k of ['reply', 'editReply', 'update']) i[k] = async (m) => (i.said = m);
  return i;
}
const gm = async (rid, sub, opts) => { const i = press(rid, { sub, opts }); await handleGm(i, { office, league, linking, logos }); return i.said; };
const tap = async (rid, customId, o = {}) => { const i = press(rid, { customId, ...o }); await handleGmButton(i, { office, linking, logos }); return i.said; };
const staffSays = async (sub, opts) => { const i = press('777', { sub, opts, staff: true }); await handleLogos(i, { logos, league, settings }); return i.said; };
const answer = async (what) => {
  const id = posts.findLast((p) => p.components)?.components[0].components.map((b) => b.data.custom_id).find((x) => x.endsWith(what));
  const i = press('777', { customId: id, staff: true });
  await handleOfferButton(i, { office, linking });
  await settle();
  return i.said;
};
const photo = (o = {}) => ({ url: 'https://cdn.discordapp.com/a/b.png', size: 5000, width: 600, height: 400, ...o });
const channel = (id, open) => ({ id, permissionsFor: (who) => ({ has: () => (who === 'everyone' ? open : true) }) });
const tor = () => league.getTeam('TOR');

before(async () => {
  db = await freshDb();
  const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db);
  linking = createLinking(db);
  office = createOffice(db, league, linking);
  settings = createSettings(db);
  hub = createHub({ db, league, office, linking });
  for (const id of [OWNER, COACH]) await db('account_links').insert({ roblox_user_id: id, roblox_username: `user${id}`, discord_user_id: discord(id), link_type: 'main', linked_at: 1 });
  await db('teams').where({ code: 'TOR' }).update({ owner_roblox_id: OWNER });
  const { number: season } = await league.currentSeason();
  await db('roster').where({ season, roblox_user_id: COACH }).del();
  await db('roster').insert({ season, team: 'TOR', player_name: 'Coach', player_key: 'coach', roblox_user_id: COACH, role: 'HC', joined_at: 1 });
  fs.mkdirSync(path.join(designsDir, 'TOR'));
  for (const n of [1, 2]) fs.writeFileSync(path.join(designsDir, 'TOR', `${n}.png`), png(n));
  fs.writeFileSync(path.join(designsDir, 'designs.json'), JSON.stringify({ TOR: [{ key: '1', name: 'Hat', file: 'TOR/1.png' }, { key: '2', name: 'Staff', file: 'TOR/2.png' }, { key: '3', name: 'Not drawn yet', file: 'TOR/3.png' }] }));
  logos = make();
  const live = new Proxy({}, { get: (_, k) => (...a) => logos[k](...a) });
  wireOfficeEvents(client, { office, league, linking, logos: live, logger: quiet });
});
after(async () => { await db.destroy(); fs.rmSync(designsDir, { recursive: true, force: true }); });

test('a logo Erik approved shows until the team has its own', async () => {
  assert.equal((await tor()).logo, '94617180172418');
  assert.equal((await hub.view(OWNER)).teams.find((t) => t.id === 'TOR').logo, '94617180172418');
  assert.equal((await league.getTeam('PHI')).logo, null);
});

test('closed until staff open it, with a private channel, and then only for the owner', async () => {
  assert.match((await gm(OWNER, 'logo')).content ?? '', /aren't open yet/);
  assert.match((await staffSays('open', { 'staff-channel': channel('general', true) })).content, /Everyone can see/);
  assert.equal((await settings.teamLogos()).open, false);
  const outsider = press(OWNER, { sub: 'open', opts: { 'staff-channel': channel('x', false) } });
  await handleLogos(outsider, { logos, league, settings });
  assert.match(outsider.said.content, /^Only /);
  assert.match((await staffSays('open', { 'staff-channel': channel('staff-room', false) })).content, /are open/);
  assert.match((await gm(COACH, 'logo')).content, /Only the team's owner/);
  const said = await gm(OWNER, 'logo');
  assert.deepEqual(said.components[0].components[0].options.map((o) => o.data.label), ['1. Hat', '2. Staff']);
  assert.match((await tap(COACH, 'gm:logo:design:TOR:1')).content, /Only the team's owner/, 'a made-up button does not get around it');
  assert.equal((await db('offers').where({ kind: 'brand' })).length, 0);
});

test('a design: staff see the picture, nothing changes before they accept, and the hub cannot accept it blind', async () => {
  const look = await tap(OWNER, 'gm:logo:look:TOR', { values: ['2'] });
  assert.ok(look.files[0].attachment.equals(png(2)));
  assert.equal(posts.length, 0, 'looking sends nothing');
  assert.match((await tap(OWNER, 'gm:logo:design:TOR:2')).content, /Sent to league staff/);
  await settle();
  const req = posts.at(-1);
  assert.equal(req.channel, 'staff-room');
  assert.ok(req.files[0].attachment.equals(png(2)));
  assert.equal((await tor()).picture, null);
  const view = await hub.view('777', { staff: true });
  const o = view.offers.find((x) => x.kind === 'brand');
  assert.equal(o.canAnswer, false);
  await assert.rejects(hub.act({ user: '777', staff: true, action: 'answer', offerId: o.id, accept: true }), /in Discord/);
  await answer('accept');
  const t = await tor();
  assert.ok((await logos.picture(t.picture)).image.equals(png(2)));
  assert.equal(t.logo, null);
  assert.deepEqual(await pickedLogos(db), { TOR: `data:image/png;base64,${png(2).toString('base64')}` }, 'every graphic gets it');
  const todo = posts.at(-1);
  assert.match(todo.content, /\/logos roblox/);
  assert.ok(todo.files[0].attachment.equals(png(2)));
  assert.match((await staffSays('roblox', { team: 'TOR', image: 'rbxassetid://5551234' })).content, /now use that image/);
  assert.equal((await tor()).logo, '5551234');
  assert.equal((await tor()).picture, t.picture, 'graphics keep the picture');
});

test('their own picture: checked, drawn again, and forgotten when staff say no', async () => {
  const before = (await tor()).picture;
  for (const [bad, why] of [[{ size: 9e6 }, /4 MB/], [{ width: 50 }, /too small/], [{ width: 9000 }, /too big/], [{ url: 'https://evil.example/a.png' }, /Attach/], [{ width: null }, /PNG, JPG/], [{ url: 'https://cdn.discordapp.com/text.png' }, /PNG, JPG/]]) {
    assert.match((await gm(OWNER, 'logo', { image: photo(bad) })).content, why);
  }
  const said = await gm(OWNER, 'logo', { image: photo() });
  assert.equal(drawn.at(-1), 'logo-clean');
  assert.ok(said.files[0].attachment.equals(png('logo-clean')));
  const button = said.components[0].components[0].data.custom_id;
  await tap(OWNER, button);
  await settle();
  assert.match((await tap(OWNER, button)).content, /already sent/);
  clock += 120_000;
  await answer('decline');
  assert.equal((await tor()).picture, before);
  assert.deepEqual((await db('team_logos').select('id')).map((r) => r.id), [before]);
});

test('with a Roblox key it uploads by itself; a picture Roblox turns down gets no image', async () => {
  const sent = [];
  let state = 'Approved';
  roblox = async (url, init) => {
    sent.push([init.method ?? 'GET', url, init.headers['x-api-key']]);
    if (init.method === 'POST') {
      assert.deepEqual(JSON.parse(init.body.get('request')).creationContext, { creator: { groupId: '42' } });
      return { ok: true, json: async () => ({ path: 'operations/op-1' }) };
    }
    return { ok: true, json: async () => (sent.length < 3 ? { done: false } : { done: true, response: { assetId: '777888999', moderationResult: { moderationState: state } } }) };
  };
  logos = make({ key: 'k', creator: 'group:42' });
  await logos.ask({ team: 'TOR', designKey: '1', actor: { staff: true } });
  await settle();
  const old = (await tor()).picture;
  await answer('accept');
  assert.equal((await tor()).logo, '777888999');
  assert.deepEqual(sent.map((s) => s[0]), ['POST', 'GET', 'GET']);
  clock += 120_000;
  await logos.tidy();
  assert.equal(await logos.picture(old), null, 'the logo it replaced is forgotten');
  state = 'Rejected';
  await logos.ask({ team: 'TOR', designKey: '2', actor: { staff: true } });
  await settle();
  await answer('accept');
  assert.equal((await tor()).logo, null);
  assert.match(posts.at(-1).content, /turned this picture down/);
});

test('closing stops new picks', async () => {
  await staffSays('close');
  assert.match((await gm(OWNER, 'logo')).content, /aren't open yet/);
  assert.match((await staffSays('status')).embeds[0].data.description, /Closed/);
});
