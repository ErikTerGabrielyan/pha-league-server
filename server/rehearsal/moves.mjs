// After the draft: rival offers, a trade, a release, the star cap, an owner who plays, late joiners and the week 10 waiver claims.
import { startWorld } from './world.mjs';
import { ET, EDT, book, cast, kickoff, link, report, tools } from './cast.mjs';
const b = book(); const { check, step, say } = b;
const w = await startWorld({ at: ET('2027-01-16 20:00') }); const { d } = w; const p = await cast(w); const { show, staff, news, end } = tools(w, p, b);
const J = (x) => JSON.stringify(x).slice(0, 900); const btn = (m, label) => m.components.flatMap((r) => r.components).find((c) => c.label.startsWith(label)).label;
try {
  const teams = await kickoff(w, p); const names = Object.fromEntries(teams.map((t) => [t.id, t.name])); const O = Object.fromEntries(p.owners.map((o) => [o.team, o])); const { players } = p;
  const on = async (x) => (await w.hub(0)).teams.find((t) => t.players.some((q) => q.id === x.id))?.id ?? null; const free = async (x) => (await w.hub(0)).freeAgents.some((f) => f.id === x.id); const has = (x, code) => d.rolesOf(x.m.user.id).includes(names[code]);
  step('Two teams want the same free agent'); const hc = players[19];
  let r = await w.act(O.PHI.id, 'offer_sign', { playerId: hc.id }); say(`  ${J(r.data)}`); r = await d.command(O.TOR.m, '/gm sign', { player: hc.id }); show(r); await news(900);
  const offers = (await w.hub(hc.id)).offers; check('both offers in the hub', offers.filter((o) => o.canAnswer).length === 2, offers);
  r = await w.act(hc.id, 'answer', { offerId: offers.find((o) => o.fromTeamId === 'TOR').id, accept: true }); say(`  ${J(r.data)}`); await news(1800);
  check('on Toronto only', (await on(hc)) === 'TOR' && !(await free(hc)) && has(hc, 'TOR')); r = await w.act(hc.id, 'answer', { offerId: offers.find((o) => o.fromTeamId === 'PHI').id, accept: true }); say(`  ${J(r.data)}`); check('the other offer is closed', r.status !== 200);
  step('A trade, in Discord'); const phi = players.find((x) => x.team === 'PHI'), kyo = players.find((x) => x.team === 'KYO'), opt = await d.typing(O.PHI.m, '/gm trade', { team: 'KYO' }, 'give', ''); say(`  give: ${J(opt)}`);
  r = await d.command(O.PHI.m, '/gm trade', { team: 'KYO', give: phi.name, get: kyo.name }); show(r); await news(900);
  const dm = d.dm(O.KYO.m).at(-1); r = await d.press(O.KYO.m, dm, btn(dm, 'Accept')); show(r); await news(2500);
  check('swapped in the hub', (await on(phi)) === 'KYO' && (await on(kyo)) === 'PHI'); check('swapped team roles', has(phi, 'KYO') && !has(phi, 'PHI') && has(kyo, 'PHI') && !has(kyo, 'KYO'), [d.rolesOf(phi.m.user.id), d.rolesOf(kyo.m.user.id)]);
  step('A release'); r = await w.act(O.TOR.id, 'release', { playerId: hc.id }); say(`  ${J(r.data)}`); await news(1800); check('back in the free agent list, role gone', (await free(hc)) && !has(hc, 'TOR'));
  r = await w.act(O.KYO.id, 'release', { playerId: kyo.id }); check("can't release another team's player", r.status === 403, r);
  step('An owner who plays'); const fay = O.TOR; say(`  Fay sees: ${(await w.hub(fay.id)).freeAgents.map((f) => f.name)}`); r = await d.command(p.erik.m, '/rate', { member: fay.m, stars: 3 }); r = await d.command(fay.m, '/gm sign', { member: fay.m }); show(r); await news(900);
  const mine = (await w.hub(fay.id)).offers; say(`  offers: ${J(mine)}`); if (mine.length) { r = await w.act(fay.id, 'answer', { offerId: mine[0].id, accept: true }); say(`  ${J(r.data)}`); } await news(1500); const tor = (await w.hub(0)).teams.find((t) => t.id === 'TOR'); check('Fay is on the Toronto roster', tor.players.some((q) => q.id === fay.id), tor.players);
  r = await w.act(O.EDM.id, 'offer_trade', { teamId: 'TOR', giveIds: [players.find((x) => x.team === 'EDM').id], getIds: [fay.id] }); say(`  a trade for Fay: ${J(r.data)}`); check("nobody can trade for a team's owner", r.status !== 200); r = await d.command(fay.m, '/gm release', { player: fay.name }); show(r);
  await news(900);
  step('The star cap'); const edm = players.filter((x) => x.team === 'EDM'); for (const x of edm) await d.command(p.erik.m, '/rate', { member: x.m, stars: 5 }); for (const x of [players[20], players[21], players[22], players[23]]) await d.command(p.erik.m, '/rate', { member: x.m, stars: 5 });
  for (const x of [players[20], players[21]]) { await w.act(O.EDM.id, 'offer_sign', { playerId: x.id }); const o = (await w.hub(x.id)).offers[0]; await w.act(x.id, 'answer', { offerId: o.id, accept: true }); }
  r = await w.act(O.EDM.id, 'offer_sign', { playerId: players[22].id }); say(`  ${J(r.data)}`); check('a sixth 5-star is over the cap', r.data.error === 'over_cap', r); await news(1500);
  step('Season schedule, week by week'); r = await staff('/schedule build', { start: '2027-01-22', nights: 'Fri 8pm, Sat 8pm 9pm', times_each: 2, at_once: 3 }); r = await d.press(p.erik.m, r.message, 'Save and release week by week'); show(r); await news(800);
  check('nothing leaks to the hub before release', (await w.hub(players[0].id)).schedule.length === 0); await staff('/schedule auto-release', { when: 'Mon 6pm' }); r = await staff('/schedule weeks'); r = await d.press(p.erik.m, r.message, 'Release week 1 and post it'); show(r); await news(900);
  const hub = await w.hub(players[0].id); check('week 1 shows', hub.schedule.length > 0 && hub.schedule.every((g) => g.week === 1), hub.schedule.map((g) => g.week));
  const pt = hub.schedule.find((g) => g.primetime); if (pt) { r = await d.command(O[pt.homeId].m, '/gm jersey', { game: pt.id, jersey: 'alternate' }); show(r); const a = (await w.post('/v1/arena/game', { gameId: pt.id })).data.game; say(`  primetime jerseys ${J(a.jerseys)} alike ${J(a.alike)}`); } await news(600);
  step('Late joiners'); for (const x of p.late.slice(0, 2)) { await link(w, x); r = await w.act(x.id, 'signup', { name: x.name, position: 'Offense', experience: 'New' }); say(`  ${J(r.data)}`); } await news(900);
  const larry = p.late[0], liz = p.late[1]; check('not free agents', !(await free(larry))); check('on waivers in the hub', (await w.hub(larry.id)).freeAgency.waivers.players.length === 2); r = await w.act(O.PHI.id, 'offer_sign', { playerId: larry.id }); say(`  ${J(r.data)}`); check('no contract offers for them', r.data.error === 'on_waivers');
  r = await d.command(p.erik.m, '/sign', { team: 'PHI', member: larry.m }); show(r); check('staff /sign says they are on waivers', (await on(larry)) === null);
  step('Week 10'); const s = await staff('/waivers list'); const wk = (await w.get('/public/league')).data; for (const at of ['2027-02-01 18:05', '2027-02-08 18:05']) { await w.setTime(ET(at)); await news(300); }
  await w.setTime(EDT('2027-03-22 11:55')); let fa = (await w.hub(O.PHI.id)).freeAgency; check('claims still closed at 11:55 AM on the Monday of week 10', !fa.waivers.open);
  r = await w.act(O.PHI.id, 'waiver_claim', { playerId: larry.id }); say(`  ${J(r.data)}`);
  await w.setTime(EDT('2027-03-22 12:01')); await news(1200); fa = (await w.hub(O.PHI.id)).freeAgency; check('claims open by themselves at noon', fa.waivers.open);
  const worst = fa.waivers.order; say(`  order: ${worst}`); const c1 = O[worst[3]], c2 = O[worst[1]];
  for (const o of [c1, c2]) { r = await w.act(o.id, 'waiver_claim', { playerId: larry.id }); say(`  ${o.teamName}: ${J(r.data)}`); } r = await d.command(c2.m, '/gm claim', { player: liz.id }); show(r);
  const other = (await w.hub(c1.id)).freeAgency; check("a team can't see another team's claims", !J(other.waivers.claims).includes(liz.name), other.waivers.claims);
  await w.setTime(w.now() + 49 * 3600_000); await news(2500); say(`  Larry: ${await on(larry)}, Liz: ${await on(liz)}`); check('the worse record got Larry', (await on(larry)) === c2.team); check('Liz signed by the only claim', (await on(liz)) === c2.team); check('role given to Larry', has(larry, c2.team));
} catch (e) { check('no crash', false, e.stack); }
await end();
