// Deleting a finished test season for good: its games, stats, rosters, moves, offers, ratings, schedule and posts.
// Real seasons and the season being played are never deleted. Linked accounts, teams, signups, star votes, facilities
// and settings aren't part of a season, so they stay.
//
// seed/league.json and seed/live.json may still hold the season. What was deleted is remembered in bot_settings, and the
// importer leaves it out (withoutSeasons), so a restart can't bring it back. A restored backup has no such note, so
// there the season is back in full.
import { LeagueError } from './league.js';

const KEY = 'deleted_seasons'; // { "0": { name, at, until, games: [ids] } }

export async function deletedSeasons(db) {
  const row = await db('bot_settings').where({ key: KEY }).first();
  return row ? JSON.parse(row.value) : {};
}

/** league.json without these seasons. Players who only played in them go too. Returns data itself when there's nothing to do. */
export function withoutSeasons(data, numbers) {
  const gone = new Set(numbers.map(Number));
  if (!data || !gone.size) return data;
  const keep = (list, k) => (Array.isArray(list) ? list.filter((x) => !(x?.[k] !== undefined && x[k] !== null && gone.has(Number(x[k])))) : list);
  const keyed = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !gone.has(Number(k)))) : o);
  const out = { ...data, seasons: keep(data.seasons, 'n') };
  for (const k of ['rosters', 'draft', 'awards', 'allstars', 'champRosters']) if (data[k]) out[k] = keyed(data[k]);
  for (const [k, by] of [['transactions', 'season'], ['champions', 's']]) if (data[k]) out[k] = keep(data[k], by);
  if (data.records) out.records = Object.fromEntries(Object.entries(data.records).map(([k, v]) => [k, keep(v, 's')]));
  const played = (p) => (p.f?.length ?? 0) + (p.gk?.length ?? 0);
  if (data.players) {
    out.players = data.players.flatMap((p) => {
      const left = { ...p, ...(p.f ? { f: keep(p.f, 's') } : {}), ...(p.gk ? { gk: keep(p.gk, 's') } : {}) };
      return played(p) && !played(left) ? [] : [left];
    });
  }
  if (gone.has(Number(data.league?.currentSeason))) {
    const last = Math.max(...(out.seasons ?? []).map((s) => Number(s.n)));
    out.league = { ...data.league, currentSeason: Number.isFinite(last) ? last : 30 };
  }
  return out;
}

/** live.json without these seasons. */
export function liveWithout(live, numbers, current) {
  const gone = new Set(numbers.map(Number));
  if (!live || !gone.size) return live;
  const stays = (x) => !gone.has(Number(x.season ?? current));
  return { ...live, games: (live.games ?? []).filter(stays), transactions: (live.transactions ?? []).filter(stays) };
}

/** Was this result part of a season that has been deleted? Its post may still be in Discord. */
export async function wasDeleted(db, { id, postedAt = null }) {
  return Object.values(await deletedSeasons(db)).some((d) => d.games.includes(id) || (postedAt && postedAt <= d.until));
}

// Everything that belongs to one season, most dependent first.
const gameIds = (q, season) => q('games').where({ season }).select('id');
const PARTS = [
  ['statLines', 'stat_lines', (q, t, s) => t.whereIn('game_id', gameIds(q, s))],
  ['stories', 'stories', (q, t, s) => t.whereIn('game_id', gameIds(q, s))],
  ['checkins', 'checkins', (q, t, s) => t.whereIn('game_id', gameIds(q, s))],
  ['reminders', 'reminder_posts', (q, t, s) => t.whereIn('game_id', gameIds(q, s))],
  ['interest', 'portal_interest', (q, t, s) => t.whereIn('post_id', q('portal_posts').where({ season: s }).select('id'))],
  ...Object.entries({ offers: 'offers', portal: 'portal_posts', block: 'trade_block', picks: 'draft_picks', ratings: 'ratings', freeAgents: 'free_agency_pool', waiverClaims: 'waiver_claims', transactions: 'transactions', roster: 'roster', games: 'games' })
    .map(([key, table]) => [key, table, (q, t, s) => t.where({ season: s })]),
];

