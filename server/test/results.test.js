import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResultEmbed } from '../src/results-parser.js';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { game1, game3 } from './fixtures/results.js';

test('reads a #league-games result post', () => {
  const r = parseResultEmbed(game1);
  assert.equal(r.gameId, '20261212-010220-0d5832');
  assert.equal(r.seasonLabel, 'Test Season');
  assert.deepEqual(r.teams, ['Northern Nightmares', 'Philadelphia Phantoms']);
  assert.deepEqual(r.score, { 'Northern Nightmares': 7, 'Philadelphia Phantoms': 15 });
  assert.equal(r.winner, 'Philadelphia Phantoms');
  assert.equal(r.overtime, false);
  assert.equal(r.awards.mvp.player, 'bobe_rt');
  const phi = r.box['Philadelphia Phantoms'];
  assert.equal(phi.players.length, 6);
  assert.equal(phi.violations, 3);
  assert.deepEqual(phi.players[0], { name: 'bobe_rt', min: 20.15, pts: 8, sm: 8, sa: 17, ast: 1, to: 6, tka: 3, int: 9, sv: 0, ga: 0 });
  const nor = r.box['Northern Nightmares'];
  assert.equal(nor.players.length, 5);
  assert.equal(nor.players.reduce((a, p) => a + p.pts, 0), 7); // matches TEAM TOTAL
  assert.equal(nor.players.reduce((a, p) => a + p.int, 0), 24);
});

test('reads an overtime game laid out in the description', () => {
  const r = parseResultEmbed(game3);
  assert.equal(r.overtime, true);
  assert.equal(r.awards.goalkeeper.player, 'xWideRecieverx');
  const phi = r.box['Philadelphia Phantoms'].players;
  assert.equal(phi.reduce((a, p) => a + p.pts, 0), 20);
  assert.equal(phi.reduce((a, p) => a + p.sv, 0), 12);
  assert.equal(parseResultEmbed({ title: 'Something else' }), null);
});

test('saved results reach the website feeds, and re-reading a post does not double count', async () => {
  const db = await freshDb();
  try {
    const league = createLeague(db);
    await db('seasons').insert({ number: 30, name: 'Season 30', is_current: true, team_star_cap: 25 });
    await db('teams').insert({ code: 'PHI', slug: 'phi', name: 'Philadelphia Phantoms', abbreviation: 'PHI', active: true });
    await league.startSeason({ number: 31, name: 'Test Season', test: true });
    const a = await league.ingestResult(parseResultEmbed(game1), { season: 31, seasonName: 'Test Season', teamColors: { 'Northern Nightmares': { primary: '#5B2A86' } } });
    assert.equal((await league.getTeam('NOR')).primary, '#5B2A86');
    assert.equal(a.away, 'NOR'); // Northern Nightmares added automatically
    assert.equal(a.home, 'PHI');
    await league.ingestResult(parseResultEmbed(game3), { season: 31, seasonName: 'Test Season' });
    await league.ingestResult(parseResultEmbed(game3), { season: 31, seasonName: 'Test Season' }); // edit / catch-up
    const live = await league.publicLive();
    assert.equal(live.games.length, 2);
    const g3 = live.games.find((g) => g.id === '20261212-015316-0d5832');
    assert.deepEqual(g3.score, { NOR: 18, PHI: 20 });
    assert.ok(g3.box.PHI.some((r) => r.pos === 'GK' && r.name === 'bobe_rt' && r.sv === 7));
    assert.equal(live.stories.length, 2);
    const lg = await league.publicLeague();
    const s31 = lg.seasons.find((s) => s.n === 31);
    assert.equal(s31.name, 'Test Season');
    assert.deepEqual(s31.standings.map((r) => [r.team, r.w, r.l]), [['PHI', 2, 0], ['NOR', 0, 2]]);
    const bobe = lg.players.find((p) => p.name === 'bobe_rt').f.find((x) => x.s === 31);
    assert.equal(bobe.pts, 12);
    assert.equal(bobe.gp, 2);
  } finally {
    await db.destroy();
  }
});

