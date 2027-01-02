import { config } from './config.js';
import { wasDeleted } from './delete-season.js';
import { jerseysFor } from './kits.js';
import { mergeAccounts } from './merge-accounts.js';
import { createNameResolver } from './roblox.js';
import { applyStars } from './star-votes.js';
// League office logic: rosters, the star cap, signings, releases and trades, and the data the website reads.
// Used by the Discord bot (/sign, /release, /trade, /roster), the game API and the public website feeds.

export class LeagueError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const n = (v) => (v === null || v === undefined ? v : Number(v));
const keyOf = (name) => String(name ?? '').trim().toLowerCase();
import { gamePer, rowPer, totalPer, value as perValue } from './per.js';
import { robloxLogo } from './default-logos.js';
// PER's own totals skip a game with 0 minutes in it (src/per.js); the normal totals still count it.
const addPer = (e, vk, mk, ls) => {
  const min = ls.reduce((a, l) => a + Number(l.min || 0), 0);
  e[vk] = round1(n0(e[vk]) + (min > 0 ? ls.reduce((a, l) => a + perValue(l), 0) : 0));
  e[mk] = round1(n0(e[mk]) + (min > 0 ? min : 0));
};
const n0 = (x) => Number(x) || 0;
const sumLines = (ls) => Object.fromEntries(['min', 'pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga'].map((k) => [k, ls.reduce((a, l) => a + n0(l[k]), 0)]));
const STAT_COLS = ['pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga'];
const ROLES = ['P', 'HC', 'AHC'];

// Dates on the website are shown in league time (Eastern).
const LEAGUE_TZ = 'America/New_York';
function leagueDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: LEAGUE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
function leagueTime(ms) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: LEAGUE_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
}
const round1 = (x) => Math.round(x * 10) / 10;

/** Who won a final: 'home', 'away' or null for a tie. A forfeit can go against the score. */
export function winnerOf(g) {
  if (g.decided) return g.decided === g.home ? 'home' : g.decided === g.away ? 'away' : null;
  const h = Number(g.home_score), a = Number(g.away_score);
  return h > a ? 'home' : a > h ? 'away' : null;
}

/** Wins and losses from a season's finished games: { [team]: { wins, losses } }. */
export async function teamRecords(db, season) {
  const rows = await db('games').where({ season, status: 'final' });
  const rec = {};
  const add = (code, w) => {
    rec[code] ??= { wins: 0, losses: 0 };
    rec[code][w ? 'wins' : 'losses']++;
  };
  for (const g of rows) {
    const won = winnerOf(g);
    if (!won) continue;
    const homeWon = won === 'home';
    add(g.home, homeWon);
    add(g.away, !homeWon);
  }
  return rec;
}

// A result is stamped when it's posted, at the end of the game. Two teams often play a few games in one night.
const PLAYED_UP_TO_MS = 5 * 3600_000; // after the scheduled start
const EARLY_MS = 3600_000;

/**
 * The /schedule entry a result was played for, or null: same two teams (either one at home), around that time.
 * An entry nobody has played yet comes first, so two entries on one night each get their game.
 * A week that isn't released yet counts too: playing one of its games early settles it.
 * Null for a result sent under the entry's own ID: that row is the game, and pointing at itself would hide it.
 */
export async function scheduleEntryFor(db, { id, season, home, away, at }) {
  const rows = await db('games')
    .where({ season })
    .whereIn('status', ['scheduled', 'planned'])
    .whereIn('home', [home, away])
    .whereIn('away', [home, away])
    .whereBetween('starts_at', [at - PLAYED_UP_TO_MS, at + EARLY_MS])
    .orderBy('starts_at');
  if (!rows.length) {
    // The two teams played a postponed game without setting its new time first. A result from before it was
    // postponed (updated_at) is another game, also when that result is read again.
    const late = await db('games').where({ season, status: 'postponed' }).where('updated_at', '<=', at).whereIn('home', [home, away]).whereIn('away', [home, away]).where(notPlayedYet(db)).orderBy('starts_at').first();
    return late && late.id !== id ? late.id : null;
  }
  if (rows.some((r) => r.id === id)) return null;
  const played = new Set((await db('games').whereIn('schedule_id', rows.map((r) => r.id)).select('schedule_id')).map((r) => r.schedule_id));
  return (rows.find((r) => !played.has(r.id)) ?? rows.at(-1)).id;
}

/**
 * A game not played yet is 'scheduled' (everyone sees it), 'planned' (built, but its week isn't released, so only
 * staff see it) or 'postponed' (waiting for a new time; starts_at is the old one). Anything public reads 'scheduled'.
 */
export const TO_PLAY = ['scheduled', 'planned', 'postponed'];

/** Leaves out /schedule entries that already have a result. */
export const notPlayedYet = (db) => (q) => q.whereNotIn('id', db('games').whereNotNull('schedule_id').select('schedule_id'));

/** primetime and jerseys of a game, or of a result and the schedule entry it was played for. */
const kitOut = (g, entry) => {
  const same = !entry || entry.home === g.home;
  const j = jerseysFor(entry ?? g);
  return { primetime: !!(entry ?? g).primetime, jerseys: same ? j : { home: j.away, away: j.home } };
};

