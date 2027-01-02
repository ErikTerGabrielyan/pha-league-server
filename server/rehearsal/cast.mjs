import { startWorld, textOf, wait } from './world.mjs';
export { wait, textOf };
export const ET = (s) => Date.parse(`${s.replace(' ', 'T')}:00-05:00`); // winter; callers pass -04:00 dates themselves
export const EDT = (s) => Date.parse(`${s.replace(' ', 'T')}:00-04:00`);
/** Checks with a running list, so one surprise doesn't hide the ones after it. */
export function book() {
  const b = { good: 0, bad: [] };
  b.say = (t) => console.log(t);
  b.step = (t) => console.log(`\n=== ${t}`);
  b.check = (what, ok, more = '') => { if (ok) b.good++; else b.bad.push(what); console.log(`${ok ? '  ok  ' : '  BAD '} ${what}${ok || more === '' ? '' : `\n       ${typeof more === 'string' ? more : JSON.stringify(more)}`}`); };
  return b;
}
export const NAMES = ['RimRocker', 'FlickMaster', 'IceVeins', 'WallStopper', 'QuickHands', 'NetMinder7', 'SkyHook22', 'PuckPirate', 'LaneGhost', 'BankShot', 'TopCheddar', 'SaveKing', 'NoLookNed', 'DriftKid', 'ClutchCarl', 'PadStack', 'FastBreak9', 'SpinMove', 'GloveSide', 'HalfCourt', 'ZoneDave', 'StickTap', 'CoolHandLu', 'BlockParty', 'Rebounder', 'CrossIce'];
export const POS = ['Goalkeeper', 'Offense', 'Defense', 'Fielder'];
export async function cast(w) {
  const d = w.d; let rid = 7_000_001;
  const p = { erik: { m: d.member('Erik', ['Founder', 'League Administrators']), id: '7999999', name: 'TestErik' } };
  p.owners = ['OwnerAda', 'OwnerBo', 'OwnerCy', 'OwnerDee', 'OwnerEli', 'OwnerFay'].map((name) => ({ name, m: d.member(name), id: String(rid++) }));
  p.players = NAMES.map((name) => ({ name, m: d.member(name), id: String(rid++) }));
  p.late = ['LateLarry', 'LateLiz', 'LateLou'].map((name) => ({ name, m: d.member(name), id: String(rid++) }));
  p.fan = { name: 'JustAFan', m: d.member('JustAFan'), id: String(rid++) };
  for (const x of [p.erik, ...p.owners, ...p.players, ...p.late, p.fan]) d.send('GUILD_MEMBER_ADD', { ...x.m, guild_id: d.guildId });
  return p;
}
export async function link(w, x) {
  const c = await w.post('/v1/link/code', { robloxUserId: x.id, robloxUsername: x.name });
  const r = await w.d.command(x.m, '/link', { code: c.data.code });
  return w.d.press(x.m, r.message, "Yes, it's mine");
}
/** Season 1 up to open free agency, without the talk: 6 owners, 18 drafted, 8 free agents. */
export async function kickoff(w, p) {
  const { erik, owners, players } = p; const cmd = (l, o) => w.d.command(erik.m, l, o);
  await cmd('/signups open', { season: 'Season 1' });
  const all = [...owners, ...players];
  await Promise.all(all.map(async (x, n) => { await link(w, x); const r = await w.act(x.id, 'signup', { name: x.name, position: POS[n % 4], experience: 'Veteran' }); if (r.status !== 200) throw new Error(JSON.stringify(r)); }));
  await cmd('/signups close'); await cmd('/new-season', { name: 'Season 1', clear_owners: true });
  const teams = (await w.hub(0)).teams;
  for (const [i, t] of teams.entries()) { Object.assign(owners[i], { team: t.id, teamName: t.name }); await cmd('/team-owner', { team: t.id, member: owners[i].m }); }
  for (const [i, x] of players.entries()) await cmd('/rate', { member: x.m, stars: [5, 4, 3, 2.5, 2][i % 5] });
  for (let k = 0; k < 18; k++) { const o = owners[Math.floor(k / 6) % 2 ? 5 - (k % 6) : k % 6], x = players[k]; x.team = o.team; x.owner = o; const r = await w.post('/v1/draft/pick', { user: o.id, overall: k + 1, round: Math.floor(k / 6) + 1, name: x.name, playerId: x.id, teamId: o.team }); if (r.status !== 200) throw new Error(JSON.stringify(r)); }
  const r = await cmd('/free-agency open'); await w.d.press(erik.m, r.message, 'Open free agency'); await wait(300);
  for (let n = -1; n !== w.d.log.length; await wait(1500)) n = w.d.log.length; w.mark = w.d.log.length; // let the pictures finish
  return teams;
}
export function tools(w, p, b) {
  const show = (r) => b.say(`  > ${r.text.replace(/\n/g, '\n    ')}`);
  return { show,
    staff: async (line, o) => { const r = await w.d.command(p.erik.m, line, o); b.say(`  ${line} ${JSON.stringify(o ?? {}, (k, v) => (v?.user ? v.user.username : v))}`); show(r); return r; },
    news: async (ms) => { const n = await w.news(ms); for (const x of n) b.say(`  # ${x.replace(/\n/g, '\n    ')}`); return n; },
    async end() {
      b.say(`\nproblems: ${JSON.stringify(w.d.problems, null, 1)}\nblocked: ${[...new Set(w.blocked())]}\nserver log:\n${w.out.join('').split('\n').filter((l) => /warn|error|could|fail/i.test(l)).slice(0, 40).join('\n')}`);
      b.say(`\n${b.good} ok, ${b.bad.length} bad${b.bad.map((x) => `\n - ${x}`).join('')}`); await w.stop(); process.exit(0);
    } };
}
/** What the arena's GameDirector sends when a game ends. */
export function report(p, g, names, hs, as, extra = {}) {
  const side = (code, s, pts) => p.players.filter((x) => x.team === code).slice(0, 3).map((x, i) => ({ side: s, id: x.id, name: x.name, secs: 1200, pts: i === 1 ? pts : 0, ast: i, shm: i === 1 ? pts : 0, sha: i === 1 ? pts * 2 : 0, tke: 2, int: 3, to: 1, sv: i === 0 ? 9 : 0, ga: i === 0 ? 3 : 0 }));
  return { gameId: `20270122-2030-${g.home}${g.away}`, season: 'Season 1', home: { name: names[g.home], score: hs }, away: { name: names[g.away], score: as }, players: [...side(g.home, 'Home', hs), ...side(g.away, 'Away', as)], awards: {}, overtime: false, ...extra };
}
