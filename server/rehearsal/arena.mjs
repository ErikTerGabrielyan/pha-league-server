// Two fake scheduled games from Join to final score, with the arena's real scripts and the real league server.
// node rehearsal/arena.mjs <lune> <arena scripts> <scheduled-games build output>
import http from 'node:http';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { startWorld } from './world.mjs';
import { ET, book, cast, kickoff, tools } from './cast.mjs';
const [lune, arenaDir, out] = process.argv.slice(2).map((x) => path.resolve(x));
const here = path.dirname(new URL(import.meta.url).pathname), sched = path.join(here, '../../scheduled-games');
const b = book(); const w = await startWorld({ at: ET('2027-01-22 15:00') }); const p = await cast(w); const { news, end } = tools(w, p, b);
try {
  await kickoff(w, p); const cmd = (l, o) => w.d.command(p.erik.m, l, o);
  await cmd('/game-times on', { channel: 'game-times' });
  for (const [home, away] of [['PHI', 'TOR'], ['EDM', 'KYO']]) await cmd('/schedule add', { home, away, when: '2027-01-22 20:00' });
  const start = ET('2027-01-22 19:40'); await w.setTime(start); w.mark = w.d.log.length;
  const games = (await w.post('/v1/arena/games')).data.games; const people = {};
  for (const g of games) people[g.id] = (await w.post('/v1/arena/game', { gameId: g.id })).data.game;
  const side = (t) => ({ name: t.name, people: t.people.map((x) => ({ id: Number(x.id), name: x.name })) });
  const spec = { start, tip: games[0].at, games: games.map((g) => ({ id: g.id, home: side(people[g.id].home), away: side(people[g.id].away) })) };
  let last = 0; // the arena's clock drives the league server's
  const proxy = http.createServer(async (q, s) => {
    const c = []; for await (const x of q) c.push(x); const t = Number(q.headers['x-sim-time']);
    if (Math.abs(t - last) > 250) { last = t; await w.clock(t); }
    const r = await fetch(w.url + q.url.replace(/^https?:\/\/[^/]+/, ''), { method: 'POST', headers: { 'content-type': 'application/json', 'x-fbl-game-key': w.key }, body: Buffer.concat(c) }); s.writeHead(r.status, { 'content-type': 'application/json' }); s.end(await r.text());
  }).listen(0, '127.0.0.1'); await new Promise((r) => proxy.once('listening', r));
  const built = spawnSync(lune, ['run', 'build.luau', arenaDir, out], { cwd: sched, encoding: 'utf8' }); if (built.status) throw new Error(built.stdout + built.stderr);
  const run = spawn(lune, ['run', '../server/rehearsal/arena.luau', arenaDir, out, `http://127.0.0.1:${proxy.address().port}`, JSON.stringify(spec)], { cwd: sched }); let text = '';
  run.stdout.on('data', (x) => (text += x)); run.stderr.on('data', (x) => (text += x)); const code = await new Promise((r) => run.once('exit', r)); b.say(text); b.check('the arena scripts ran through', code === 0);
  const n = await news(2500); const hub = await w.hub(0); b.say(JSON.stringify(hub.schedule.map((g) => [g.awayId, g.awayScore, g.homeId, g.homeScore, g.status]))); b.check('both finals in the hub', hub.schedule.filter((g) => g.status === 'final').length === 2 && hub.schedule.length === 2);
  b.check('both STARTING SOON posts came by themselves', n.filter((x) => x.includes('STARTING SOON')).length === 2, n.length); // (TIP-OFF is checked in games.mjs: here the final is in before the bot's next look)
  b.say(JSON.stringify(hub.teams.map((t) => [t.id, t.wins, t.losses]))); proxy.close();
} catch (e) { b.check('no crash', false, e.stack); }
await end();
