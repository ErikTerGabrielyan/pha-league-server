// GET /public/board: what a game's main menu shows. Coming games, and the arenas that are open right now with the game each one hosts.
// It needs no key, so a place without the league key can read it. That's why there are no player names in it: only what any visitor may see.
// Full contract: docs/VENUES-API.md.
import { notPlayedYet } from './league.js';
import { createSettings } from './settings.js';
import { robloxLogo } from './default-logos.js';

const KEEP_MS = 5_000; // every menu reads the same copy
const LATE_MS = 3 * 3600_000; // a game that should have started stays on the list this long
const NEAR_MS = 12 * 3600_000; // without an ID, an arena with the right two teams only counts for a game this close
const GAMES_MAX = 20;
const OPEN_MINUTES = 60; // how long before tip-off a game's server lets people in, until staff change it (the "arena_games" setting, read by arena-games.js too)

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

export function createBoard({ db, league, venues, signups, weeks, settings = createSettings(db), now = () => Date.now() }) {
  let copy = null; // { at, data: Promise }

  async function build() {
    const row = await db('seasons').where({ is_current: true }).first();
    const { number: season } = await league.currentSeason();
    // Test seasons are for nobody, the same rule as in the hub: visitors see that a season is coming, and arenas to play in.
    const testing = !row || !!row.is_test;
    const teams = Object.fromEntries((await db('teams')).map((t) => [t.code, { id: t.code, name: t.name, short: t.nick ?? t.code, color: t.primary_color ?? null, color2: t.secondary_color ?? null, logo: robloxLogo(t) }]));
    const arenas = venues.arenas();
    const found = testing
      ? []
      : await db('games')
          .where({ season })
          .whereIn('status', ['scheduled', 'live'])
          .where((q) => q.where('status', 'live').orWhere('starts_at', '>', now() - LATE_MS))
          .where(notPlayedYet(db))
          .orderBy('starts_at')
          .orderBy('id');

    // Which arena hosts which game: the ID it reports, or else the same two teams at about the right time. One arena, one game.
    const host = new Map(); // game id -> arena
    const taken = new Set();
    const give = (g, a) => {
      if (!a) return;
      host.set(g.id, a);
      taken.add(a.job);
    };
    const official = arenas.filter((a) => a.game && !a.game.scrimmage);
    for (const g of found) give(g, official.find((a) => !taken.has(a.job) && a.game.scheduleId === String(g.id)));
    for (const g of found) {
      if (host.has(g.id) || Math.abs(Number(g.starts_at) - now()) > NEAR_MS) continue;
      const pair = [teams[g.home]?.name, teams[g.away]?.name];
      give(g, official.find((a) => !taken.has(a.job) && !a.game.scheduleId && ((same(a.game.home, pair[0]) && same(a.game.away, pair[1])) || (same(a.game.home, pair[1]) && same(a.game.away, pair[0])))));
    }
    // An arena that crashed mid-game leaves its game "live" for good: without an arena it only stays while something still updates it.
    const rows = found.filter((g) => g.status !== 'live' || host.has(g.id) || Number(g.updated_at) > now() - LATE_MS).slice(0, GAMES_MAX);
    const minutes = Number((await settings.get('arena_games'))?.openMinutes ?? OPEN_MINUTES);
    const opensMs = (Number.isFinite(minutes) ? minutes : OPEN_MINUTES) * 60_000;
    const next = testing ? null : (await weeks.hidden()).find((w) => w.at);

    return {
      now: now(),
      season: testing ? { name: (await signups.round()).season, started: false } : { name: row.name ?? `Season ${season}`, started: true },
      games: rows.map((g) => {
        const a = host.get(g.id);
        const turned = a && same(a.game.home, teams[g.away]?.name) && !same(a.game.home, teams[g.home]?.name); // the arena has them on the other sides
        const live = !!a?.game.live;
        return {
          id: String(g.id),
          at: g.starts_at === null ? null : Number(g.starts_at),
          week: g.week ?? null,
          home: teams[g.home] ?? { id: g.home, name: g.home, short: g.home, color: null, color2: null, logo: null },
          away: teams[g.away] ?? { id: g.away, name: g.away, short: g.away, color: null, color2: null, logo: null },
          live,
          homeScore: live ? (turned ? a.game.awayScore : a.game.homeScore) : null,
          awayScore: live ? (turned ? a.game.homeScore : a.game.awayScore) : null,
          clock: live ? a.game.clock : '',
          opensAt: g.starts_at === null ? null : Number(g.starts_at) - opensMs,
          arena: a ? { job: a.game.reserved ? null : a.job, online: a.people.length, max: a.max } : null,
        };
      }),
      nextRelease: next ? { week: next.week, at: next.at } : null,
      arenas: arenas.map((a) => ({
        job: a.game?.reserved ? null : a.job,
        place: a.place,
        online: a.people.length,
        max: a.max,
        gameId: rows.find((g) => host.get(g.id) === a)?.id ?? null,
        // A test season's teams stay out of it
        game: testing || !a.game ? null : { live: a.game.live, scrimmage: a.game.scrimmage, home: a.game.home, away: a.game.away, homeScore: a.game.homeScore, awayScore: a.game.awayScore, clock: a.game.clock },
      })),
    };
  }

  return function board() {
    if (copy && now() - copy.at < KEEP_MS) return copy.data;
    const mine = { at: now(), data: build() };
    copy = mine;
    mine.data.catch(() => { if (copy === mine) copy = null; }); // a failure isn't kept
    return mine.data;
  };
}