test('names cut at 14 characters in the tables get their full name back', async () => {
  const db = await freshDb();
  try {
    const league = createLeague(db);
    await league.startSeason({ number: 0, name: 'FBL Test Season 0', test: true });
    const embed = {
      author: { name: 'FBL League Results' },
      description: 'League game - Season Test Season\nFinal: Northern Nightmares 11 - 16 Kyoto Kitsune\nKyoto Kitsune win',
      fields: [
        { name: 'MVP', value: 'FearIsAlwaysNear\n9 PTS, 2 AST' },
        { name: 'Northern Nightmares', value: '```\n                  MIN PTS SHM SHA    SH% AST  TO TKE INT  SV  GA    SV%\ns0nguapo        20:12   5   5  12  41.7%   3   2   1   6   0   0      -\n```' },
        { name: 'Kyoto Kitsune', value: '```\n                  MIN PTS SHM SHA    SH% AST  TO TKE INT  SV  GA    SV%\nFearIsAlwaysNe  20:12   9   9  13  69.2%   2   2   2   9   0   0      -\n```' },
      ],
      footer: { text: 'Game ID 20261208-025329-7c7cfc - logged automatically by the League Server' },
    };
    const r = await league.ingestResult(parseResultEmbed(embed));
    assert.equal(r.season, 0);
    const lines = await db('stat_lines').where({ game_id: '20261208-025329-7c7cfc' });
    assert.ok(lines.some((l) => l.player_name === 'FearIsAlwaysNear'));
    const live = await league.publicLive();
    assert.match(live.stories[0].kicker, /^FBL Test Season 0 · Final/);
  } finally {
    await db.destroy();
  }
});

test('a cut name is restored when the full one is on file in two capitalizations, and names keep their capitals', async () => {
  const db = await freshDb();
  try {
    const ids = { fearisalwaysnear: { id: '51732774' } };
    const league = createLeague(db, { resolveNames: async (names) => names.filter((n) => ids[n.toLowerCase()]).map((n) => [n.toLowerCase(), ids[n.toLowerCase()]]) });
    await league.startSeason({ number: 0, name: 'FBL Test Season 0', test: true });
    await db('league_archive').insert({ key: 'league', json: JSON.stringify({ avatars: { fearisalwaysnear: { id: 51732774, name: 'FearIsAlwaysNear' } } }), updated_at: 1 });
    const line = (name) => ({ name, min: 20, pts: 5, ast: 0, sm: 5, sa: 9, tka: 0, int: 0, to: 0, sv: 0, ga: 0 });
    const play = (gameId, name) => league.ingestResult({ gameId, teams: ['Northern Nightmares', 'Kyoto Kitsune'], score: { 'Northern Nightmares': 1, 'Kyoto Kitsune': 5 }, winner: 'Kyoto Kitsune', awards: {}, box: { 'Northern Nightmares': { players: [] }, 'Kyoto Kitsune': { players: [line(name)] } } });
    await play('g1', 'FearIsAlwaysNear');
    assert.equal((await db('stat_lines').where({ game_id: 'g1' }).first()).player_name, 'FearIsAlwaysNear');
    await db('stat_lines').update({ player_name: 'fearisalwaysnear' }); // as earlier versions saved it
    await db('roster').insert({ season: 0, team: 'KYO', player_name: 'FearIsAlwaysNear', player_key: 'fearisalwaysnear', role: 'P', joined_at: 1 });
    await play('g2', 'FearIsAlwaysNe');
    assert.equal((await db('stat_lines').where({ game_id: 'g2' }).first()).player_name, 'FearIsAlwaysNear');

    // Reading the old posts again in a new season leaves those games where they were.
    await league.startSeason({ number: 31, name: 'Season 1' });
    await play('g1', 'FearIsAlwaysNear');
    assert.equal(Number((await db('games').where({ id: 'g1' }).first()).season), 0);
    await play('g3', 'FearIsAlwaysNear');
    assert.equal(Number((await db('games').where({ id: 'g3' }).first()).season), 31);
  } finally {
    await db.destroy();
  }
});

