// /link asks "Is this your Roblox account?" before it links anything.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { handleLink, handleLinkButton } from '../src/bot/index.js';
import { buildWelcomeEmbed } from '../src/bot/welcome.js';
import { commandDefinitions } from '../src/bot/commands.js';

const ME = '900000000000000001', OTHER = '900000000000000002';
const realFetch = globalThis.fetch;
let db, linking, clock;
beforeEach(async () => {
  globalThis.fetch = async () => new Response('{"data":[]}', { status: 200 });
  db = await freshDb();
  clock = 1_800_000_000_000;
  linking = createLinking(db, { now: () => clock, codeTtlSeconds: 600, maxFailedAttempts: 5, failedAttemptWindowSeconds: 600, maxAlts: 1 });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  return db.destroy();
});

const codeFor = async (id, name) => (await linking.issueCode({ robloxUserId: id, robloxUsername: name })).code;
const it = (extra, id = ME) => {
  const said = [];
  const say = async (m) => void said.push(m);
  return { said, user: { id, username: 'flick' }, client: {}, deferReply: async () => {}, deferUpdate: async () => {}, reply: say, editReply: say, update: say, ...extra };
};
const typed = (code, id) => it({ options: { getString: () => code } }, id);
const press = (customId, id) => it({ customId }, id);
const buttons = (i) => i.said.at(-1).components[0].components.map((b) => b.data.custom_id);

test('/link shows whose account it is and links nothing until they say yes', async () => {
  const code = await codeFor('111', 'FlickKing');
  const ask = typed(code.toLowerCase());
  await handleLink(ask, linking);
  assert.match(ask.said[0].embeds[0].data.title, /Is this your Roblox account/);
  assert.match(ask.said[0].embeds[0].data.description, /FlickKing[\s\S]*never give out or share yours/);
  assert.equal(await linking.getLinkByRoblox('111'), null);

  const yes = press(buttons(ask)[0]);
  await handleLinkButton(yes, linking, null, console);
  assert.equal((await linking.getLinkByRoblox('111')).discordUserId, ME);
  assert.deepEqual(yes.said.at(-1).components, []);

  const again = press(buttons(ask)[0], OTHER);
  await handleLinkButton(again, linking, null, console);
  assert.equal((await linking.getLinkByRoblox('111')).discordUserId, ME);
});

test('"Not mine" links nothing and leaves the code for its owner', async () => {
  const code = await codeFor('111', 'FlickKing');
  const ask = typed(code);
  await handleLink(ask, linking);
  const no = press(buttons(ask)[1]);
  await handleLinkButton(no, linking, null, console);
  assert.equal(no.said[0].content, 'Nothing was linked.');
  assert.equal(await linking.getLinkByRoblox('111'), null);
  assert.equal((await linking.redeemCode({ discordUserId: OTHER, discordUsername: 'x', code })).link.robloxUserId, '111');
});

test('the code is checked again on yes, so an expired one links nothing', async () => {
  const ask = typed(await codeFor('111', 'FlickKing'));
  await handleLink(ask, linking);
  clock += 601_000;
  const yes = press(buttons(ask)[0]);
  await handleLinkButton(yes, linking, null, console);
  assert.match(yes.said[0].embeds[0].data.title, /expired/i);
  assert.equal(await linking.getLinkByRoblox('111'), null);
});

test('it says when the account would be an alt, and refuses a third or a taken account before asking', async () => {
  const link = async (id, name, who = ME) => linking.redeemCode({ discordUserId: who, discordUsername: 'x', code: await codeFor(id, name) });
  await link('111', 'FlickKing');
  const alt = typed(await codeFor('222', 'FlickTwo'));
  await handleLink(alt, linking);
  assert.match(alt.said[0].embeds[0].data.description, /alt/);
  await link('222', 'FlickTwo');
  const third = typed(await codeFor('333', 'FlickThree'));
  await handleLink(third, linking);
  assert.match(third.said[0].embeds[0].data.title, /limit/i);
  await db('link_codes').insert({ code: 'AAAAAA', roblox_user_id: '111', roblox_username: 'FlickKing', created_at: clock, expires_at: clock + 60_000 });
  await assert.rejects(linking.checkCode({ discordUserId: OTHER, code: 'AAAAAA' }), { code: 'roblox_taken' });
});

test('a burst of wrong codes sent together still stops at the limit, for that person only', async () => {
  const code = await codeFor('111', 'FlickKing');
  const tries = Array.from({ length: 50 }, (_, i) => (i % 2 ? linking.checkCode : linking.redeemCode)({ discordUserId: ME, code: 'ZZZZZZ' }).catch((e) => e.code));
  const got = await Promise.all(tries);
  assert.equal(got.filter((c) => c === 'invalid_code').length, 5);
  assert.equal(got.filter((c) => c === 'rate_limited').length, 45);
  await assert.rejects(linking.checkCode({ discordUserId: ME, code }), { code: 'rate_limited' });
  assert.equal((await linking.checkCode({ discordUserId: OTHER, code })).robloxUsername, 'FlickKing');
});

test('linking clears any spare code the account still had', async () => {
  const [a, b] = await Promise.all([codeFor('111', 'FlickKing'), codeFor('111', 'FlickKing')]);
  await linking.redeemCode({ discordUserId: ME, discordUsername: 'x', code: a });
  assert.equal((await db('link_codes').whereNull('used_at')).length, 0);
  if (a !== b) await assert.rejects(linking.redeemCode({ discordUserId: OTHER, code: b }), { code: 'invalid_code' });
});

test("a database error doesn't put the code in the logs", async () => {
  await db.schema.alterTable('link_codes', (t) => t.dropColumn('created_at'));
  const err = await linking.issueCode({ robloxUserId: '111', robloxUsername: 'FlickKing' }).catch((e) => e);
  assert.match(err.message, /\*{6}/);
  assert.doesNotMatch(`${err.message}${err.stack}`, /values \('[A-Z2-9]{6}'/);
});

test('the welcome message and the /link command warn people never to share their code', () => {
  assert.match(buildWelcomeEmbed().data.fields.find((f) => /Link your Discord/.test(f.name)).value, /Never give out or share your code/);
  const option = JSON.parse(JSON.stringify(commandDefinitions.find((c) => c.name === 'link'))).options[0];
  assert.match(option.description, /Never share it/);
  assert.ok(option.description.length <= 100);
});
