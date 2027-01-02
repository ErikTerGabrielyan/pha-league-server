// The whole launch, in order, against the real server: signups, draft pool, new season, owners, draft, free agency, signings.
import { startWorld } from './world.mjs';
import { ET, book, cast, link, POS, textOf, wait } from './cast.mjs';
const b = book(); const { check, step, say } = b;
const w = await startWorld({ at: ET('2027-01-08 20:00') }); const { d } = w; const p = await cast(w); const { erik, owners, players, late } = p;
const show = (r) => say(`  > ${r.text.replace(/\n/g, '\n    ')}`);
const staff = async (line, o) => { const r = await d.command(erik.m, line, o); say(`  ${line} ${JSON.stringify(o ?? {}, (k, v) => (v?.user ? v.user.username : v))}`); show(r); return r; };
const news = async (ms) => { const n = await w.news(ms); for (const x of n) say(`  # ${x.replace(/\n/g, '\n    ')}`); return n; };
try {
  await news(800);
  step('Signups open, people link and sign up');
  await staff('/signups open', { season: 'Season 1' });
  for (const x of [...owners, ...players]) { const r = await link(w, x); if (x === owners[0]) show(r); }
  let n = 0;
  for (const x of [...owners, ...players]) { const r = await w.act(x.id, 'signup', { name: x.name, position: POS[n % 4], experience: n % 3 ? 'Veteran' : 'New' }); n++; if (r.status !== 200) check(`${x.name} signs up`, false, r.data); }
  let hub = await w.hub(players[0].id);
  check('every signup shows in the hub', hub.signup.count === 32, hub.signup.count);
  await news(3000);
  step('Close signups, star ratings, new season');
  await staff('/signups close');
  await staff('/new-season', { name: 'Season 1', clear_owners: true });
  hub = await w.hub(players[0].id);
  check('hub says Season 1', hub.season.name === 'Season 1', hub.season); check('free agency is held until staff open it', hub.freeAgency.state === 'held', hub.freeAgency.state);
  check('no old games in the new season', !hub.schedule.length, hub.schedule.length);
  check('32 free agents in the hub', hub.freeAgents.length === 32, hub.freeAgents.map((x) => x.name));
  const teams = hub.teams; say(`  teams: ${teams.map((t) => t.id)}`);
  for (const [i, t] of teams.entries()) { const r = await d.command(erik.m, '/team-owner', { team: t.id, member: owners[i].m }); if (!i) show(r); owners[i].team = t.id; owners[i].teamName = t.name; }
  hub = await w.hub(owners[0].id);
  check('owners run their teams in the hub', hub.me.role === 'owner' && hub.me.teamId === owners[0].team, hub.me);
  for (const o of owners) check(`${o.name} has the ${o.teamName} role`, d.rolesOf(o.m.user.id).includes(o.teamName), d.rolesOf(o.m.user.id));
  check('owners are out of the free agent list, except for themselves', !hub.freeAgents.some((f) => owners.slice(1).some((o) => o.id === f.id)), hub.freeAgents.map((f) => f.name));
  for (const [i, x] of players.entries()) { const r = await d.command(erik.m, '/rate', { member: x.m, stars: [5, 4, 3, 2.5, 2][i % 5] }); if (!i) show(r); }
  await news(1000);
  step('An owner tries to sign somebody before the draft');
  let r = await w.act(owners[0].id, 'offer_sign', { playerId: players[0].id }); say(`  ${JSON.stringify(r)}`); check('refused before free agency', r.status !== 200);
  step('Draft');
  let dr = (await w.get('/v1/draft')).data;
  check('draft pool is the signups without owners', dr.prospects.length === 26 && dr.pool === 'signups', [dr.prospects.length, dr.pool]);
  for (let k = 0; k < 18; k++) {
    const rd = Math.floor(k / 6), i = rd % 2 ? 5 - (k % 6) : k % 6, o = owners[i], x = players[k];
    r = await w.post('/v1/draft/pick', { user: o.id, staff: false, overall: k + 1, round: rd + 1, name: x.name, playerId: x.id, teamId: o.team, season: dr.season.number });
    x.team = o.team; if (r.status !== 200) check(`pick ${k + 1}`, false, r.data);
    if (k === 0) { const again = await w.post('/v1/draft/pick', { user: o.id, overall: 1, round: 1, name: x.name, playerId: x.id, teamId: o.team }); check('the same pick sent twice counts once', again.data.already === true, again.data); }
  }
  hub = await w.hub(players[0].id);
  check('drafted players left the hub free agent list', hub.freeAgents.length === 8 && !hub.freeAgents.some((f) => players.slice(0, 18).some((x) => x.id === f.id)), hub.freeAgents.map((f) => f.name));
  check('every team has 3 picks and its owner', hub.teams.every((t) => t.players.filter((q) => q.role === 'P').length === 3), hub.teams.map((t) => [t.id, t.players.length]));
  dr = (await w.get('/v1/draft')).data; check('draft board has 8 left', dr.prospects.length === 8, dr.prospects.length);
  const posts = await news(4000); check('18 draft posts in #transactions', posts.filter((x) => x.startsWith('#transactions')).length === 18, posts.length);
  for (const x of players.slice(0, 18)) if (!d.rolesOf(x.m.user.id).includes(teams.find((t) => t.id === x.team).name)) check(`${x.name} got a team role`, false, d.rolesOf(x.m.user.id));
  step('Free agency opens');
  r = await staff('/free-agency open'); const btn = r.message.components?.[0]?.components?.[0];
  r = await d.press(erik.m, r.message, btn.label); show(r); await news(1500);
  hub = await w.hub(players[18].id); check('hub says free agency is open', hub.freeAgency.state === 'open', hub.freeAgency);
  step('SIGN a fake player from the hub');
  const ada = owners[0], fa = players[18], before = (await w.hub(ada.id)).freeAgents.map((f) => f.name); say(`  free agents before: ${before}`);
  r = await w.act(ada.id, 'offer_sign', { playerId: fa.id }); say(`  ${JSON.stringify(r)}`); await news(1200);
  hub = await w.hub(fa.id); const offer = hub.offers.find((o) => o.kind === 'sign'); check('the player sees the offer in the hub', !!offer?.canAnswer, hub.offers);
  const dm = d.dm(fa.m).at(-1); check('the player got the offer as a DM', !!dm, '');
  const mark = d.log.length;
  r = await d.press(fa.m, dm, dm.components[0].components[0].label); show(r); const after = await news(2500);
  hub = await w.hub(ada.id); say(`  free agents after: ${hub.freeAgents.map((f) => f.name)}`);
  check('gone from the free agent list', !hub.freeAgents.some((f) => f.id === fa.id)); check('on the team in the hub', hub.teams.find((t) => t.id === ada.team).players.some((q) => q.id === fa.id));
  check('one #transactions post', after.filter((x) => x.startsWith('#transactions')).length === 1, after); check('team role given', d.rolesOf(fa.m.user.id).includes(ada.teamName), d.rolesOf(fa.m.user.id));
  const pl = (await w.get('/public/league')).data; const ros = pl.rosters?.[pl.league.currentSeason]?.[ada.team] ?? []; check('website feed has them on the team', JSON.stringify(ros).includes(fa.name), Object.keys(pl));
  check('website feed has the signing', JSON.stringify(pl.transactions ?? '').includes(fa.name)); check('draft pool lost them too', !(await w.get('/v1/draft')).data.prospects.some((x) => x.id === fa.id));
  await import('node:fs').then((fs) => { const f = d.log.slice(mark).find((x) => x.where === '#transactions')?.message.files?.[0]; if (f) fs.writeFileSync('/tmp/sign-post.png', f.bytes); });
} catch (e) { check('no crash', false, e.stack); }
say(`\nproblems: ${JSON.stringify(d.problems, null, 1)}\nblocked: ${[...new Set(w.blocked())]}\nserver log:\n${w.out.join('').split('\n').filter((l) => /warn|error|could|fail|\bat /i.test(l)).slice(0, 40).join('\n')}`);
say(`\n${b.good} ok, ${b.bad.length} bad${b.bad.map((x) => `\n - ${x}`).join('')}`);
await w.stop(); process.exit(0);
