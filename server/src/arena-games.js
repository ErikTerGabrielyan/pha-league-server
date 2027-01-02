// Scheduled games in the league arena: what the arena loads in one tap, which Roblox server each game is played in,
// and delaying or postponing a game from inside it. Full contract: docs/ARENA-API.md.
import crypto from 'node:crypto';
import { LeagueError, notPlayedYet } from './league.js';
import { config } from './config.js';
import { alikePairs, jerseysFor } from './kits.js';

const MIN = 60_000;
const LATE_MS = 6 * 3600_000; // a game this long after its time, with no result, leaves the arena's list
const AHEAD_MS = 14 * 24 * 3600_000;
const LIST_MAX = 20;
export const OPEN_MINUTES = 60;
export const DELAYS = [5, 10, 15, 30];
const KEY = 'arena_games';

const isId = (v) => /^[1-9]\d{0,19}$/.test(String(v ?? ''));
const plain = (v) => String(v).trim().toLowerCase();

/** Minutes before game time that Join opens, as staff set it with /schedule join-opens. */
export async function openMinutes(settings) {
  const n = Number((await settings.get(KEY))?.openMinutes ?? OPEN_MINUTES);
  return Number.isFinite(n) && n >= 0 ? n : OPEN_MINUTES;
}
export const setOpenMinutes = async (settings, minutes) => settings.set(KEY, { ...(await settings.get(KEY)), openMinutes: minutes });