test('an unknown team name is matched by roster (Miami Flamingos is Kyoto), and 0:00 rows keep their stats', async () => {
  const db = await freshDb();
  try {
    const league = createLeague(db, { teamAliases: {} });
    await league.startSeason({ number: 0, name: 'FBL Test Season 0', test: true });
    for (const [code, name] of [['KYO', 'Kyoto Kitsune'], ['EDM', 'Edmonton Elders']]) {
      await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true });
    }
    for (const [team, n] of [['KYO', 'firezoom3'], ['KYO', 'osiones'], ['EDM', 'toncah'], ['EDM', 'HonorableMatthew9000']]) {
      await db('roster').insert({ season: 0, team, player_name: n, player_key: n.toLowerCase(), role: 'P', joined_at: 1 });
    }
    const table = (rows) => '```\n                  MIN PTS SHM SHA    SH% AST  TO TKE INT  SV  GA    SV%\n' + rows.join('\n') + '\n```';
    const embed = {
      description: 'League game - Season Test Season\nFinal: Miami Flamingos 15 - 14 Edmonton Eiders\nMiami Flamingos win in overtime',
      fields: [
        { name: 'Miami Flamingos', value: table(['osiones          0:00   0   0   0      -   0   0   0   0   0   0      -', 'firezoom3        0:00   8   6  18  33.3%   4   3   5   3   0   0      -']) },
        { name: 'Edmonton Eiders', value: table(['HonorableMatth  21:55   0   0   0      -   2   0   0   0  16  13  55.2%', 'toncah           0:00   5   5  13  38.5%   5   4   0   4   0   0      -']) },
      ],
      footer: { text: 'Game ID 20261207-042610-fc2824' },
    };
    const r = await league.ingestResult(parseResultEmbed(embed));
    assert.equal(r.away, 'KYO');
    assert.equal(r.home, 'EDM');
    const fz = await db('stat_lines').where({ player_name: 'firezoom3' }).first();
    assert.equal(fz.pts, 8);
    assert.ok(await db('stat_lines').where({ player_name: 'HonorableMatthew9000', pos: 'GK' }).first());
    assert.equal((await db('teams').count({ c: '*' }).first()).c * 1, 2); // no new team made
  } finally {
    await db.destroy();
  }
});

test('players are keyed by Roblox ID: an old username is saved under the current name', async () => {
  const db = await freshDb();
  try {
    let calls = 0;
    const fakeFetch = async (_url, init) => {
      calls++;
      const { usernames } = JSON.parse(init.body);
      const known = { quaint_rt: { id: 26400141, name: 'GoatedErik' }, newkid99: { id: 555, name: 'NewKid99' } };
      return { ok: true, json: async () => ({ data: usernames.filter((u) => known[u.toLowerCase()]).map((u) => ({ requestedUsername: u, ...known[u.toLowerCase()] })) }) };
    };
    const { createNameResolver } = await import('../src/roblox.js');
    const league = createLeague(db, { resolveNames: createNameResolver(db, { fetchImpl: fakeFetch }) });
    await db('league_archive').insert({ key: 'league', json: JSON.stringify({ league: { currentSeason: 0 }, avatars: { GoatedErik: { id: 26400141 } }, aka: {} }), updated_at: 1 });
    await league.startSeason({ number: 0, name: 'FBL Test Season 0', test: true });
    for (const [code, name] of [['TOR', 'Toronto Wizards'], ['PHI', 'Philadelphia Phantoms']]) {
      await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true });
    }
    const table = (rows) => '```\n                  MIN PTS SHM SHA    SH% AST  TO TKE INT  SV  GA    SV%\n' + rows.join('\n') + '\n```';
    const post = (gid) => ({
      description: 'League game - Season Test Season\nFinal: Philadelphia Phantoms 7 - 13 Toronto Wizards\nToronto Wizards win',
      fields: [
        { name: 'MVP', value: 'quaint_rt\n6 PTS' },
        { name: 'Philadelphia Phantoms', value: table(['newkid99        19:52   7   7  19  36.8%   0   6   0   7   0   0      -']) },
        { name: 'Toronto Wizards', value: table(['quaint_rt       19:53  13  13  20    65%   3   1   2   5   0   0      -']) },
      ],
      footer: { text: `Game ID ${gid}` },
    });
    await league.ingestResult(parseResultEmbed(post('g-1')));
    await league.ingestResult(parseResultEmbed(post('g-2')));
    assert.equal(calls, 1); // second post answered from the cache
    const erik = await db('stat_lines').where({ game_id: 'g-1', team: 'TOR' }).first();
    assert.equal(erik.player_name, 'GoatedErik');
    assert.equal(erik.as_name, 'quaint_rt');
    assert.equal(erik.roblox_user_id, '26400141');
    const kid = await db('stat_lines').where({ game_id: 'g-1', team: 'PHI' }).first();
    assert.equal(kid.player_name, 'newkid99'); // unknown player keeps the posted name
    const live = await league.publicLive();
    const row = live.games.find((g) => g.id === 'g-1').box.TOR[0];
    assert.equal(row.as, 'quaint_rt');
    assert.equal(row.id, 26400141);
    assert.match(live.stories.find((s) => s.game === 'g-1' || s.id === 'result-g-1').dek, /^MVP GoatedErik/);
  } finally {
    await db.destroy();
  }
});
