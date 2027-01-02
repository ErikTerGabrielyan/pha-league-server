// Starts the real league server against the stand-in Discord, with its own new database. Everything stays on this computer.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { PermissionFlagsBits as P } from 'discord.js';
import { FakeDiscord, textOf } from './fake-discord.mjs';
export { textOf };
const here = path.dirname(new URL(import.meta.url).pathname), server = path.join(here, '..');
const KEY = 'rehearsal-only-key-not-a-secret-000';
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const TEAMS = Object.entries(JSON.parse(fs.readFileSync(path.join(server, 'seed/league.json'))).teams).filter(([, t]) => !t.historic).map(([code, t]) => ({ code, ...t }));

export async function startWorld({ at = Date.now(), teamRoles = true, quiet = true, port } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-rehearsal-'));
  let offset = at - Date.now(); const now = () => Date.now() + offset;
  const d = new FakeDiscord({ guildId: '690324892536930347', appId: '1588051526574809237', clock: now });
  for (const t of TEAMS) if (teamRoles) d.role(t.name, { color: parseInt(t.primary.slice(1), 16) });
  for (const r of ['Franchise Owners', 'Head Coaches', 'Free Agents', 'Registered']) d.role(r);
  d.role('League Office', { permissions: P.ManageRoles | P.ManageMessages | P.ManageChannels | P.PinMessages });
  d.role('League Administrators'); d.role('Board of Directors'); d.role('Founder', { permissions: P.Administrator });
  d.member('League Office', ['League Office'], { id: d.appId, bot: true });
  d.channel('transactions', { id: '1016773549966499960' }); d.channel('schedule', { id: '1077765663818514602' }); d.channel('league-games', { id: '1576444429789692125' });
  for (const c of ['bot-commands', 'general', 'things-to-know', 'signups', 'game-times']) d.channel(c); d.channel('staff-office', { hidden: true });
  const discord = await d.listen();
  const p = port ?? (await freePort()), clock = await freePort();
  const blockedFile = path.join(dir, 'blocked.txt'); fs.writeFileSync(blockedFile, '');
  const env = { PATH: process.env.PATH, HOME: dir, NODE_ENV: 'production', PORT: p, GAME_API_KEY: KEY, DISCORD_TOKEN: 'stand.in.token', DISCORD_CLIENT_ID: d.appId, DISCORD_GUILD_ID: d.guildId, SQLITE_FILE: path.join(dir, 'fbl.sqlite'),
    LEAGUE_NAME: 'Flickball League', LEAGUE_SHORT: 'FBL', LINKED_ROLE_NAME: '', FREE_AGENT_ROLE_NAME: '', SIGNED_ROLE_NAME: '', SET_NICKNAME: 'false', CREATE_TEAM_ROLES: 'false', TRANSACTION_ROLE_NAMES: 'League Administrators,Board of Directors', STAFF_RUN_LEAGUE: 'true',
    TRANSACTIONS_CHANNEL_ID: '1016773549966499960', SCHEDULE_CHANNEL_ID: '1077765663818514602', RESULTS_CHANNEL_IDS: '1576444429789692125', LEAGUE_TEAMS_ONLY: 'true', LINK_CHANNEL_NAME: 'bot-commands', LINK_MAX_ALTS: '1', ADVANCED_STATS: 'true', ROBLOX_LOOKUP: 'off',
    REHEARSAL_DISCORD: discord, REHEARSAL_OFFSET: offset, REHEARSAL_BLOCKED: blockedFile, REHEARSAL_CLOCK: clock };
  const out = []; let child;
  const boot = async () => {
    env.REHEARSAL_OFFSET = offset;
    child = spawn(process.execPath, ['--import', path.join(here, 'preload.mjs'), 'src/index.js'], { cwd: server, env: Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])) });
    const line = (b) => { out.push(String(b)); if (!quiet) process.stdout.write(b); }; child.stdout.on('data', line); child.stderr.on('data', line);
    for (let i = 0; i < 300; i++) { await wait(100); if (child.exitCode !== null) throw new Error(`server stopped:\n${out.join('')}`); const h = await fetch(`http://127.0.0.1:${p}/health`).then((r) => r.json()).catch(() => null); if (h?.bot === 'online' && d.commands.length) return h; }
    throw new Error(`server never came up:\n${out.join('')}`);
  };
  const health = await boot();
  const w = {
    d, dir, port: p, url: `http://127.0.0.1:${p}`, key: KEY, out, health, now,
    clock(t) { offset = (t instanceof Date ? t.getTime() : t) - Date.now(); return fetch(`http://127.0.0.1:${clock}/?offset=${offset}`); },
    async setTime(t) { await w.clock(t); await wait(1600); }, // lets the minute timers run
    async call(method, route, body) { const r = await fetch(w.url + route, { method, headers: { 'x-fbl-game-key': KEY, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; } return { status: r.status, data }; },
    get: (r) => w.call('GET', r), post: (r, b) => w.call('POST', r, b),
    act: (user, action, rest = {}) => w.post('/v1/hub/action', { user: String(user), action, ...rest }),
    hub: async (user = 0) => (await w.get(`/v1/hub?user=${user}`)).data,
    blocked: () => fs.readFileSync(blockedFile, 'utf8').trim().split('\n').filter(Boolean),
    async restart() { child.kill('SIGTERM'); await new Promise((r) => child.once('exit', r)); return boot(); },
    async stop() { child.kill('SIGTERM'); await Promise.race([new Promise((r) => child.once('exit', r)), wait(3000)]); d.close(); },
    /** What was posted since the last time this was asked. */
    mark: 0, async news(ms = 300) { await wait(ms); const n = d.log.slice(w.mark); w.mark = d.log.length; return n.map((x) => `${x.where} :: ${textOf(x.message)}`); },
  };
  return w;
}
