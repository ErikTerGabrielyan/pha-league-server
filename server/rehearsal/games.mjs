// Scheduled games: two at the same time, their servers, the countdown posts, a delay, a postponement and the final scores.
import { startWorld } from './world.mjs';
import { ET, book, cast, kickoff, report, tools, wait } from './cast.mjs';
const b = book(); const { check, step, say } = b; const PLACE = '81668714713302';
const w = await startWorld({ at: ET('2027-01-20 20:00') }); const { d } = w; const p = await cast(w); const { show, staff, news, end } = tools(w, p, b);
const J = (x) => JSON.stringify(x).slice(0, 700);
try {
  const teams = await kickoff(w, p); const names = Object.fromEntries(teams.map((t) => [t.id, t.name])); const O = Object.fromEntries(p.owners.map((o) => [o.team, o]));
  const arena = (r, body = {}) => w.post(`/v1/arena/${r}`, body); const enter = (g, x = {}) => arena('enter', { gameId: g.id, place: PLACE, ...x });
  step('Staff turn on game times and reminders, and add four games');
  await staff('/game-times on', { channel: 'game-times' }); await staff('/reminders on', { channel: 'game-times' });
  for (const [home, away, when] of [['PHI', 'TOR', '2027-01-22 20:00'], ['EDM', 'KYO', '2027-01-22 20:00'], ['NOR', 'PHX', '2027-01-22 21:00'], ['TOR', 'EDM', '2027-01-23 20:00']]) await staff('/schedule add', { home, away, when });
  let n = await news(1500); check('each new game is posted in #schedule', n.filter((x) => x.startsWith('#schedule')).length === 4, n.length);
  let list = (await arena('games')).data; check('arena lists the four games as Season 1', list.games.length === 4 && list.season.label === 'Season 1', J(list.season));
  const [g1, g2, g3, g4] = ['PHI', 'EDM', 'NOR', 'TOR'].map((h) => list.games.find((g) => g.home.code === h)); const row = (g) => ({ home: g.home.code, away: g.away.code });
  let hub = await w.hub(p.players[0].id); check('hub schedule has them', hub.schedule.length === 4); const board = async () => (await w.get('/public/board')).data; check('website board has them', [1, 2, 3, 4].length === (await board()).games.length, J(await board()));
  step('Trying to get in too early');
  let r = await enter(g1); say(`  ${J(r)}`); check('closed two days before', r.status === 409); check('staff can go in early', (await enter(g1, { staff: true })).status === 200);
  await w.setTime(ET('2027-01-22 10:05')); await news(800);
  await w.setTime(ET('2027-01-22 14:05')); n = await news(800); check('one check-in per game', n.filter((x) => x.includes('GAME CHECK-IN')).length >= 2, n.length);
  const ask = d.log.find((x) => x.message.embeds?.[0]?.author?.name?.includes('CHECK-IN') && JSON.stringify(x.message.embeds).includes('Philadelphia Phantoms @') === false && JSON.stringify(x.message.embeds).includes('Philadelphia Phantoms'));
  const phi = p.players.find((x) => x.team === 'PHI'); r = await d.press(phi.m, ask.message, "I'm in"); show(r);
  r = await d.press(p.fan.m, ask.message, "I'm in"); show(r);
  await w.setTime(ET('2027-01-22 18:58')); check('still closed 62 minutes before', (await enter(g1)).status === 409);
  step('7:01 PM: both arenas open');
  await w.setTime(ET('2027-01-22 19:01')); await news(800);
  const [a1, a1b, a2, a3] = [...(await Promise.all([enter(g1), enter(g1)])), await enter(g2), await enter(g3)];
  check('two people pressing Join together get the same server', a1.data.serverId === a1b.data.serverId && !!a1.data.serverId, [a1.data, a1b.data]); check('the other 8 PM game has its own server', a2.status === 200 && a2.data.serverId !== a1.data.serverId, a2); check('the 9 PM game is still closed', a3.status === 409, a3);
  for (const [g, a] of [[g1, a1], [g2, a2]]) {
    const c = (await arena('claim', { psid: a.data.serverId })).data; check(`server for ${g.away.code} @ ${g.home.code} loads its own game`, c.game?.id === g.id, J(c));
    for (const s of ['home', 'away']) { const code = g[s].code, want = [O[code].id, ...p.players.filter((x) => x.team === code).map((x) => x.id)].sort(); check(`  ${code} people are right, owner first`, J(c.game[s].people.map((x) => x.id).sort()) === J(want) && c.game[s].people[0].rank === 1, c.game[s].people); }
    check('  home wears home, away wears away', c.game.jerseys.home === 'home' && c.game.jerseys.away === 'away', c.game.jerseys);
  }
  check('a made-up server ID gets no game', (await arena('claim', { psid: 'nope' })).status === 404);
  await w.restart(); check('same server after the league server restarts', (await enter(g1)).data.serverId === a1.data.serverId);
  step('15 minutes before, and tip-off');
  await w.setTime(ET('2027-01-22 19:46')); n = await news(2500); check('two STARTING SOON posts with pings', n.filter((x) => x.includes('STARTING SOON')).length === 2, n.length);
  step('The 9 PM game: one team asks for 10 more minutes, the other agrees');
  r = await arena('time', { user: O.NOR.id, gameId: g3.id, action: 'delay', minutes: 10 }); say(`  ${r.data.message}`);
  r = await arena('time', { user: O.PHX.id, gameId: g3.id, action: 'accept', offerId: r.data.game.move.id }); say(`  ${r.data.message ?? J(r)}`); check('moved 10 minutes', r.data.game?.at === ET('2027-01-22 21:10'), new Date(r.data.game?.at)); await news(1200);
  check('a player cannot change the time', (await arena('time', { user: phi.id, gameId: g1.id, action: 'delay', minutes: 5 })).status === 403);
  await w.setTime(ET('2027-01-22 20:00') + 20_000); n = await news(2500); check('two TIP-OFF posts', n.filter((x) => x.includes('TIP-OFF')).length === 2, n.length);
  step('Live scores and the finals');
  const beat = (g, a, hs, as) => w.post('/v1/venues/beat', { job: `job-${g.home.code}`, kind: 'arena', place: PLACE, max: 40, players: [{ id: phi.id, name: phi.name, staff: false }], game: { live: true, scrimmage: false, home: g.home.name, away: g.away.name, homeScore: hs, awayScore: as, clock: 'P2 4:10', scheduleId: g.id, reserved: true } });
  check('beats accepted', (await beat(g1, a1, 3, 2)).status === 200 && (await beat(g2, a2, 1, 1)).status === 200); let bd = await board(); say(`  board: ${J(bd.games)}`);
  await w.setTime(ET('2027-01-22 20:40'));
  r = await w.post('/v1/results', report(p, row(g1), names, 5, 3)); check('PHI 5, TOR 3 saved', r.data.saved, r);
  // The other one comes the usual way: the results sheet's post in #league-games.
  const line = (x, pts, keep) => `${x.name.slice(0, 14).padEnd(14)}  20:00 ${[pts, pts, pts * 2, pts ? '50%' : '-', 1, 1, 2, 3, keep ? 9 : 0, keep ? 2 : 0, keep ? '81.8%' : '-'].map((v, i) => String(v).padStart(i === 3 ? 6 : i === 10 ? 6 : 3)).join(' ')}`;
  const tbl = (code, pts) => '```\n      MIN PTS SHM SHA    SH% AST  TO TKE INT  SV  GA    SV%\n' + p.players.filter((x) => x.team === code).map((x, i) => line(x, i === 1 ? pts : 0, i === 0)).join('\n') + '\n' + '-'.repeat(70) + '\nTEAM TOTAL\n```';
  const post = { embeds: [{ type: 'rich', author: { name: 'League game - Season 1' }, title: `Final: ${names.KYO} 4 - 2 ${names.EDM}`, description: `${names.KYO} win`, fields: [{ name: 'MVP', value: `**${p.players.find((x) => x.team === 'KYO').name}**\n4 PTS`, inline: true }, { name: names.KYO, value: tbl('KYO', 4) }, { name: names.EDM, value: tbl('EDM', 2) }], footer: { text: 'Game ID 20270122-204000-abcdef - logged automatically by the League Server' } }] };
  d.post('league-games', post); await wait(600); d.post('league-games', post); await news(3000);
  hub = await w.hub(phi.id); const rec = Object.fromEntries(hub.teams.map((t) => [t.id, `${t.wins}-${t.losses}`])); check('hub records', rec.PHI === '1-0' && rec.TOR === '0-1' && rec.KYO === '1-0' && rec.EDM === '0-1', rec);
  const fin = hub.schedule.filter((g) => g.status === 'final'); check('two finals in the hub, each once, and not still upcoming', fin.length === 2 && hub.schedule.length === 4, hub.schedule.map((g) => [g.id, g.status, g.homeScore, g.awayScore]));
  list = (await arena('games')).data; check('finished games leave the arena list', list.games.length === 2, list.games.map((g) => g.id)); check('their servers are closed to new people', (await enter(g1)).status === 409 && (await enter(g2)).status === 409);
  const pub = (await w.get('/public/league')).data; const cur = pub.seasons.find((s) => s.n === pub.league.currentSeason); say(`  standings: ${J(cur?.standings)}`); check('website standings', cur?.standings.find((s) => s.team === 'PHI')?.w === 1 && cur?.standings.find((s) => s.team === 'KYO')?.w === 1);
  const lead = (await w.get('/v1/stats/leaders')).data; say(`  leaders: ${J(lead)}`); check('stat leaders know the scorers', JSON.stringify(lead).includes(p.players.filter((x) => x.team === 'PHI')[1].name));
  step('The 9:10 game is postponed by staff, tomorrow\'s by both teams');
  r = await arena('time', { user: p.erik.id, staff: true, gameId: g3.id, action: 'postpone' }); say(`  ${r.data.message}`); check('postponed game is closed', (await enter(g3)).status === 409); await news(1200);
  r = await w.act(O.TOR.id, 'offer_move', { gameId: g4.id, postpone: true }); say(`  ${J(r.data)}`); await news(1000);
  const dm = d.dm(O.EDM.m).at(-1); r = await d.press(O.EDM.m, dm, dm.components[0].components[0].label); show(r); await news(1500);
  hub = await w.hub(phi.id); check('both are under postponed in the hub', hub.postponed.length === 2, hub.postponed);
  await w.setTime(ET('2027-01-22 21:11')); n = await news(1500); check('no tip-off post for a postponed game', !n.some((x) => x.includes('TIP-OFF')), n);
  r = await staff('/schedule move', { game: g3.id, when: '2027-01-24 20:00' }); await news(1000); check('back on the schedule with a new time', (await arena('games')).data.games.some((g) => g.id === g3.id && g.at === ET('2027-01-24 20:00')));
  await w.setTime(ET('2027-01-24 19:30')); r = await enter(g3); check('opens again on the new day', r.status === 200, r);
  n = await news(1500);
} catch (e) { check('no crash', false, e.stack); }
await end();