export function createSeasonDelete({ db, league, backups, now = () => Date.now() }) {
  async function target(number, q = db) {
    const s = await q('seasons').where({ number }).first();
    if (!s) throw new LeagueError('no_season', `There's no season number ${number}.`);
    if (!s.is_test) throw new LeagueError('real_season', `${s.name} isn't a test season. Only test seasons can be deleted.`);
    if (s.is_current) throw new LeagueError('current_season', `${s.name} is the current season. Start the next one with \`/new-season\` first.`);
    return s;
  }
  /** The finished test seasons, newest first. */
  const choices = async () => (await db('seasons').where({ is_test: true, is_current: false }).orderBy('number', 'desc')).map((s) => ({ number: Number(s.number), name: s.name }));

  /** What would go, and the teams that still have an owner. Changes nothing. */
  async function preview(number) {
    const s = await target(number);
    const counts = {};
    for (const [key, table, of] of PARTS) counts[key] = Number((await of(db, db(table), number).count({ c: '*' }).first()).c);
    counts.players = Number((await db('roster').where({ season: number }).countDistinct({ c: 'player_key' }).first()).c);
    const owners = (await db('teams').whereNotNull('owner_roblox_id').where({ active: true }).orderBy('name')).map((t) => t.name);
    return { number, name: s.name, counts, owners };
  }

  /** Save a checked copy of everything, then delete the season. Nothing is deleted if the copy can't be made. */
  async function remove(number, { actor = null } = {}) {
    await target(number);
    if (!backups?.enabled) throw new LeagueError('no_backup', "I can't save a copy of this database, so I won't delete anything from it.");
    const backup = backups.make('before-delete');
    const replays = await db.schema.hasTable('live_games');
    const play = await db.schema.hasTable('play_picks'); // pick'ems and fantasy, when they have ever been on
    const analytics = await db.schema.hasTable('analytics_games'); // when advanced stats have ever been on
    const counts = {};
    await db.transaction(async (trx) => {
      const s = await target(number, trx);
      if (analytics) await trx('analytics_games').whereIn('result_id', gameIds(trx, number)).del();
      const games = (await trx('games').where({ season: number })).map((g) => ({ id: g.id, at: g.status === 'final' ? Number(g.starts_at ?? 0) : 0 }));
      const until = Math.max(0, ...games.map((g) => g.at));
      const ids = new Set(games.map((g) => g.id));
      if (replays) {
        // Replays of its games, and of ones that were played back then but never got a result.
        counts.replays = await trx('live_games').whereIn('result_id', gameIds(trx, number)).orWhere((q) => q.whereNull('result_id').where('updated_at', '<=', until)).del();
      }
      for (const p of await trx('media_posts').whereIn('kind', ['recap', 'preview']).select('kind', 'ref')) {
        if (ids.has(p.ref) || ids.has(p.ref.replace(/@[^@]*$/, ''))) await trx('media_posts').where({ kind: p.kind, ref: p.ref }).del();
      }
      for (const [key, table, of] of PARTS) counts[key] = await of(trx, trx(table), number).del();
      if (play) {
        const leagues = trx('play_leagues').where({ season: number }).select('id');
        for (const t of ['play_roster', 'play_lineups', 'play_trades', 'play_managers']) await trx(t).whereIn('league_id', leagues.clone()).del();
        for (const t of ['play_leagues', 'play_picks']) await trx(t).where({ season: number }).del();
      }
      await trx('seasons').where({ number }).del();

      await trx('bot_settings').where({ key: `schedule_made:${number}` }).del();
      await trx('bot_settings').where({ key: `free_agency:${number}` }).del();
      const draft = await trx('bot_settings').where({ key: 'schedule_draft' }).first();
      if (draft && JSON.parse(draft.value)?.season?.number === number) await trx('bot_settings').where({ key: 'schedule_draft' }).del();

      const row = await trx('league_archive').where({ key: 'league' }).first();
      if (row) await trx('league_archive').where({ key: 'league' }).update({ json: JSON.stringify(withoutSeasons(JSON.parse(row.json), [number])), updated_at: now() });
      const before = await deletedSeasons(trx);
      const was = before[number];
      const note = { ...before, [number]: { name: s.name, at: now(), until: Math.max(until, was?.until ?? 0), games: [...new Set([...(was?.games ?? []), ...ids])] } };
      await trx('bot_settings').insert({ key: KEY, value: JSON.stringify(note), updated_at: now() }).onConflict('key').merge();
      await trx('audit_log').insert({ action: 'season_deleted', actor, details: JSON.stringify({ number, name: s.name, counts, backup: backup.name }), created_at: now() });
    });
    return { number, counts, backup, current: await league.currentSeason() };
  }

  return { choices, preview, remove };
}
