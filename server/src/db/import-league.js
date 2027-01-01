// Loads the website's league.json (seasons 1-30 from the spreadsheet) into the database.
// Used by scripts/import-league.js, and automatically on first start when the database has no teams yet.

import { deletedSeasons, liveWithout, withoutSeasons } from '../delete-season.js';

/** At every start: import when the database is new or the seed files have something it doesn't. */
export async function refreshFromSeed(db, data, { live = null, log = console.log } = {}) {
  const gone = Object.keys(await deletedSeasons(db));
  const games = liveWithout(live, gone, data.league?.currentSeason)?.games ?? [];
  const teams = await db('teams').count({ c: '*' }).first();
  const archive = await db('league_archive').where({ key: 'league' }).first();
  const liveKnown = !games.length || Number((await db('games').whereIn('id', games.map((g) => String(g.id))).count({ c: '*' }).first()).c) >= games.length;
  if (Number(teams?.c ?? 0) > 0 && archive?.json === JSON.stringify(withoutSeasons(data, gone)) && liveKnown) return false;
  await importLeague(db, data, { live, log });
  return true;
}

export async function importLeague(db, data, { force = false, log = console.log, live = null } = {}) {
  const now = Date.now();
  const gone = Object.keys(await deletedSeasons(db)); // a test season staff deleted stays deleted
  live = liveWithout(live, gone, data.league?.currentSeason);
  data = withoutSeasons(data, gone);
  const season = Number(data.league?.currentSeason ?? 30);
  const cap = Number(data.league?.starCap ?? 25);
  await db.transaction(async (trx) => {
    // Teams
    let teamCount = 0;
    // Only teams playing this season start out active; the rest stay in the history, and /team add <code> brings one back.
    const playing = new Set([...((data.seasons ?? []).find((s) => Number(s.n) === season)?.teams ?? []), ...Object.keys(data.rosters?.[season] ?? {})]);
    const ownerOf = {};
    for (const [code, list] of Object.entries(data.rosters?.[season] ?? {})) {
      const own = list.find((p) => p.role === 'OWN');
      const id = own && data.avatars?.[own.name.toLowerCase()]?.id;
      if (id) ownerOf[code] = String(id);
    }
    for (const [code, t] of Object.entries(data.teams ?? {})) {
      const row = {
        code,
        slug: code.toLowerCase(),
        name: t.name,
        abbreviation: code,
        city: t.city ?? null,
        nick: t.nick ?? null,
        primary_color: t.primary ?? null,
        secondary_color: t.secondary ?? null,
      };
      const existing = await trx('teams').where({ code }).first();
      // A team renamed or recoloured with /team edit or by its owner keeps that, unless --force.
      const edited = existing?.edited_at && !force;
      if (existing) {
        if (!edited) await trx('teams').where({ code }).update(row);
      }
      else await trx('teams').insert({ ...row, active: !t.hx && !t.folded && (playing.size === 0 || playing.has(code)), owner_roblox_id: ownerOf[code] ?? null });
      teamCount++;
    }
  
    // Seasons
    // A season started later with /new-season (like the test season) stays current, unless --force.
    const seedNumbers = new Set((data.seasons ?? []).map((x) => Number(x.n)));
    const cur = force ? null : await trx('seasons').where({ is_current: true }).first();
    const later = cur && !seedNumbers.has(Number(cur.number)) && Number(cur.number) !== season ? cur : null;
    if (!later) await trx('seasons').update({ is_current: false });
    for (const s of data.seasons ?? []) {
      const existing = await trx('seasons').where({ number: s.n }).first();
      const row = { number: s.n, name: s.name ?? `Season ${s.n}`, short: s.short ?? null, is_test: !!s.test, is_current: !later && s.n === season, team_star_cap: cap };
      // Keep a cap changed later with /cap or /new-season.
      if (existing) await trx('seasons').where({ number: s.n }).update({ ...row, team_star_cap: existing.team_star_cap ?? cap });
      else await trx('seasons').insert(row);
    }
    if (!(await trx('seasons').where({ number: season }).first())) {
      await trx('seasons').insert({ number: season, name: `Season ${season}`, is_current: !later, team_star_cap: cap });
    }
  
    // Roster for the current season
    const ids = {};
    for (const [k, v] of Object.entries(data.avatars ?? {})) if (v?.id) ids[k.toLowerCase()] = String(v.id);
    const already = await trx('roster').where({ season }).count({ c: '*' }).first();
    let rosterCount = 0;
    if (later) {
      log(`A later season is being played, so the rosters of season ${season} are left alone.`);
    } else if (Number(already?.c ?? 0) > 0 && !force) {
      log(`Season ${season} already has roster rows; skipping (use --force to replace them).`);
    } else {
      await trx('roster').where({ season }).del();
      for (const [team, players] of Object.entries(data.rosters?.[season] ?? {})) {
        for (const p of players) {
          await trx('roster').insert({
            season,
            team,
            player_name: p.name,
            player_key: p.name.toLowerCase(),
            roblox_user_id: ids[p.name.toLowerCase()] ?? null,
            stars: p.stars ?? null,
            role: p.role ?? 'P',
            joined_at: now,
          });
          rosterCount++;
        }
      }
    }
  
    // Past transactions (only ones from a previous import are replaced)
    let txCount = 0;
    const hadImport = await trx('transactions').where({ made_by: 'import' }).count({ c: '*' }).first();
    if (Number(hadImport?.c ?? 0) > 0 && !force) {
      log('Transactions were imported before; skipping (use --force to replace them).');
    } else {
      await trx('transactions').where({ made_by: 'import' }).del();
      const list = data.transactions ?? [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        await trx('transactions').insert({
          season: t.season ?? season,
          created_at: now - (list.length - i) * 1000, // keep the original order
          type: t.type,
          player: t.player,
          from_team: t.from ?? null,
          to_team: t.to ?? null,
          role: t.role ?? null,
          stars: t.stars ?? null,
          note: t.note ?? null,
          made_by: 'import',
        });
        txCount++;
      }
    }
  
    // Games and transactions of the current season from the website's live file (seed/live.json).
    // Games already saved (by the results reader, same Game ID) are left alone.
    let liveGames = 0;
    let liveTx = 0;
    if (live && Array.isArray(live.games)) {
      const idOf = (n) => { const a = data.avatars?.[n]; return a?.id ? String(a.id) : null; };
      const etMs = (date, time) => (date ? Date.parse(`${date}T${time ?? '12:00'}:00-05:00`) : now);
      for (const g of live.games) {
        if (!g?.id || (await trx('games').where({ id: String(g.id) }).first())) continue;
        const at = etMs(g.date, g.time);
        await trx('games').insert({
          id: String(g.id).slice(0, 32),
          season: Number(g.season ?? season),
          week: g.week ?? null,
          home: g.home,
          away: g.away,
          status: g.status ?? 'final',
          home_score: Number(g.score?.[g.home] ?? 0),
          away_score: Number(g.score?.[g.away] ?? 0),
          period: g.ot ? 3 : 2,
          clock: 0,
          venue: g.venue ?? null,
          starts_at: at,
          updated_at: now,
        });
        for (const [team, lines] of Object.entries(g.box ?? {})) {
          for (const l of lines) {
            const base = { game_id: String(g.id).slice(0, 32), team, player_name: String(l.name).slice(0, 40), roblox_user_id: l.id ? String(l.id) : idOf(l.name), as_name: l.as ? String(l.as).slice(0, 40) : null };
            const both = l.pos !== 'GK' && (l.sv > 0 || l.ga > 0); // played on the field and in goal: two lines, like ingestResult
            await trx('stat_lines').insert({
              ...base, pos: l.pos === 'GK' ? 'GK' : 'F', min: l.min ?? 0,
              pts: l.pts ?? 0, ast: l.ast ?? 0, sm: l.sm ?? 0, sa: l.sa ?? 0, tka: l.tka ?? 0, int: l.int ?? 0, to: l.to ?? 0, sv: both ? 0 : l.sv ?? 0, ga: both ? 0 : l.ga ?? 0,
            });
            if (both) await trx('stat_lines').insert({ ...base, pos: 'GK', min: 0, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: l.sv ?? 0, ga: l.ga ?? 0 });
          }
        }
        liveGames++;
      }
      const had = await trx('transactions').where({ made_by: 'import-live' }).count({ c: '*' }).first();
      if (Array.isArray(live.transactions) && (Number(had?.c ?? 0) === 0 || force)) {
        await trx('transactions').where({ made_by: 'import-live' }).del();
        // The live file lists newest first; store oldest first so the order survives.
        const list = [...live.transactions].reverse();
        for (let i = 0; i < list.length; i++) {
          const t = list[i];
          await trx('transactions').insert({
            season: Number(t.season ?? season),
            created_at: etMs(t.date, t.time) + i,
            type: t.type,
            player: t.player,
            from_team: t.from === 'FA' ? null : t.from ?? null,
            to_team: t.to === 'FA' ? null : t.to ?? null,
            role: t.role ?? null,
            stars: t.stars ?? null,
            note: t.note ?? null,
            made_by: 'import-live',
          });
          liveTx++;
        }
      }
    }

    // Full history for /public/league
    const json = JSON.stringify(data);
    const existing = await trx('league_archive').where({ key: 'league' }).first();
    if (existing) await trx('league_archive').where({ key: 'league' }).update({ json, updated_at: now });
    else await trx('league_archive').insert({ key: 'league', json, updated_at: now });
  
    log(`Imported ${teamCount} teams, ${rosterCount} roster spots for season ${season} (cap ${cap}★), ${txCount} transactions, ${liveGames} games and ${liveTx} transactions from the live file, and the season history.`);
  });
}
