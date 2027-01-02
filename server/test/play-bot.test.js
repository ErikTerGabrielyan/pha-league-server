import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MON, world } from './play-helpers.js';
import { createPlayBot, PLAY_COMMANDS } from '../src/bot/play-commands.js';
import { commandDefinitions } from '../src/bot/commands.js';

const json = (p) => ({ ...p, embeds: p.embeds?.map((e) => e.toJSON()), components: p.components?.map((c) => c.toJSON()) });
function press(user, o) {
  const got = [];
  const keep = async (p) => void got.push(typeof p === 'string' ? { content: p } : json(p));
  return { got, user: { id: user }, deferReply: async () => {}, deferUpdate: async () => {}, editReply: keep, followUp: keep, ...o };
}
const cmd = (user, commandName, opts = {}, staff = false) => press(user, { commandName, member: { permissions: { has: () => staff }, roles: { cache: [] } }, options: { getSubcommand: () => opts.sub, getString: (k) => opts[k] ?? null } });

test('without PLAY_GAMES nothing is registered', () => {
  assert.ok(!commandDefinitions.some((c) => PLAY_COMMANDS.some((p) => p.name === c.name)));
  assert.equal(PLAY_COMMANDS.length, 4);
});

test('/play-setup, /pickems with its buttons, and /leaderboard', async () => {
  const w = await world();
  await w.link('1');
  const did = (await w.linking.getLinkByRoblox('1')).discordUserId;
  const bot = createPlayBot({ play: w.play, league: w.league, linking: w.linking });
  const run = async (i) => { await bot.command(i); return i.got.at(-1); };
  assert.match((await run(cmd(did, 'pickems'))).content, /aren't open/);
  assert.match((await run(cmd(did, 'play-setup', { sub: 'open', regular_season_ends: '2027-03-28' }))).content, /^Only/);
  assert.match((await run(cmd(did, 'play-setup', { sub: 'open', regular_season_ends: 'March' }, true))).content, /isn't a date/);
  assert.match((await run(cmd(did, 'play-setup', { sub: 'open', regular_season_ends: '2027-03-28' }, true))).content, /open/);
  for (let i = 0; i < 6; i++) await w.schedule(...[['AAA', 'BBB'], ['CCC', 'DDD'], ['EEE', 'FFF']][i % 3], MON + DAY + i * 2 * HOUR);
  w.clock.now += 20_000; // screens may be 15 seconds old
  assert.match((await run(cmd('99999999999999999', 'pickems'))).content, /\/link/);
  let p = await run(cmd(did, 'pickems'));
  assert.equal(p.components.length, 5);
  const ids = p.components[0].components.map((c) => c.custom_id);
  assert.ok(ids.every((x) => x.length <= 100));
  assert.equal(p.components[0].components[2].disabled, true);
  const tap = async (customId) => { const i = press(did, { customId }); await bot.buttons(i); return i.got.at(-1); };
  p = await tap(ids[0]);
  assert.equal(p.components[0].components[0].style, 3);
  p = await tap(ids[2]);
  assert.equal(p.components[0].components[2].style, 3);
  p = await tap(ids[1]); // the other team keeps the double
  assert.deepEqual(p.components[0].components.map((c) => c.style), [2, 3, 3]);
  p = await tap('play:page:1');
  assert.equal(p.components.length, 3);
  w.clock.now = MON + DAY;
  assert.match((await tap(ids[0])).content, /started/);
  assert.match((await run(cmd(did, 'leaderboard'))).embeds[0].description, /User1/);
  assert.match((await run(cmd(did, 'fantasy'))).content, /aren't in/);
});
