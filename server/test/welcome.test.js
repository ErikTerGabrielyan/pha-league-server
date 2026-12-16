import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildWelcomeEmbed, upsertWelcome } from '../src/bot/welcome.js';
import { importLeague } from '../src/db/import-league.js';
import { config } from '../src/config.js';
import { freshDb } from './helpers.js';

const pha = {
  ...config,
  leagueName: 'Professional Handball Association',
  leagueShort: 'PHA',
  robloxGroupUrl: 'https://www.roblox.com/communities/12505047/PHA-Professional-Handball-Association',
  gameUrl: '',
  arenaUrl: '',
  gameName: 'PHA game',
  linkChannelId: '111',
  helpChannelId: '',
  codeTtlSeconds: 600,
  maxAltsPerDiscord: 1,
};

test('welcome embed: PHA steps, link channel, group link, game "coming soon" until set, within Discord limits', () => {
  const e = buildWelcomeEmbed(pha).toJSON();
  assert.match(e.title, /Professional Handball Association/);
  const text = e.fields.map((f) => f.name + '\n' + f.value).join('\n');
  assert.match(text, /communities\/12505047/);
  assert.match(text, /<#111>/);
  assert.match(text, /within 10 minutes/);
  assert.match(text, /coming soon|posted here/);
  assert.match(text, /Alt account/);
  assert.ok(e.fields.length <= 25);
  for (const f of e.fields) assert.ok(f.value.length <= 1024 && f.name.length <= 256);
  const total = e.title.length + e.description.length + e.fields.reduce((n, f) => n + f.name.length + f.value.length, 0) + e.footer.text.length;
  assert.ok(total <= 6000, `embed is ${total} chars`);
  const withGame = buildWelcomeEmbed({ ...pha, gameUrl: 'https://www.roblox.com/games/1', maxAltsPerDiscord: 0 }).toJSON();
  const t2 = withGame.fields.map((f) => f.value).join('\n');
  assert.match(t2, /roblox\.com\/games\/1/);
  assert.ok(!withGame.fields.some((f) => /Alt/.test(f.name)));
  const withArena = buildWelcomeEmbed({ ...pha, arenaUrl: 'https://www.roblox.com/games/2' }).toJSON();
  assert.ok(withArena.fields.some((f) => /League games/.test(f.name) && /games\/2/.test(f.value)));
});

function fakeChannel(botId = 'bot') {
  const messages = new Map();
  let n = 0;
  const channel = {
    id: 'c1',
    guildId: 'g1',
    client: { user: { id: botId } },
    sent: 0,
    async send(payload) {
      channel.sent++;
      const m = { id: `m${++n}`, author: { id: botId }, payload, async edit(p) { m.payload = p; m.edited = true; } };
      messages.set(m.id, m);
      return m;
    },
    messages: {
      async fetch(id) {
        const m = messages.get(id);
        if (!m) throw new Error('Unknown Message');
        return m;
      },
    },
    _messages: messages,
  };
  return channel;
}

test('welcome message is posted once, then edited in place; reposted if it was deleted', async () => {
  const db = await freshDb();
  const ch = fakeChannel();
  const a = await upsertWelcome(db, ch, { logger: { warn() {} } });
  assert.equal(a.action, 'posted');
  const b = await upsertWelcome(db, ch, { logger: { warn() {} } });
  assert.equal(b.action, 'updated');
  assert.equal(b.message.id, a.message.id);
  assert.equal(ch.sent, 1);
  ch._messages.clear();
  const c = await upsertWelcome(db, ch, { logger: { warn() {} } });
  assert.equal(c.action, 'posted');
  assert.equal(ch.sent, 2);
  await db.destroy();
});

test('the PHA seed imports: DC Phantoms and the two test teams in PHA Test Season 0, no FBL history', async () => {
  const db = await freshDb();
  const data = JSON.parse(fs.readFileSync(new URL('../seed/pha-league.json', import.meta.url), 'utf8'));
  await importLeague(db, data, { log: () => {} });
  const teams = await db('teams').select('code', 'name');
  assert.deepEqual(teams.map((t) => t.code).sort(), ['DCP', 'NOR', 'SOU']);
  const cur = await db('seasons').where({ is_current: true }).first();
  assert.equal(cur.name, 'PHA Test Season 0');
  assert.equal(Number(cur.number), 0);
  await db.destroy();
});