export function createLeague(db, opts = {}) {
  const now = opts.now ?? (() => Date.now());
  // Tests pass their own; null turns the Roblox lookup off.
  const resolveNames = opts.resolveNames !== undefined ? opts.resolveNames : process.env.ROBLOX_LOOKUP === 'off' ? null : createNameResolver(db);

  /**
   * One name per account. Order: the website's aka list (old name -> display name), then the Roblox user ID
   * (matched to a known player by the archive's avatars, rosters or earlier games), then the name as posted.
   */
  async function identify(names, knownIds = new Map()) {
    const archiveRow = await db('league_archive').where({ key: 'league' }).first();
    const archive = archiveRow ? JSON.parse(archiveRow.json) : {};
    const akaOf = new Map();
    for (const [display, olds] of Object.entries(archive.aka ?? {})) {
      akaOf.set(display.toLowerCase(), display);
      for (const o of olds ?? []) akaOf.set(String(o).toLowerCase(), display);
    }
    const byId = new Map();
    for (const [display, a] of Object.entries(archive.avatars ?? {})) if (a?.id) byId.set(String(a.id), a.name ?? display); // the keys are lowercase
    let ids = new Map();
    if (resolveNames) {
      try {
        const unknown = names.filter((n) => !knownIds.has(n.toLowerCase()));
        if (unknown.length) ids = new Map(await resolveNames(unknown));
      } catch {
        ids = new Map();
      }
    }
    for (const [k, id] of knownIds) ids.set(k, { id: String(id) });
    const out = new Map();
    for (const n of names) {
      const hit = ids.get(n.toLowerCase()) ?? null;
      const id = hit?.id ?? null;
      let display = akaOf.get(n.toLowerCase()) ?? null;
      if (!display && id) {
        display = byId.get(id) ?? null;
        if (!display) {
          const prior =
            (await db('roster').where({ roblox_user_id: id }).orderBy('joined_at', 'desc').first())?.player_name ??
            (await db('stat_lines').where({ roblox_user_id: id }).orderBy('id', 'desc').first())?.player_name ??
            null;
          display = prior;
        }
      }
      out.set(n, { id, name: display ?? n });
    }
    return out;
  }

  // ---------------------------------------------------------------- seasons and teams
  async function currentSeason(trx = db) {
    const row = await trx('seasons').where({ is_current: true }).orderBy('number', 'desc').first();
    if (row) return { number: Number(row.number), cap: Number(row.team_star_cap ?? 25) };
    return { number: 30, cap: 25 };
  }

  async function seedSeason() {
    const row = await db('league_archive').where({ key: 'league' }).first();
    const n = row ? Number(JSON.parse(row.json).league?.currentSeason) : NaN;
    return Number.isFinite(n) ? n : 30;
  }

  /** The next unused season number (default for /new-season). */
  async function nextSeasonNumber() {
    const top = await db('seasons').max({ n: 'number' }).first();
    return Math.max(Number(top?.n ?? 0), await seedSeason()) + 1;
  }

  /** Is this number already a season: one started here, one in the seeded history, or one with games? */
  async function seasonUsed(n, trx) {
    if (await trx('seasons').where({ number: n }).first()) return true;
    if (await trx('games').where({ season: n }).first()) return true;
    const row = await trx('league_archive').where({ key: 'league' }).first();
    return (row ? JSON.parse(row.json).seasons ?? [] : []).some((s) => Number(s.n) === n);
  }

  /**
   * Staff: start a season (e.g. the test season) and make it the one the website shows. A number that is already a
   * season is refused, or new games would mix into its stats. Only a test season can be started again, as a test.
   * clearOwners takes every team's owner away and withdraws the contract and trade offers still open, because owners
   * belong to the team and would carry over.
   */
  async function startSeason({ name, number, cap, copyRostersFrom, short, test, clearOwners = false } = {}) {
    const cur = await currentSeason();
    const n = Number(number ?? (await nextSeasonNumber()));
    if (!Number.isInteger(n) || n < 0) throw new LeagueError('bad_season', 'Season number must be a whole number.');
    const label = String(name ?? '').trim() || `Season ${n}`;
    const starCap = Number(cap ?? cur.cap);
    let copied = 0;
    let owners = [];
    let offers = 0;
    const roster = await db('roster').where({ season: cur.number }).whereNull('left_at').select('roblox_user_id', 'player_name');
    await db.transaction(async (trx) => {
      const existing = await trx('seasons').where({ number: n }).first();
      if (!(existing?.is_test && test) && (await seasonUsed(n, trx))) {
        throw new LeagueError('season_exists', `Season number ${n} is already in the league's history, and new games would mix into its stats. Leave the number empty to use the next free one. The name can still be anything you like.`);
      }
      owners = (await trx('teams').whereNotNull('owner_roblox_id').orderBy('name')).map((t) => ({ team: t.code, name: t.name, id: String(t.owner_roblox_id) }));
      if (clearOwners) {
        await trx('teams').whereNotNull('owner_roblox_id').update({ owner_roblox_id: null });
        offers = await trx('offers').where({ status: 'pending' }).whereIn('kind', ['sign', 'trade']).update({ status: 'withdrawn', responded_at: now() });
      }
      await trx('seasons').update({ is_current: false });
      const row = { number: n, name: label, is_current: true, team_star_cap: starCap };
      if (short !== undefined) row.short = short || null;
      if (test !== undefined) row.is_test = !!test;
      if (existing) await trx('seasons').where({ number: n }).update(row);
      else await trx('seasons').insert(row);
      if (copyRostersFrom != null && Number(copyRostersFrom) !== n) {
        const has = await trx('roster').where({ season: n }).whereNull('left_at').count({ c: '*' }).first();
        if (Number(has?.c ?? 0) === 0) {
          const from = await trx('roster').where({ season: Number(copyRostersFrom) }).whereNull('left_at');
          for (const r of from) {
            const { id, ...rest } = r;
            if (clearOwners && rest.role === 'OWN') rest.role = 'P';
            await trx('roster').insert({ ...rest, season: n, joined_at: now() });
            copied++;
          }
        }
      }
    });
    // Ratings the board voted on before this season started.
    const rated = test ? 0 : await applyStars(db, { number: n, name: label }, { onlyNew: true });
    return { number: n, name: label, cap: starCap, copied, rated, previous: cur.number, test: !!test, owners, ownersCleared: !!clearOwners, offersWithdrawn: offers, roster: roster.map((r) => ({ robloxUserId: r.roblox_user_id, name: r.player_name })) };
  }

  async function listTeams(trx = db, { all = false } = {}) {
    const rows = await trx('teams').where(all ? {} : { active: true }).whereNotNull('code').orderBy('name');
    return rows.map((t) => ({
      code: t.code,
      name: t.name,
      city: t.city,
      nick: t.nick,
      primary: t.primary_color,
      secondary: t.secondary_color,
      logo: robloxLogo(t), // Roblox image ID, or null
      picture: t.logo_picture_id ?? null, // the logo its owner picked (team-logos.js), once approved
      discordRoleId: t.discord_role_id,
    }));
  }

  async function getTeam(code, trx = db) {
    const c = String(code ?? '').trim().toUpperCase();
    const all = await listTeams(trx);
    const t = all.find((x) => x.code === c) ?? all.find((x) => x.name.toLowerCase() === String(code ?? '').trim().toLowerCase());
    if (!t) throw new LeagueError('no_team', `There's no team called "${code}".`);
    return t;
  }

  // ---------------------------------------------------------------- rosters
  async function activeRoster(season, team) {
    const q = db('roster').where({ season }).whereNull('left_at');
    if (team) q.where({ team });
    const rows = await q.orderByRaw("case role when 'OWN' then 0 when 'HC' then 1 when 'AHC' then 2 else 3 end").orderBy('stars', 'desc');
    return rows.map((r) => ({
      id: r.id,
      team: r.team,
      name: r.player_name,
      robloxUserId: r.roblox_user_id,
      stars: r.stars === null ? null : Number(r.stars),
      role: r.role,
      joinedAt: n(r.joined_at),
    }));
  }

  async function findActive(season, playerName) {
    const row = await db('roster').where({ season, player_key: keyOf(playerName) }).whereNull('left_at').first();
    return row ?? null;
  }

  /** The active team a linked player is on this season, or null. */
  async function teamOf({ robloxUserId, robloxUsername }) {
    const { number: season } = await currentSeason();
    const spot =
      (await db('roster').where({ season, roblox_user_id: String(robloxUserId) }).whereNull('left_at').first()) ??
      (await db('roster').where({ season, player_key: keyOf(robloxUsername) }).whereNull('roblox_user_id').whereNull('left_at').first());
    return spot ? getTeam(spot.team) : null;
  }

  /** Every team somebody is on or owns now. */
  async function teamsOf(link) {
    const on = await teamOf(link);
    const owned = await db('teams').where({ owner_roblox_id: String(link.robloxUserId), active: true }).select('code');
    const codes = new Set([on?.code, ...owned.map((t) => t.code)].filter(Boolean));
    return (await listTeams()).filter((t) => codes.has(t.code));
  }

  async function lastStars(season, playerName, trx = db) {
    const rated = await trx('ratings').where({ season, player_key: keyOf(playerName) }).first();
    if (rated) return Number(rated.stars);
    const row = await trx('roster').where({ season, player_key: keyOf(playerName) }).whereNotNull('stars').orderBy('joined_at', 'desc').first();
    return row ? Number(row.stars) : null;
  }

  /** lastStars for many names at once: name -> stars or null. Two lookups, however many people are asked about. */
  async function lastStarsOf(season) {
    const by = new Map();
    for (const row of await db('roster').where({ season }).whereNotNull('stars').orderBy('joined_at')) by.set(row.player_key, Number(row.stars));
    for (const row of await db('ratings').where({ season })) by.set(row.player_key, Number(row.stars));
    return (name) => by.get(keyOf(name)) ?? null;
  }

  async function capUsed(season, team, trx = db) {
    const row = await trx('roster').where({ season, team }).whereNull('left_at').sum({ s: 'stars' }).first();
    return Number(row?.s ?? 0);
  }

  async function teamSummary(code) {
    const team = await getTeam(code);
    const { number: season, cap } = await currentSeason();
    const roster = await activeRoster(season, team.code);
    const used = roster.reduce((a, r) => a + (r.stars ?? 0), 0);
    return { team, season, cap, used, roster };
  }

  function validStars(stars) {
    if (stars === null || stars === undefined) return null;
    const s = Number(stars);
    if (!Number.isFinite(s) || s < 0 || s > 5 || Math.round(s * 2) !== s * 2) {
      throw new LeagueError('bad_stars', 'Star ratings go from 0 to 5 in half-star steps.');
    }
    return s;
  }

  async function logTransaction(trx, t) {
    const row = {
      season: t.season,
      created_at: now(),
      type: t.type,
      player: t.player,
      from_team: t.from ?? null,
      to_team: t.to ?? null,
      role: t.role ?? null,
      stars: t.stars ?? null,
      note: t.note ?? null,
      made_by: t.by ?? null,
    };
    const [id] = await trx('transactions').insert(row).returning('id');
    return { id: typeof id === 'object' ? id.id : id, ...row };
  }

  /** Sign a free agent (or hire a coach) onto a team. */
  async function sign({ player, robloxUserId = null, team, stars, role = 'P', by, override = false, draft = null, allowUnrated = false, waivers = false, release: letGo = [] }) {
    if (!player || !/^[A-Za-z0-9_]{3,20}$/.test(player)) throw new LeagueError('bad_player', 'Give a valid Roblox username.');
    role = String(role || 'P').toUpperCase();
    if (!ROLES.includes(role)) throw new LeagueError('bad_role', 'Role must be P (player), HC or AHC.');
    const t = await getTeam(team);
    const { number: season, cap } = await currentSeason();

    // Somebody staff signed up without a Discord link is known by their signup.
    if (!robloxUserId) robloxUserId = (await db('signups').whereRaw('lower(player_name) = ?', [keyOf(player)]).orderBy('updated_at', 'desc').first())?.roblox_user_id ?? null;

    return db.transaction(async (trx) => {
      // By ID too: they may have changed their username since they signed.
      const existing = await trx('roster').where({ season }).whereNull('left_at').where((q) => (robloxUserId ? q.where({ player_key: keyOf(player) }).orWhere({ roblox_user_id: String(robloxUserId) }) : q.where({ player_key: keyOf(player) }))).first();
      if (existing) {
        throw new LeagueError('on_team', `${existing.player_name} is already on ${existing.team}. Release or trade them first.`);
      }
      let s = validStars(stars);
      if (s === null) s = await lastStars(season, player, trx);
      if (s === null && config.defaultStars) s = config.defaultStars;
      // A draft can't stop for a missing rating: the player joins unrated and staff can /rate them later.
      // The same goes for an accepted contract offer, so an owner's signing doesn't wait for staff.
      if (s === null && !draft && !allowUnrated) throw new LeagueError('need_stars', `Give ${player}'s star rating (stars option); they haven't been rated this season.`);

      // letGo: who the team releases to make room, by Roblox ID or name. Only as many as it takes, and only if this signing
      // goes through. Somebody who has left or owns the team by now is passed over, and the cap decides.
      let used = await capUsed(season, t.code, trx);
      const released = [];
      for (const who of letGo) {
        if (used + s <= cap || override) break;
        const spot = (await trx('roster').where({ season, team: t.code }).whereNull('left_at')).find((r) => String(r.roblox_user_id ?? '') === String(who) || r.player_key === keyOf(who));
        if (!spot || spot.role === 'OWN') continue;
        released.push(await releaseSpot(trx, season, spot, by));
        used = await capUsed(season, t.code, trx);
      }
      if (used + s > cap && !override) {
        throw new LeagueError('over_cap', `${t.name} would be at ${used + s}★, over the ${cap}★ cap (they're at ${used}★ now).`);
      }
      const [spot] = await trx('roster').insert({
        season,
        team: t.code,
        player_name: player,
        player_key: keyOf(player),
        roblox_user_id: robloxUserId ? String(robloxUserId) : null,
        stars: s,
        role,
        joined_at: now(),
      }).returning('id');
      // Every other offer to them is off, however they signed: an accepted offer, the draft or staff.
      if (robloxUserId) await trx('offers').where({ kind: 'sign', to_player: String(robloxUserId), status: 'pending' }).update({ status: 'void', why: `${player} is on the ${t.name} now.`, responded_at: now() });
      const type = draft ? 'DRAFT' : role === 'P' ? 'SIGN' : 'HIRE';
      const note = draft
        ? `Round ${draft.round}, pick ${draft.overall} · ${s === null ? 'not rated yet' : `${s}★`}${used + s > cap ? ' · cap override' : ''}`
        : role === 'P'
          ? `${waivers ? 'Claimed off waivers' : 'Signed from free agency'} · ${s === null ? 'not rated yet' : `${s}★`}${used + s > cap ? ' · cap override' : ''}`
          : `Hired as ${role === 'HC' ? 'head coach' : 'assistant coach'}${s === null ? '' : ` · ${s}★`}`;
      const tx = await logTransaction(trx, { season, type, player, to: t.code, role, stars: s, note, by });
      if (draft) {
        await trx('draft_picks').insert({
          season,
          overall: draft.overall,
          round: draft.round,
          team: t.code,
          player_name: player,
          player_key: keyOf(player),
          roblox_user_id: robloxUserId ? String(robloxUserId) : null,
          stars: s,
          roster_id: typeof spot === 'object' ? spot.id : spot,
          transaction_id: tx.id,
          made_by: by ?? null,
          created_at: now(),
        });
      }
      return { transaction: tx, team: t, stars: s, capUsed: used + s, cap, season, released };
    });
  }

  async function releaseSpot(trx, season, spot, by) {
    await trx('roster').where({ id: spot.id }).update({ left_at: now() });
    const type = ['HC', 'AHC'].includes(spot.role) ? 'FIRE' : 'RELEASE';
    const tx = await logTransaction(trx, {
      season,
      type,
      player: spot.player_name,
      from: spot.team,
      role: spot.role,
      stars: spot.stars === null ? null : Number(spot.stars),
      note: type === 'RELEASE' ? 'Released to free agency' : 'Relieved of coaching duties',
      by,
    });
    const team = await getTeam(spot.team, trx);
    return { transaction: tx, team, robloxUserId: spot.roblox_user_id, season };
  }

  /** Release a player (or let go of a coach) back to free agency. */
  async function release({ player, by }) {
    const { number: season } = await currentSeason();
    return db.transaction(async (trx) => {
      const spot = await trx('roster').where({ season, player_key: keyOf(player) }).whereNull('left_at').first();
      if (!spot) throw new LeagueError('not_on_team', `${player} isn't on a team this season.`);
      return releaseSpot(trx, season, spot, by);
    });
  }

  /**
   * Trade. Either a swap of two players on different teams, or one player moved to a team.
   * moves: [{ player, to }]. Both teams must be under the cap afterwards unless override.
   */
  async function trade({ moves, by, override = false }) {
    if (!Array.isArray(moves) || moves.length === 0) throw new LeagueError('bad_trade', 'Nothing to trade.');
    const { number: season, cap } = await currentSeason();
    return db.transaction(async (trx) => {
      const spots = [];
      for (const m of moves) {
        const spot = await trx('roster').where({ season, player_key: keyOf(m.player) }).whereNull('left_at').first();
        if (!spot) throw new LeagueError('not_on_team', `${m.player} isn't on a team this season.`);
        const to = await getTeam(m.to, trx);
        if (to.code === spot.team) throw new LeagueError('same_team', `${spot.player_name} is already on ${to.code}.`);
        spots.push({ spot, to });
      }
      // Cap after the trade, per team involved.
      const teams = new Set(spots.flatMap((x) => [x.spot.team, x.to.code]));
      const after = {};
      for (const code of teams) {
        let total = await capUsed(season, code, trx);
        for (const { spot, to } of spots) {
          const s = spot.stars === null ? 0 : Number(spot.stars);
          if (spot.team === code) total -= s;
          if (to.code === code) total += s;
        }
        after[code] = total;
        if (total > cap && !override) {
          throw new LeagueError('over_cap', `${code} would be at ${total}★ after this trade, over the ${cap}★ cap.`);
        }
      }
      const txs = [];
      // Group by direction so a 2-for-1 shows as one line per direction on the site.
      const groups = new Map();
      for (const { spot, to } of spots) {
        await trx('roster').where({ id: spot.id }).update({ left_at: now() });
        await trx('roster').insert({
          season,
          team: to.code,
          player_name: spot.player_name,
          player_key: spot.player_key,
          roblox_user_id: spot.roblox_user_id,
          stars: spot.stars,
          role: spot.role,
          joined_at: now(),
        });
        const k = `${spot.team}>${to.code}`;
        if (!groups.has(k)) groups.set(k, { from: spot.team, to: to.code, players: [] });
        groups.get(k).players.push(spot.player_name);
      }
      for (const g of groups.values()) {
        txs.push(await logTransaction(trx, { season, type: 'TRADE', player: g.players.join(', '), from: g.from, to: g.to, note: '', by }));
      }
      return { transactions: txs, capAfter: after, cap, season, moved: spots.map(({ spot, to }) => ({ player: spot.player_name, from: spot.team, to: to.code, robloxUserId: spot.roblox_user_id })) };
    });
  }

  // ---------------------------------------------------------------- games (sent by the arena)
  function gameRow(g) {
    return g && { ...g, season: Number(g.season), week: n(g.week), home_score: Number(g.home_score), away_score: Number(g.away_score), starts_at: n(g.starts_at) };
  }

  async function startGame({ id, season, week, home, away, venue, startsAt }) {
    const cur = await currentSeason();
    season = Number(season ?? cur.number);
    const h = await getTeam(home);
    const a = await getTeam(away);
    if (h.code === a.code) throw new LeagueError('bad_game', 'Home and away must be different teams.');
    const gameId = String(id ?? `S${season}${week ? `W${week}` : ''}-${h.code}-${a.code}-${now().toString(36)}`).slice(0, 32);
    const existing = await db('games').where({ id: gameId }).first();
    if (existing?.status === 'final') throw new LeagueError('game_final', 'That game is already final.');
    const row = {
      id: gameId,
      season,
      week: week ?? null,
      home: h.code,
      away: a.code,
      status: 'live',
      home_score: 0,
      away_score: 0,
      period: 1,
      clock: null,
      venue: venue ? String(venue).slice(0, 40) : null,
      starts_at: startsAt ? Number(startsAt) : now(),
      updated_at: now(),
    };
    if (existing) await db('games').where({ id: gameId }).update({ ...row, home_score: existing.home_score, away_score: existing.away_score });
    else await db('games').insert(row);
    return gameRow(await db('games').where({ id: gameId }).first());
  }

  async function updateLive(id, { homeScore, awayScore, period, clock }) {
    const g = await db('games').where({ id }).first();
    if (!g) throw new LeagueError('no_game', 'No game with that id.');
    if (g.status === 'final') throw new LeagueError('game_final', 'That game is already final.');
    await db('games').where({ id }).update({
      status: 'live',
      home_score: Number(homeScore ?? g.home_score),
      away_score: Number(awayScore ?? g.away_score),
      period: period ?? g.period,
      clock: clock ?? g.clock,
      updated_at: now(),
    });
    return gameRow(await db('games').where({ id }).first());
  }

  async function finishGame(id, { homeScore, awayScore, players }) {
    const g = await db('games').where({ id }).first();
    if (!g) throw new LeagueError('no_game', 'No game with that id.');
    if (!Array.isArray(players)) throw new LeagueError('bad_box', 'players must be a list of stat lines.');
    await db.transaction(async (trx) => {
      await trx('stat_lines').where({ game_id: id }).del();
      for (const p of players) {
        if (![g.home, g.away].includes(p.team)) throw new LeagueError('bad_box', `Stat line for ${p.name} has team ${p.team}, not in this game.`);
        const line = {
          game_id: id,
          team: p.team,
          player_name: String(p.name ?? '').slice(0, 40),
          roblox_user_id: p.robloxUserId ? String(p.robloxUserId) : null,
          pos: p.pos === 'GK' ? 'GK' : 'F',
          min: Number(p.min ?? 0),
        };
        for (const c of STAT_COLS) line[c] = Math.max(0, Math.round(Number(p[c] ?? 0)));
        await trx('stat_lines').insert(line);
      }
      await trx('games').where({ id }).update({
        status: 'final',
        home_score: Number(homeScore ?? g.home_score),
        away_score: Number(awayScore ?? g.away_score),
        clock: 0,
        updated_at: now(),
      });
    });
    return { ...gameRow(await db('games').where({ id }).first()), created: g.status !== 'final' };
  }

  // ---------------------------------------------------------------- results posted in #league-games
  /** Find a team by its full name, or add it (with a 3-letter code) if the league has none by that name yet. */
  async function teamByName(name, colors = {}, players = []) {
    const alias = (opts.teamAliases ?? config.teamAliases ?? {})[String(name).trim().toLowerCase()];
    if (alias) {
      const t = await getTeam(alias).catch(() => null); // this league may not have that team
      if (t) return t;
    }
    const all = await listTeams();
    const named = (list) => list.find((t) => t.name.toLowerCase() === String(name).trim().toLowerCase());
    let hit = named(all);
    if (!hit) {
      // A team that was renamed: the arena may still send the old name.
      const was = await db('team_names').where({ name_key: keyOf(name) }).first();
      if (was) hit = all.find((t) => t.code === was.code);
    }
    if (!hit) {
      // A team from an earlier season (pickup games use old jerseys): file it under that team, without bringing it back.
      const old = named(await listTeams(db, { all: true }));
      if (old) return old;
    }
    // Unknown name (e.g. the arena's old team name): use the team whose current roster has most of these players.
    if (!hit && players.length > 0) {
      const { number } = await currentSeason();
      const keys = players.map((p) => p.toLowerCase());
      const rows = await db('roster').where({ season: number }).whereNull('left_at').select('team', 'player_key');
      const counts = {};
      for (const r of rows) {
        const k = String(r.player_key);
        if (keys.some((p) => p === k || (p.length >= 14 && k.startsWith(p)))) counts[r.team] = (counts[r.team] ?? 0) + 1;
      }
      const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? [];
      if (best && n >= Math.ceil(players.length / 2)) hit = all.find((t) => t.code === best);
    }
    if (hit) {
      // Fill in missing colors (e.g. from the team's Discord role) so the site's badges aren't grey.
      if (!hit.primary && colors.primary) {
        await db('teams').where({ code: hit.code }).update({ primary_color: colors.primary, secondary_color: hit.secondary ?? colors.secondary ?? '#FFFFFF' });
        return getTeam(hit.code);
      }
      return hit;
    }
    const words = String(name).trim().split(/\s+/);
    const taken = new Set((await db('teams').select('code')).map((r) => r.code));
    const candidates = [
      words[0].slice(0, 3),
      words.map((w) => w[0]).join('').slice(0, 3),
      words[0].slice(0, 2) + (words[1]?.[0] ?? 'X'),
    ].map((c) => c.toUpperCase().replace(/[^A-Z]/g, ''));
    let code = candidates.find((c) => c.length >= 2 && !taken.has(c));
    for (let i = 2; !code; i++) if (!taken.has(`${candidates[0]}${i}`)) code = `${candidates[0]}${i}`;
    await db('teams').insert({
      code,
      slug: code.toLowerCase(),
      name: String(name).trim(),
      abbreviation: code,
      city: words.slice(0, -1).join(' ') || null,
      nick: words.at(-1),
      primary_color: colors.primary ?? null,
      secondary_color: colors.primary ? colors.secondary ?? '#FFFFFF' : null,
      active: true,
    });
    return getTeam(code);
  }

  /** The team in the league now that goes by this name (or did before a rename), or null. */
  async function currentTeam(name) {
    const key = String(name).trim().toLowerCase();
    const all = await listTeams();
    const was = await db('team_names').where({ name_key: keyOf(name) }).first();
    const alias = (opts.teamAliases ?? config.teamAliases ?? {})[key];
    return all.find((t) => t.code === alias) ?? all.find((t) => t.name.toLowerCase() === key) ?? all.find((t) => t.code === was?.code) ?? null;
  }

  /**
   * Save a game read from a results post. The first team in "Final: A x - y B" is stored as away.
   * Re-reading the same post (same Game ID) replaces it, so edits and catch-up runs are safe.
   * source 'game' = sent by the game itself, with exact names and user IDs. A Discord post about that same game
   * (cut-off names, no IDs) never replaces it.
   */
  async function ingestResult(r, { season: seasonOverride, seasonName, teamColors = {}, source = 'post' } = {}) {
    if (!r?.gameId) throw new LeagueError('bad_result', 'Result has no Game ID.');
    const cur = await currentSeason();
    const id = String(r.gameId).slice(0, 32);
    const existing = await db('games').where({ id }).first();
    if (!existing && (await wasDeleted(db, { id, postedAt: source === 'post' ? r.postedAt : null }))) {
      throw new LeagueError('deleted_season', "This game was part of a test season that has been deleted, so it isn't saved again.");
    }
    // A game read again stays in its season: /import-results run in a new season must not pull old games into it.
    // The label is compared with this season's name first: FBL's "Season 1" has number 31, because the history already
    // has seasons 1 to 30. The arena may write "Season 1" or just "1".
    const same = (v) => String(v ?? '').toLowerCase().replace(/^season\s+/, '').replace(/[^a-z0-9]/g, '');
    const curName = (await db('seasons').where({ number: cur.number }).first())?.name;
    const isCurrent = !!same(r.seasonLabel) && same(r.seasonLabel) === same(curName);
    const season = Number((isCurrent ? existing?.season ?? cur.number : r.season) ?? existing?.season ?? seasonOverride ?? cur.number);
    if ((opts.leagueTeamsOnly ?? config.leagueTeamsOnly) && season === cur.number) {
      for (const name of r.teams) {
        if (!(await currentTeam(name))) throw new LeagueError('not_league_game', `${name} isn't in the league now, so this game doesn't count.`);
      }
    }
    if (!(await db('seasons').where({ number: season }).first())) {
      await db('seasons').insert({ number: season, name: seasonName ?? `Season ${season}`, is_current: false, team_star_cap: cur.cap });
    }
    const [nameA, nameB] = r.teams;
    // "Final: A x - y B": A is the away team, B the home team (same as the website).
    const namesIn = (team) => (r.box?.[team]?.players ?? []).map((p) => p.name);
    const away = await teamByName(nameA, teamColors[nameA], namesIn(nameA));
    const home = await teamByName(nameB, teamColors[nameB], namesIn(nameB));
    if (existing?.source === 'game' && source !== 'game') {
      return { id, season: Number(existing.season), home: existing.home, away: existing.away, created: false, kept: true };
    }
    const row = {
      id,
      season,
      source,
      week: null,
      home: home.code,
      away: away.code,
      status: 'final',
      home_score: r.score[nameB],
      away_score: r.score[nameA],
      decided: !r.decided ? null : r.decided === 'TIE' ? 'TIE' : r.decided === nameB ? home.code : away.code,
      period: r.overtime ? 3 : 2,
      clock: 0,
      venue: null,
      starts_at: existing?.starts_at ?? (r.postedAt ?? now()),
      updated_at: now(),
    };
    row.schedule_id = existing?.schedule_id ?? (await scheduleEntryFor(db, { id, season, home: home.code, away: away.code, at: Number(row.starts_at) }));
    // The results tables cut names at 14 characters (FearIsAlwaysNe). Restore the full name when exactly
    // one known player (award winners, rosters, earlier games) starts with it.
    const known = new Set(Object.values(r.awards ?? {}).map((a) => a?.player).filter(Boolean));
    const cut = Object.values(r.box ?? {}).flatMap((b) => b.players ?? []).filter((p) => p.name.length >= 14).map((p) => p.name);
    if (cut.length) {
      for (const n of cut) {
        const like = `${n.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c)}%`;
        for (const x of await db('roster').distinct('player_name').whereRaw(`lower(player_name) like ? escape '\\'`, [like])) known.add(x.player_name);
        for (const x of await db('stat_lines').distinct('player_name').whereRaw(`lower(player_name) like ? escape '\\'`, [like])) known.add(x.player_name);
      }
    }
    const fullName = (n) => {
      if (n.length < 14) return n;
      // One player can be on file in two capitalizations. That is still one player.
      const hits = new Map([...known].filter((k) => k.length > n.length && k.toLowerCase().startsWith(n.toLowerCase())).map((k) => [k.toLowerCase(), k]));
      return hits.size === 1 ? [...hits.values()][0] : n;
    };
    const seasonRow = await db('seasons').where({ number: season }).first();
    const everyone = Object.values(r.box ?? {}).flatMap((b) => b.players ?? []);
    const knownIds = new Map(everyone.filter((p) => p.id).map((p) => [fullName(p.name).toLowerCase(), p.id]));
    const who = await identify(everyone.map((p) => fullName(p.name)), knownIds);
    const awardName = (n) => (n ? (who.get(n)?.name ?? n) : n);
    await db.transaction(async (trx) => {
      if (existing) await trx('games').where({ id }).update(row);
      else await trx('games').insert(row);
      await trx('stat_lines').where({ game_id: id }).del();
      for (const [name, team] of [[nameA, away], [nameB, home]]) {
        for (const p of r.box[name]?.players ?? []) {
          const keeperOnly = p.sa === 0 && p.pts === 0 && (p.sv > 0 || p.ga > 0);
          const posted = fullName(p.name);
          const me = who.get(posted) ?? { id: null, name: posted };
          const base = { game_id: id, team: team.code, player_name: me.name.slice(0, 40), roblox_user_id: me.id, as_name: me.name === posted ? null : posted.slice(0, 40) };
          if (keeperOnly) {
            await trx('stat_lines').insert({ ...base, pos: 'GK', min: p.min, pts: 0, ast: p.ast, sm: 0, sa: 0, tka: p.tka, int: p.int, to: p.to, sv: p.sv, ga: p.ga });
          } else {
            await trx('stat_lines').insert({ ...base, pos: 'F', min: p.min, pts: p.pts, ast: p.ast, sm: p.sm, sa: p.sa, tka: p.tka, int: p.int, to: p.to, sv: 0, ga: 0 });
            // Skaters who also spent time in goal get a keeper line too (minutes stay on the skater line).
            if (p.sv > 0 || p.ga > 0) {
              await trx('stat_lines').insert({ ...base, pos: 'GK', min: 0, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: p.sv, ga: p.ga });
            }
          }
        }
      }
      if (r.awards?.mvp?.player) {
        const story = {
          id: `result-${id}`.slice(0, 64),
          created_at: row.starts_at,
          kicker: `${seasonRow?.name ?? `Season ${season}`} · Final${r.overtime ? ' (OT)' : ''}`,
          title: r.decided ? decidedTitle(r, nameA, nameB, row) : `${r.winner ?? 'Draw'}${r.winner ? ` beat ${r.winner === nameA ? nameB : nameA} ${Math.max(row.home_score, row.away_score)}-${Math.min(row.home_score, row.away_score)}${r.overtime ? ' in overtime' : ''}` : ` ${row.home_score}-${row.away_score}`}`,
          dek: `MVP ${awardName(r.awards.mvp.player)}: ${r.awards.mvp.line}`,
          body: JSON.stringify(
            [
              r.awards.goalkeeper?.player ? `Goalkeeper of the game: ${awardName(r.awards.goalkeeper.player)} (${r.awards.goalkeeper.line}).` : null,
              r.awards.defensive?.player ? `Defensive player of the game: ${awardName(r.awards.defensive.player)} (${r.awards.defensive.line}).` : null,
            ].filter(Boolean)
          ),
          team: (r.winner === nameA ? away : home).code,
          player: awardName(r.awards.mvp.player),
          game_id: id,
        };
        await trx('stories').where({ id: story.id }).del();
        await trx('stories').insert(story);
      }
    });
    return { id, season, home: home.code, away: away.code, created: existing?.status !== 'final' };
  }

  function decidedTitle(r, nameA, nameB, row) {
    const score = `${Math.max(row.home_score, row.away_score)}-${Math.min(row.home_score, row.away_score)}`;
    if (r.decided === 'TIE') return `${nameA} and ${nameB} tie (${score})`;
    return `${r.decided} win ${r.forfeit ? 'by forfeit' : 'as opponents fall short of players'} over ${r.decided === nameA ? nameB : nameA} (${score})`;
  }

  // ---------------------------------------------------------------- public feeds for the website
  async function boxFor(gameIds) {
    if (gameIds.length === 0) return {};
    const rows = await db('stat_lines').whereIn('game_id', gameIds).orderBy('id');
    const out = {};
    for (const r of rows) {
      const g = (out[r.game_id] ??= {});
      const team = (g[r.team] ??= []);
      const tag = (o) => {
        if (r.as_name) o.as = r.as_name;
        if (r.roblox_user_id) o.id = Number(r.roblox_user_id);
        return o;
      };
      if (r.pos === 'GK') {
        team.push(tag({ name: r.player_name, pos: 'GK', min: Number(r.min), sv: Number(r.sv), ga: Number(r.ga), ast: Number(r.ast), int: Number(r.int), to: Number(r.to) }));
      } else {
        team.push(tag({ name: r.player_name, pos: 'F', min: Number(r.min), pts: Number(r.pts), ast: Number(r.ast), sm: Number(r.sm), sa: Number(r.sa), tka: Number(r.tka), int: Number(r.int), to: Number(r.to) }));
      }
      // From the whole line, so a keeper's takeaways count too. Kept and played the field: one PER, on the field line.
      const both = rows.filter((x) => x.game_id === r.game_id && x.team === r.team && x.player_name === r.player_name);
      const split = both.length > 1 && both.some((x) => x.pos === 'GK') && both.some((x) => x.pos !== 'GK');
      team.at(-1).per = !split ? gamePer(r) : r.pos === 'GK' ? null : gamePer(sumLines(both));
    }
    return out;
  }

  /** GET /public/live: games, transactions and stories, in the shape of the site's data/live-sample.json. */
  async function publicLive() {
    const { number: season } = await currentSeason();
    // The current season's games, and anything live right now.
    const games = await db('games')
      .where((q) => q.where('season', season).orWhere({ status: 'live' }))
      .whereNotIn('status', ['planned', 'postponed'])
      .where(notPlayedYet(db))
      .orderBy('starts_at', 'asc');
    // A result is its own row: what was special about the game is on the schedule entry it was played for.
    const entries = new Map((await db('games').whereIn('id', games.map((g) => g.schedule_id).filter(Boolean))).map((g) => [g.id, g]));
    const box = await boxFor(games.filter((g) => g.status !== 'scheduled').map((g) => g.id));
    const txs = await db('transactions').where({ season }).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(200);
    // A finished test season's stories don't belong next to the real season's.
    const testGames = db('games').whereIn('season', db('seasons').where({ is_test: true }).whereNot({ number: season }).select('number')).select('id');
    const stories = await db('stories').where((q) => q.whereNull('game_id').orWhereNotIn('game_id', testGames)).orderBy('created_at', 'desc').limit(20);
    const rosters = {};
    for (const r of await activeRoster(season)) (rosters[r.team] ??= []).push({ name: r.name, stars: r.stars, role: r.role });
    return {
      sample: false,
      updatedAt: now(),
      season,
      rosters,
      games: games.map((g) => {
        const out = {
          id: g.id,
          season: Number(g.season),
          week: n(g.week),
          date: g.starts_at ? leagueDate(Number(g.starts_at)) : null,
          time: g.starts_at ? leagueTime(Number(g.starts_at)) : null,
          tz: 'ET',
          venue: g.venue,
          home: g.home,
          away: g.away,
          status: g.status,
          ...kitOut(g, entries.get(g.schedule_id)),
        };
        if (g.status !== 'scheduled') {
          out.score = { [g.home]: Number(g.home_score), [g.away]: Number(g.away_score) };
          out.box = box[g.id] ?? {};
        }
        if (g.status === 'live') {
          out.period = n(g.period);
          out.clock = n(g.clock);
        }
        return out;
      }),
      transactions: txs.map((t) => {
        const o = { season: Number(t.season), date: leagueDate(Number(t.created_at)), type: t.type, player: t.player };
        if (t.to_team) o.to = t.to_team;
        if (t.from_team) o.from = t.from_team;
        if (t.role) o.role = t.role;
        o.note = t.note ?? '';
        o.at = Number(t.created_at);
        return o;
      }),
      stories: stories.map((s) => ({
        id: s.id,
        date: leagueDate(Number(s.created_at)),
        kicker: s.kicker,
        team: s.team,
        player: s.player,
        title: s.title,
        dek: s.dek,
        body: s.body ? JSON.parse(s.body) : [],
        ...(s.game_id ? { game: s.game_id } : {}),
      })),
    };
  }

  /**
   * GET /public/league: the site's data/league.json. History comes from the spreadsheet import; teams, the current
   * roster, transactions, and current-season standings and totals from official games are added on top, live.
   */
  /** Count approved old accounts (history.js) toward the new ones in a feed. */
  async function withLinks(feed) {
    return mergeAccounts(feed, await db('history_claims').where({ status: 'approved' }).orderBy('decided_at').orderBy('id'));
  }

  async function publicLeague({ links = true } = {}) {
    const archiveRow = await db('league_archive').where({ key: 'league' }).first();
    const base = archiveRow ? JSON.parse(archiveRow.json) : { league: { name: 'Flickball League', short: 'FBL' }, teams: {}, seasons: [], players: [], awards: {}, champions: [], hof: [], rosters: {}, draft: {}, transactions: [], avatars: {} };
    const { number: season, cap } = await currentSeason();
    const curRow = await db('seasons').where({ number: season }).first();
    base.league = { ...base.league, currentSeason: season, currentSeasonName: curRow?.name ?? `Season ${season}`, starCap: cap };
    base.seasons = Array.isArray(base.seasons) ? base.seasons : [];
    base.players = Array.isArray(base.players) ? base.players : [];
    let curEntry = base.seasons.find((x) => x.n === season);
    if (!curEntry) {
      curEntry = { n: season, name: curRow?.name ?? `Season ${season}`, standings: [], teams: [] };
      base.seasons.push(curEntry);
      base.seasons.sort((a, b) => a.n - b.n);
    }
    // Name, short label and test flag from the database (set by /new-season) win over the archive.
    if (curRow?.name) curEntry.name = curRow.name;
    if (curRow?.short) curEntry.short = curRow.short;
    if (curRow?.is_test) curEntry.test = true;

    // Teams: database wins for names and colors, archive keeps extras like jersey images.
    for (const t of await listTeams()) {
      base.teams[t.code] = { ...(base.teams[t.code] ?? {}), name: t.name, primary: t.primary, secondary: t.secondary, city: t.city, nick: t.nick, ...(t.logo ? { logo: t.logo } : {}) };
    }

    // The history names teams in words, so a team that got a new name keeps its old ones here.
    for (const n of await db('team_names')) ((base.pastNames ??= {})[n.code] ??= []).push(n.name_key);

    // Current roster from the database.
    const roster = await activeRoster(season);
    if (roster.length > 0 || base.rosters?.[season]) {
      const byTeam = {};
      for (const r of roster) (byTeam[r.team] ??= []).push({ name: r.name, stars: r.stars, role: r.role });
      base.rosters = { ...(base.rosters ?? {}), [season]: byTeam };
    }

    // Picks saved by the draft hall, in the same shape as the imported Season 21 draft.
    const picks = await db('draft_picks').orderBy('season').orderBy('overall');
    if (picks.length > 0) {
      base.draft = { ...(base.draft ?? {}) };
      for (const s of new Set(picks.map((p) => Number(p.season)))) {
        base.draft[s] = picks
          .filter((p) => Number(p.season) === s)
          .map((p) => ({ pick: Number(p.overall), team: p.team, player: p.player_name, stars: p.stars === null ? null : Number(p.stars), round: Number(p.round), at: Number(p.created_at) }));
      }
    }

    // Every transaction, newest first in the database, oldest first like the import.
    const txs = await db('transactions').orderBy('created_at', 'asc').orderBy('id', 'asc');
    base.transactions = txs.map((t) => ({
      season: Number(t.season),
      type: t.type,
      player: t.player,
      to: t.to_team,
      from: t.from_team,
      role: t.role,
      stars: t.stars === null ? null : Number(t.stars),
      date: leagueDate(Number(t.created_at)),
      note: t.note ?? '',
      at: Number(t.created_at),
    }));

    // Official games add onto the imported numbers for their season.
    const finals = await db('games').where({ status: 'final' });
    if (finals.length > 0) {
      const lines = await db('stat_lines').whereIn('game_id', finals.map((g) => g.id));
      const gameById = Object.fromEntries(finals.map((g) => [g.id, g]));
      const seasonsTouched = new Set(finals.map((g) => Number(g.season)));
      // The archive's numbers for a "fromGames" season were added up from games that are also in the database.
      // Start those again from zero, or every game would count twice.
      const recount = new Set(base.seasons.filter((x) => x.fromGames && seasonsTouched.has(Number(x.n))).map((x) => Number(x.n)));
      for (const x of base.seasons) if (recount.has(Number(x.n))) x.standings = x.standings.map((t) => ({ ...t, w: 0, l: 0, otl: 0, pf: 0, pa: 0, pd: 0 }));
      for (const p of base.players) for (const k of ['f', 'gk']) if (p[k]) p[k] = p[k].filter((e) => !recount.has(Number(e.s)));
      for (const s of seasonsTouched) {
        let entry = base.seasons.find((x) => x.n === s);
        if (!entry) {
          const srow = await db('seasons').where({ number: s }).first();
          entry = { n: s, name: srow?.name ?? `Season ${s}`, standings: [], teams: [] };
          base.seasons.push(entry);
          base.seasons.sort((a, b) => a.n - b.n);
        }
        const table = new Map(entry.standings.map((r) => [r.team, { ...r }]));
        const row = (team) => {
          if (!table.has(team)) table.set(team, { team, w: 0, l: 0, conf: null, gb: '-', pf: 0, pa: 0, pd: 0 });
          return table.get(team);
        };
        for (const g of finals.filter((x) => Number(x.season) === s)) {
          const h = row(g.home), a = row(g.away);
          const hs = Number(g.home_score), as = Number(g.away_score);
          h.pf = (h.pf ?? 0) + hs; h.pa = (h.pa ?? 0) + as; a.pf = (a.pf ?? 0) + as; a.pa = (a.pa ?? 0) + hs;
          const won = winnerOf(g);
          if (won === 'home') { h.w++; a.l++; } else if (won === 'away') { a.w++; h.l++; }
          if (won && recount.has(s) && Number(g.period) > 2) (won === 'home' ? a : h).otl = ((won === 'home' ? a : h).otl ?? 0) + 1;
        }
        const rows = [...table.values()].map((r) => ({ ...r, pd: r.pf === null || r.pa === null ? null : r.pf - r.pa }));
        rows.sort((x, y) => (y.w - y.l) - (x.w - x.l) || (y.pd ?? 0) - (x.pd ?? 0));
        const lead = rows[0];
        for (const r of rows) {
          const gb = ((lead.w - r.w) + (r.l - lead.l)) / 2;
          r.gb = gb === 0 ? '-' : String(gb);
        }
        entry.standings = rows;
        if (Array.isArray(entry.teams)) for (const r of rows) if (!entry.teams.includes(r.team)) entry.teams.push(r.team);
      }

      // Player season lines.
      const players = new Map(base.players.map((p) => [keyOf(p.name), p]));
      const add = (name) => {
        const k = keyOf(name);
        if (!players.has(k)) {
          const p = { name, f: [], gk: [] };
          players.set(k, p);
          base.players.push(p);
        }
        return players.get(k);
      };
      // A player who kept and played the field in one game has two lines, with all the minutes on one of them. Those
      // games count toward PER only as a whole (field and goal together), never split (docs/PER.md).
      const splitKey = (l) => `${l.game_id}|${keyOf(l.player_name)}|${l.team}`;
      const byPlayerGame = new Map();
      for (const l of lines) byPlayerGame.set(splitKey(l), [...(byPlayerGame.get(splitKey(l)) ?? []), l]);
      const splitOf = (l) => { const both = byPlayerGame.get(splitKey(l)); return both.length > 1 && both.some((x) => x.pos === 'GK') && both.some((x) => x.pos !== 'GK') ? both : null; };
      const forPer = (e, l) => {
        e.perValue ??= 0; e.perMin ??= 0; // a row from games never falls back to its plain totals
        const both = splitOf(l);
        if (!both) return addPer(e, 'perValue', 'perMin', [l]);
        if (l.pos !== 'GK') addPer(e, 'perSplitValue', 'perSplitMin', both); // once per game, on the field row
      };
      for (const l of lines) {
        const g = gameById[l.game_id];
        const s = Number(g.season);
        // Listed at 0:00 with nothing to show for it = on the bench, not a game played.
        if (!Number(l.min) && !STAT_COLS.some((c) => Number(l[c]) > 0)) continue;
        const p = add(l.player_name);
        if (l.pos === 'GK') {
          let e = p.gk.find((x) => x.s === s && x.t === l.team);
          if (!e) p.gk.push((e = { s, t: l.team, sv: 0, ga: 0, ast: 0, w: 0, l: 0, min: 0, gp: 0 }));
          e.sv += Number(l.sv); e.ga += Number(l.ga); e.ast += Number(l.ast); e.min = round1(e.min + Number(l.min)); e.gp += 1;
          for (const extra of ['tka', 'int', 'to']) e[extra] = (e[extra] ?? 0) + Number(l[extra]); // for PER
          forPer(e, l);
          const won = winnerOf(g);
          if (won) e[(won === 'home') === (l.team === g.home) ? 'w' : 'l'] += 1;
        } else {
          let e = p.f.find((x) => x.s === s && x.t === l.team);
          if (!e) p.f.push((e = { s, t: l.team, pts: 0, ast: 0, tka: 0, int: 0, min: 0, gp: 0 }));
          e.pts += Number(l.pts); e.ast += Number(l.ast); e.tka += Number(l.tka); e.int += Number(l.int); e.min = round1(e.min + Number(l.min)); e.gp += 1;
          e.fgm = (e.fgm ?? 0) + Number(l.sm); e.fga = (e.fga ?? 0) + Number(l.sa); // the site's names for shots made and taken
          for (const extra of ['sm', 'sa', 'to']) if (e[extra] !== undefined || Number(l[extra]) > 0) e[extra] = (e[extra] ?? 0) + Number(l[extra]);
          forPer(e, l);
        }
      }
    }

    base.updatedAt = now();
    const out = links ? await withLinks(base) : base;
    // PER on every season row, and each player's career PER (test seasons left out). null = not tracked or too few minutes.
    const testSeasons = new Set(out.seasons.filter((x) => x.test).map((x) => Number(x.n)));
    for (const p of out.players) {
      for (const k of ['f', 'gk']) for (const r of p[k] ?? []) r.per = rowPer(r, k === 'gk');
      const real = (k) => (p[k] ?? []).filter((r) => !testSeasons.has(Number(r.s)));
      p.per = totalPer(real('f'), real('gk'));
    }
    return out;
  }

  // ---------------------------------------------------------------- teams (admin)
  const HEX = /^#?[0-9a-f]{6}$/i;
  const color = (c) => {
    if (c === null || c === undefined || c === '') return undefined;
    if (!HEX.test(String(c))) throw new LeagueError('bad_request', `"${c}" isn't a color. Use a hex code like #6A2BE0.`);
    return ('#' + String(c).replace('#', '')).toUpperCase();
  };

  /** Admin: add a team, or bring back a removed one with the same code. */
  async function addTeam({ code, name, primary, secondary }) {
    const c = String(code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,5}$/.test(c)) throw new LeagueError('bad_request', 'The team code must be 2 to 5 letters or numbers, like DCP.');
    const old = await db('teams').where({ code: c }).first();
    const n = String(name ?? '').trim() || (old?.name ?? ''); // a returning team keeps its name and colors unless new ones are given
    if (n.length < 2 || n.length > 64) throw new LeagueError('bad_request', 'Give the team a name.');
    const clash = (await listTeams()).find((t) => t.code === c || t.name.toLowerCase() === n.toLowerCase());
    if (clash) throw new LeagueError('duplicate', `${clash.name} (${clash.code}) already exists.`);
    const words = n.split(/\s+/);
    const row = { code: c, slug: c.toLowerCase(), name: n, abbreviation: c, city: words.length > 1 ? words.slice(0, -1).join(' ') : null, nick: words.at(-1), primary_color: color(primary) ?? old?.primary_color ?? '#0084FF', secondary_color: color(secondary) ?? old?.secondary_color ?? '#FFFFFF', active: true };
    if (old) await db('teams').where({ code: c }).update(row);
    else await db('teams').insert(row);
    return getTeam(c);
  }

  /** Admin: rename a team or change its colors. The code stays the same, since rosters and games use it. */
  async function editTeam({ team, name, primary, secondary, logo, picture }) {
    const t = await getTeam(team);
    const patch = await teamPatch({ team: t, name, primary, secondary, logo, picture });
    await db.transaction(async (trx) => {
      await trx('teams').where({ code: t.code }).update({ ...patch, edited_at: now() });
      if (patch.name && keyOf(patch.name) !== keyOf(t.name)) {
        await trx('team_names').insert({ name_key: keyOf(t.name), code: t.code, changed_at: now() }).onConflict('name_key').merge();
        await trx('team_names').where({ name_key: keyOf(patch.name), code: t.code }).del(); // back to an earlier name
      }
    });
    return { before: t, after: await getTeam(t.code) };
  }

  /** Checks a name, color or logo change and returns the columns it would write. */
  async function teamPatch({ team: t, name, primary, secondary, logo, picture }) {
    const patch = {};
    if (name !== null && name !== undefined && String(name).trim()) {
      const n = String(name).trim().replace(/\s+/g, ' ');
      if (n.length < 3 || n.length > 40) throw new LeagueError('bad_request', 'A team name needs 3 to 40 characters.');
      if (!/^[\p{L}\p{N} .'&-]+$/u.test(n)) throw new LeagueError('bad_request', 'A team name can only use letters, numbers, spaces and . \' & -');
      const clash = (await listTeams()).find((x) => x.code !== t.code && x.name.toLowerCase() === n.toLowerCase());
      if (clash) throw new LeagueError('duplicate', `${clash.name} already exists.`);
      const words = n.split(/\s+/);
      Object.assign(patch, { name: n, city: words.length > 1 ? words.slice(0, -1).join(' ') : null, nick: words.at(-1) });
    }
    if (color(primary)) patch.primary_color = color(primary);
    if (color(secondary)) patch.secondary_color = color(secondary);
    if (logo !== null && logo !== undefined && String(logo).trim()) {
      const id = String(logo).trim().match(/^(?:rbxassetid:\/\/|https?:\/\/(?:www\.|create\.)?roblox\.com\/\S*?)?(\d{5,20})(?:[/?#]\S*)?$/i)?.[1];
      if (!id) throw new LeagueError('bad_request', 'Give the logo as a Roblox image ID, like 1234567890.');
      patch.logo_asset_id = id;
      patch.logo_picture_id = null;
    }
    if (picture) {
      const p = await db('team_logos').where({ id: Number(picture), team: t.code }).first('id', 'roblox_id');
      if (!p) throw new LeagueError('bad_image', 'That picture is gone. Pick the logo again.');
      // The old logo's Roblox image goes with it. The new one follows when it's on Roblox.
      Object.assign(patch, { logo_picture_id: p.id, logo_asset_id: p.roblox_id ?? null });
    }
    if (!Object.keys(patch).length) throw new LeagueError('bad_request', 'Nothing to change. Give a new name, color or logo.');
    return patch;
  }

  /** Admin: remove a team. It must have nobody on its roster and no upcoming games. History is kept. */
  async function removeTeam({ team }) {
    const t = await getTeam(team);
    const { number: season } = await currentSeason();
    const left = await db('roster').where({ season, team: t.code }).whereNull('left_at').count({ c: '*' }).first();
    if (Number(left?.c ?? 0) > 0) throw new LeagueError('conflict', `${t.name} still has ${left.c} player(s). Release or trade them first.`);
    const games = await db('games').where((q) => q.where({ home: t.code }).orWhere({ away: t.code })).whereIn('status', [...TO_PLAY, 'live']).where(notPlayedYet(db)).count({ c: '*' }).first();
    if (Number(games?.c ?? 0) > 0) throw new LeagueError('conflict', `${t.name} has ${games.c} upcoming game(s). Cancel them with /schedule cancel, or take back a built season with /schedule clear, first.`);
    await db('teams').where({ code: t.code }).update({ active: false, owner_roblox_id: null });
    return t;
  }

  /** Staff: set a player's star rating for this season. Also changes it on their roster spot if signed. */
  async function ratePlayer({ player, stars, by }) {
    const name = String(player ?? '').trim();
    if (!name) throw new LeagueError('bad_player', 'Pick a player.');
    const s = validStars(stars);
    if (s === null) throw new LeagueError('bad_stars', 'Give a star rating from 0 to 5.');
    const { number: season, cap } = await currentSeason();
    const now = Date.now();
    const row = { season, player_key: keyOf(name), player_name: name, stars: s, rated_by: by ?? null, rated_at: now };
    await db('ratings').insert(row).onConflict(['season', 'player_key']).merge();
    const spot = await db('roster').where({ season, player_key: keyOf(name) }).whereNull('left_at').first();
    let team = null;
    if (spot) {
      await db('roster').where({ id: spot.id }).update({ stars: s });
      const used = await capUsed(season, spot.team);
      team = { code: spot.team, used, cap, over: used > cap };
    }
    return { player: spot?.player_name ?? name, stars: s, team };
  }

  /** Staff: change the current season's team star cap. */
  async function setCap(cap) {
    const c = Number(cap);
    if (!Number.isFinite(c) || c < 1 || c > 1000) throw new LeagueError('bad_request', 'The cap must be between 1 and 1000.');
    const { number } = await currentSeason();
    await db('seasons').where({ number }).update({ team_star_cap: c });
    return { season: number, cap: c };
  }

  return {
    currentSeason,
    lastStars,
    lastStarsOf,
    ratePlayer,
    setCap,
    addTeam,
    editTeam,
    teamPatch,
    removeTeam,
    listTeams,
    teamOf,
    teamsOf,
    getTeam,
    activeRoster,
    findActive,
    teamSummary,
    sign,
    release,
    trade,
    startGame,
    updateLive,
    finishGame,
    publicLive,
    withLinks,
    publicLeague,
    startSeason,
    nextSeasonNumber,
    ingestResult,
  };
}