export function createArenaGames({ db, league, office, settings, now = () => Date.now(), aliases = config.teamAliases ?? {} }) {
  async function seasonNow() {
    const { number } = await league.currentSeason();
    const row = await db('seasons').where({ number }).first();
    const test = !!row?.is_test;
    const name = row?.name ?? `Season ${number}`;
    // What the arena files results under: its own "Test Season", or this season's name, which league.ingestResult knows
    // again. Not the number: "Season 1" can be number 31. The arena keeps its seasons in a list with commas.
    return { number, name, test, label: test ? 'Test Season' : name.replace(/,/g, ' ') };
  }

  /** Every name the arena may know a team by: today's, the ones before a rename, and the known misspellings. */
  async function teamsByCode(codes) {
    const rows = await db('teams').whereIn('code', codes);
    const olds = await db('team_names').whereIn('code', codes);
    return Object.fromEntries(
      rows.map((t) => [
        t.code,
        {
          code: t.code,
          name: t.name,
          names: [...new Set([plain(t.name), ...olds.filter((o) => o.code === t.code).map((o) => o.name_key), ...Object.keys(aliases).filter((a) => aliases[a] === t.code)])],
          ownerId: t.owner_roblox_id ?? null,
        },
      ])
    );
  }
  const side = (t, code) => ({ code, name: t?.name ?? code, names: t?.names ?? [plain(code)] });

  /** Who belongs to a team. rank decides who runs it in the arena: 1 owner, 2 head coach, 3 assistant coach, 4 player. */
  async function people(team, code, season) {
    const RANK = { OWN: 1, HC: 2, AHC: 3 };
    const out = (await db('roster').where({ season, team: code }).whereNull('left_at').orderBy('id')).map((r) => ({
      id: r.roblox_user_id ? String(r.roblox_user_id) : null,
      name: r.player_name,
      rank: RANK[r.role] ?? 4,
      alts: [],
    }));
    if (team?.ownerId) {
      const own = out.find((p) => p.id === String(team.ownerId));
      if (own) own.rank = 1;
      else out.push({ id: String(team.ownerId), name: await office.nameOf(team.ownerId), rank: 1, alts: [] });
    }
    // A linked alt counts as its main account.
    const ids = out.map((p) => p.id).filter(Boolean);
    const mains = await db('account_links').whereIn('roblox_user_id', ids).where({ link_type: 'main' });
    const alts = await db('account_links').whereIn('discord_user_id', mains.map((m) => m.discord_user_id)).where({ link_type: 'alt' });
    for (const a of alts) {
      const main = mains.find((m) => m.discord_user_id === a.discord_user_id);
      out.find((p) => p.id === main.roblox_user_id)?.alts.push(String(a.roblox_user_id));
    }
    return out.sort((a, b) => a.rank - b.rank);
  }

  const row = (g, teams, minutes) => ({
    id: g.id,
    at: Number(g.starts_at),
    opensAt: Number(g.starts_at) - minutes * MIN,
    week: g.week ?? null,
    status: g.status,
    primetime: !!g.primetime,
    jerseys: jerseysFor(g),
    alike: alikePairs(g.home, g.away),
    home: side(teams[g.home], g.home),
    away: side(teams[g.away], g.away),
  });

  /** The games the arena's Schedule tab offers, soonest first. */
  async function list() {
    const season = await seasonNow();
    const games = await db('games')
      .where({ season: season.number })
      .whereIn('status', ['scheduled', 'live'])
      .whereBetween('starts_at', [now() - LATE_MS, now() + AHEAD_MS])
      .where(notPlayedYet(db))
      .orderBy('starts_at')
      .orderBy('id')
      .limit(LIST_MAX);
    const teams = await teamsByCode([...new Set(games.flatMap((g) => [g.home, g.away]))]);
    const minutes = await openMinutes(settings);
    return { now: now(), season, openMinutes: minutes, games: games.map((g) => row(g, teams, minutes)) };
  }

  async function find(id) {
    const g = await db('games').where({ id: String(id ?? '') }).first();
    // A week that isn't released yet stays a secret.
    if (!g || g.status === 'planned') throw new LeagueError('no_game', "That game isn't on the schedule.");
    return g;
  }
  const isOver = async (g) => g.status === 'final' || !!(await db('games').where({ schedule_id: g.id }).first());

  /** One game with both teams' people, and the request to move it if one is waiting. */
  async function game(id) {
    const g = await find(id);
    const season = await seasonNow();
    const teams = await teamsByCode([g.home, g.away]);
    const out = row(g, teams, await openMinutes(settings));
    out.home.people = await people(teams[g.home], g.home, Number(g.season));
    out.away.people = await people(teams[g.away], g.away, Number(g.season));
    const o = await db('offers').where({ kind: 'move', game_id: g.id, status: 'pending' }).where('expires_at', '>=', now()).first();
    const p = o ? JSON.parse(o.payload || '{}') : null;
    return {
      now: now(),
      season,
      delays: DELAYS,
      game: { ...out, over: await isOver(g), move: o ? { id: String(o.id), by: o.from_team, to: o.to_team, at: p.at ?? null, postpone: !!p.postpone } : null },
    };
  }

  /**
   * The Roblox server a game is played in. Roblox starts it when the first person arrives with this ID, and starts a
   * new one under the same ID if it closed. Saved once, so two people pressing Join together get the same one.
   */
  async function serverFor(gameId, place) {
    const which = { game_id: gameId, place };
    await db('arena_servers').insert({ ...which, server_id: crypto.randomUUID(), created_at: now() }).onConflict(['game_id', 'place']).ignore();
    return (await db('arena_servers').where(which).first()).server_id;
  }

  /** Somebody wants to go to a game. Anyone may watch once it's open; staff may go in earlier. */
  async function enter({ gameId, place, staff = false }) {
    if (!isId(place)) throw new LeagueError('bad_request', 'place must be a Roblox place ID.');
    const g = await find(gameId);
    if (await isOver(g)) throw new LeagueError('game_final', 'That game is over.');
    if (g.status === 'postponed') throw new LeagueError('too_soon', "That game is postponed and doesn't have a new time yet.");
    const opensAt = Number(g.starts_at) - (await openMinutes(settings)) * MIN;
    if (!staff && g.status !== 'live' && now() < opensAt) {
      const left = Math.ceil((opensAt - now()) / MIN);
      const text = left < 60 ? `${left} minute${left === 1 ? '' : 's'}` : left < 48 * 60 ? `${Math.round(left / 60)} hour${Math.round(left / 60) === 1 ? '' : 's'}` : `${Math.round(left / 1440)} days`;
      throw new LeagueError('too_soon', `That game's arena opens in ${text}.`);
    }
    return { gameId: g.id, serverId: await serverFor(g.id, String(place)), opensAt };
  }

  /** A server asks which game it was started for. It goes by its own ID, never by anything a player brought along. */
  async function claim({ psid }) {
    const s = await db('arena_servers').where({ server_id: String(psid ?? '').slice(0, 64) }).first();
    if (!s) throw new LeagueError('no_game', "This server wasn't made for a scheduled game.");
    return game(s.game_id);
  }

  /**
   * Delay or postpone from inside the arena. It's the same request as in the hub and /gm move: one team asks, the other
   * accepts. League staff decide alone. Staff who run one of the two teams ask like everybody else, and can answer as staff.
   */
  async function time({ user, gameId, staff = false, action, minutes, offerId }) {
    if (!isId(user)) throw new LeagueError('bad_request', 'Missing user.');
    const g = await find(gameId);
    const person = { robloxUserId: String(user) };
    const theirs = (await office.teamsManagedBy(person)).filter((c) => c === g.home || c === g.away);
    const alone = staff && !theirs.length;
    const actor = { ...person, staff: alone };
    if (!alone && !theirs.length) throw new LeagueError('forbidden', "Only the two teams' owners and coaches, or league staff, can change the time.");
    if (await isOver(g)) throw new LeagueError('game_final', 'That game is over.');
    let message;
    if (action === 'delay') {
      if (!DELAYS.includes(Number(minutes))) throw new LeagueError('bad_request', `Pick ${DELAYS.join(', ')} minutes.`);
      if (g.status !== 'scheduled') throw new LeagueError('bad_request', "That game doesn't have a time to delay.");
      // A game already running late is delayed from now, to the whole minute.
      const at = Math.ceil(Math.max(Number(g.starts_at), now()) / MIN) * MIN + Number(minutes) * MIN;
      if (alone) {
        await office.rescheduleGame({ id: g.id, startsAt: at, actor });
        message = `The game is delayed ${minutes} minutes.`;
      } else {
        const open = await db('offers').where({ kind: 'move', game_id: g.id, status: 'pending' }).where('expires_at', '>=', now()).first();
        const asked = open && open.to_team === theirs[0] && JSON.parse(open.payload || '{}').at === at;
        if (asked) message = (await office.answerOffer({ id: open.id, accept: true, actor })).message; // both pressed the same delay
        else {
          await office.offerMove({ gameId: g.id, at, team: theirs[0], actor });
          message = `Asked the other team for ${minutes} more minutes.`;
        }
      }
    } else if (action === 'postpone') {
      if (alone) await office.postponeGame({ id: g.id, actor });
      else await office.offerMove({ gameId: g.id, postpone: true, team: theirs[0], actor });
      message = alone ? 'The game is postponed.' : 'Asked the other team to postpone.';
    } else if (['accept', 'decline', 'withdraw'].includes(action)) {
      const o = await db('offers').where({ id: Number(offerId) || 0, kind: 'move', game_id: g.id }).first();
      if (!o) throw new LeagueError('no_offer', 'That request is gone.');
      const as = { ...person, staff };
      if (action === 'withdraw') {
        await office.withdrawOffer({ id: o.id, actor: as });
        message = 'Request taken back.';
      } else message = (await office.answerOffer({ id: o.id, accept: action === 'accept', actor: as })).message;
    } else throw new LeagueError('bad_request', 'Unknown action.');
    return { ok: true, message, ...(await game(g.id)) };
  }

  return { openMinutes: () => openMinutes(settings), list, game, enter, claim, time };
}
