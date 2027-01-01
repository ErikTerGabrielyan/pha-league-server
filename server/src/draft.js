// Draft night. The Roblox draft hall runs the clock and the order; every pick it announces is saved here, which puts
// the player on the roster, logs a DRAFT transaction and fires the bot's Discord post. Contract: docs/DRAFT-API.md.
import { LeagueError } from './league.js';
import { createSettings } from './settings.js';
import { createSignups } from './signups.js';
import { buildProfiles } from './profiles.js';

const keyOf = (s) => String(s ?? '').trim().toLowerCase();
const PROFILE_TTL_MS = 60_000;

export function createDraft({ db, league, office, settings = createSettings(db), signups = createSignups({ db, settings }), now = () => Date.now() }) {
  let cache = null;
  /** The league history and the profiles worked out from it, kept for a minute because building them is slow. */
  async function history() {
    if (!cache || now() - cache.at > PROFILE_TTL_MS) {
      const data = await league.publicLeague();
      cache = { at: now(), data, profiles: buildProfiles(data) };
    }
    return cache;
  }
  const profiles = async () => (await history()).profiles;

  const pickOut = (p) => ({
    overall: Number(p.overall),
    round: Number(p.round),
    teamId: p.team,
    playerId: p.roblox_user_id,
    name: p.player_name,
    stars: p.stars === null ? null : Number(p.stars),
    at: Number(p.created_at),
  });

  // How many numbered seasons back someone can have last played and still be on the board.
  const POOL_SEASONS = 3;

  /** Everyone who can be drafted: linked free agents, people who signed up, and recent players without a team. */
  async function eligible(season, known, signedUp) {
    const rosterRows = await db('roster').orderBy('joined_at').orderBy('id');
    const onTeamIds = new Set();
    const onTeamNames = new Set();
    const rated = new Map(); // name -> latest known stars, this season's winning
    const recent = new Map(); // name -> user ID, for people who left a team this season or were on one last season
    const { data: archive } = await history();
    const numbers = (await db('seasons').select('number', 'is_test')).filter((x) => !x.is_test).map((x) => Number(x.number));
    for (const x of archive.seasons ?? []) if (!x.test) numbers.push(Number(x.n));
    const last = Math.max(0, ...numbers.filter((x) => x !== season));
    for (const [s, byTeam] of Object.entries(archive.rosters ?? {}).sort(([a], [b]) => Number(a) - Number(b))) {
      if (Number(s) === season) continue;
      for (const list of Object.values(byTeam)) for (const p of list) if (p.stars != null) rated.set(keyOf(p.name), Number(p.stars));
    }
    for (const r of rosterRows) {
      if (r.stars != null && (Number(r.season) === season || !rated.has(r.player_key))) rated.set(r.player_key, Number(r.stars));
      if (r.roblox_user_id) recent.set(String(r.roblox_user_id), r.player_name);
      if (Number(r.season) === season && !r.left_at) {
        onTeamNames.add(r.player_key);
        const p = known.find({ id: r.roblox_user_id, name: r.player_name });
        if (p) onTeamNames.add(keyOf(p.name));
        if (r.roblox_user_id ?? p?.id) onTeamIds.add(String(r.roblox_user_id ?? p.id));
      }
    }
    for (const r of await db('ratings').where({ season })) rated.set(r.player_key, Number(r.stars));
    // Owners run their teams whether or not they're on the roster, and alts can't be drafted.
    for (const t of await db('teams').where({ active: true }).whereNotNull('owner_roblox_id')) onTeamIds.add(String(t.owner_roblox_id));
    const alts = new Set((await db('account_links').where({ link_type: 'alt' })).map((r) => String(r.roblox_user_id)));

    // An old account whose history now counts for a new one isn't a separate player.
    const replaced = new Set((await db('history_claims').where({ status: 'approved' })).map((r) => r.old_id).filter(Boolean));
    const starsOf = (p) => [p.name, ...p.aka].map((n) => rated.get(keyOf(n))).find((x) => x != null);

    const out = new Map();
    const add = (id, name, registered) => {
      id = String(id);
      if (!/^\d{1,20}$/.test(id) || !/^[A-Za-z0-9_]{3,20}$/.test(name) || out.has(id) || onTeamIds.has(id) || alts.has(id) || replaced.has(id) || onTeamNames.has(keyOf(name))) return;
      const p = known.find({ id, name });
      const same = p && (!p.id || p.id === id); // a reused username must not bring someone else's rating along
      if (same && onTeamNames.has(keyOf(p.name))) return;
      out.set(id, { id, name, stars: rated.get(keyOf(name)) ?? (same ? starsOf(p) : null) ?? null, registered });
    };
    for (const fa of await office.freeAgents()) add(fa.robloxUserId, fa.name, true);
    for (const r of signedUp) add(r.roblox_user_id, r.player_name, false);
    for (const [id, name] of recent) add(id, name, false);
    const numbered = new Set(numbers);
    for (const p of known.byKey.values()) {
      if (p.id && p.rows.some((r) => numbered.has(r.s) && r.s >= last - POOL_SEASONS + 1)) add(p.id, p.name, false);
    }
    return [...out.values()].sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0) || a.name.localeCompare(b.name));
  }

  /** Active teams, best first, from the newest season with games. Empty if none of them has played. */
  async function standings(active) {
    const { number: season } = await league.currentSeason();
    const { seasons = [] } = (await history()).data;
    const rate = (r) => (r.w + r.l + (r.otl ?? 0) > 0 ? r.w / (r.w + r.l + (r.otl ?? 0)) : 0);
    const order = [...seasons].sort((a, b) => (b.n === season) - (a.n === season) || b.n - a.n);
    for (const s of order) {
      const rows = (s.standings ?? []).filter((r) => active.includes(r.team) && r.w + r.l + (r.otl ?? 0) > 0);
      if (rows.length < 2) continue;
      return rows.sort((a, b) => rate(b) - rate(a) || (b.pd ?? 0) - (a.pd ?? 0)).map((r) => r.team);
    }
    return [];
  }

  async function view() {
    const { number: season, cap } = await league.currentSeason();
    const row = await db('seasons').where({ number: season }).first();
    const { teams } = await office.teamsWithRosters();
    const picks = await db('draft_picks').where({ season }).orderBy('overall');
    const positions = Object.fromEntries((await db('player_positions')).map((r) => [r.roblox_user_id, r.position]));
    const known = await profiles();
    const pool = await settings.draftPool();
    const signedUp = await signups.rows();
    const experience = new Map(signedUp.map((r) => [r.roblox_user_id, r.experience]));
    const backups = new Map(signedUp.map((r) => [r.roblox_user_id, r.backup]));
    const prospects = (await eligible(season, known, signedUp))
      .filter((p) => (pool === 'signups' ? experience.has(p.id) : pool === 'any' || p.registered))
      .map((p) => ({ ...p, position: positions[p.id] ?? null, experience: experience.get(p.id) ?? null }))
      .map((p) => (backups.get(p.id) && backups.get(p.id) !== p.position ? { ...p, backup: backups.get(p.id) } : p));
    const usernames = Object.fromEntries((await db('account_links').select('roblox_user_id', 'roblox_username')).map((r) => [String(r.roblox_user_id), r.roblox_username]));
    return {
      season: { number: season, name: row?.name ?? `Season ${season}`, cap, test: !!row?.is_test },
      teams: teams.map((t) => ({
        id: t.code,
        name: t.name,
        city: t.city ?? null,
        nick: t.nick ?? null,
        color: t.primary ?? null,
        color2: t.secondary ?? null,
        logo: t.logo ?? null,
        ownerId: t.ownerRobloxId ?? null,
        ownerName: t.ownerRobloxId ? (t.roster.find((p) => p.robloxUserId === String(t.ownerRobloxId))?.name ?? usernames[t.ownerRobloxId] ?? known.find({ id: t.ownerRobloxId })?.name ?? null) : null,
        capUsed: t.capUsed,
        players: t.roster.map((p) => ({ id: p.robloxUserId, name: p.name, role: p.role, stars: p.stars, position: positions[p.robloxUserId] ?? null })),
      })),
      prospects,
      pool, // 'any' free agent, only 'linked' ones, or only 'signups': staff choose with /draft-pool
      fullPool: true, // prospects is everyone who can be drafted, not only linked accounts
      standings: await standings(teams.map((t) => t.code)),
      picks: picks.map(pickOut),
    };
  }

  async function profile({ id, name }) {
    const p = (await profiles()).find({ id, name });
    if (!p) throw new LeagueError('no_player', 'No league history for that player.');
    const pref = p.id ? await db('player_positions').where({ roblox_user_id: p.id }).first() : null;
    return { ...p, position: pref?.position ?? null };
  }

  /** A player says which position they prefer. The hall sends only the player's own choice. */
  async function setPosition(body = {}) {
    const id = String(body.playerId ?? '');
    if (!/^\d{1,20}$/.test(id)) throw new LeagueError('bad_request', 'playerId must be a Roblox user ID.');
    const position = String(body.position ?? '').trim();
    if (!/^[A-Za-z][A-Za-z -]{0,23}$/.test(position)) throw new LeagueError('bad_request', 'Give a position of up to 24 letters.');
    await db('player_positions').insert({ roblox_user_id: id, position, updated_at: now() }).onConflict('roblox_user_id').merge();
    return { position };
  }

  function wholeNumber(v, label, max) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new LeagueError('bad_request', `${label} must be a whole number from 1 to ${max}.`);
    return n;
  }

  function actorOf(body) {
    const user = String(body.user ?? '');
    if (!/^\d{1,20}$/.test(user)) throw new LeagueError('bad_request', 'Missing user.');
    return { robloxUserId: user, staff: body.staff === true };
  }

  /** Save one pick. Sending the same pick again is safe: it answers with the saved pick and changes nothing. */
  async function pick(body = {}) {
    const actor = actorOf(body);
    const overall = wholeNumber(body.overall, 'overall', 999);
    const round = wholeNumber(body.round, 'round', 99);
    const player = String(body.name ?? '').trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(player)) throw new LeagueError('bad_player', 'Give a valid Roblox username.');
    const playerId = body.playerId ? String(body.playerId) : null;
    if (playerId && !/^\d{1,20}$/.test(playerId)) throw new LeagueError('bad_request', 'playerId must be a Roblox user ID.');
    const team = await league.getTeam(body.teamId);
    await office.assertCanManage(actor, team.code);
    const { number: season, cap } = await league.currentSeason();

    // The hall says which season it is drafting for, so a season started mid-draft can't collect the other one's picks.
    if (body.season !== undefined && Number(body.season) !== season) {
      throw new LeagueError('season_changed', `The league is on season ${season} now, but this draft is for season ${body.season}.`);
    }

    // null = this pick is free; the saved pick = the same one was sent before; anything else is a clash.
    const alreadySaved = async () => {
      const saved = await db('draft_picks').where({ season, overall }).first();
      if (!saved) return null;
      const same = saved.team === team.code && (playerId && saved.roblox_user_id ? saved.roblox_user_id === playerId : saved.player_key === keyOf(player));
      if (same) return { pick: pickOut(saved), already: true, season, cap };
      throw new LeagueError('pick_taken', `Pick ${overall} is already saved as ${saved.player_name} to ${saved.team}. Undo it first.`);
    };
    const before = await alreadySaved();
    if (before) return before;

    if (playerId) {
      const spot = await db('roster').where({ season, roblox_user_id: playerId }).whereNull('left_at').first();
      if (spot) throw new LeagueError('on_team', `${spot.player_name} is already on ${spot.team}. Release or trade them first.`);
    }

    const pool = await settings.draftPool();
    if (pool === 'signups' && !(playerId && (await signups.find(playerId)))) {
      throw new LeagueError('not_signed_up', `${player} didn't sign up, and only players who signed up can be drafted.`);
    }
    if (pool === 'linked') {
      const link = playerId && (await db('account_links').where({ roblox_user_id: playerId, link_type: 'main' }).first());
      if (!link) throw new LeagueError('not_linked', `${player} hasn't linked their Discord yet, and only linked players can be drafted.`);
    }

    const signing = league.sign({
      player,
      robloxUserId: playerId,
      team: team.code,
      stars: body.stars ?? undefined, // the rating on the hall's board, which only admins can change
      by: `roblox:${actor.robloxUserId}`,
      override: actor.staff && body.override === true,
      draft: { overall, round },
    });
    let result;
    try {
      result = await signing;
    } catch (err) {
      // Two copies of one pick arriving together: the slower one finds the other's row.
      const other = await alreadySaved();
      if (other) return other;
      throw err;
    }
    const row = await db('draft_picks').where({ season, overall }).first();
    cache = null;
    office.announce('transaction', { kind: 'draft', result, robloxUserId: playerId, player, overall, round, via: 'draft' });
    return { pick: pickOut(row), already: false, season, cap, capUsed: result.capUsed };
  }

  /** Staff: take back a saved pick. The roster spot and its transaction go too, as if it never happened. */
  async function undo(body = {}) {
    const actor = actorOf(body);
    if (!actor.staff) throw new LeagueError('forbidden', 'Only league staff can undo a pick.');
    const overall = wholeNumber(body.overall, 'overall', 999);
    const { number: season } = await league.currentSeason();
    const row = await db('draft_picks').where({ season, overall }).first();
    if (!row) return { undone: false };
    const spot = await db('roster').where({ id: row.roster_id }).first();
    if (spot?.left_at) throw new LeagueError('duplicate', `${row.player_name} has moved since that pick, so it can't be undone here.`);
    await db.transaction(async (trx) => {
      await trx('draft_picks').where({ id: row.id }).del();
      await trx('roster').where({ id: row.roster_id }).del();
      await trx('transactions').where({ id: row.transaction_id }).del();
      await trx('audit_log').insert({ action: 'draft_undo', actor: `roblox:${actor.robloxUserId}`, details: JSON.stringify(pickOut(row)), created_at: now() });
    });
    cache = null;
    const team = await league.getTeam(row.team);
    office.announce('transaction', { kind: 'draft_undo', team, robloxUserId: row.roblox_user_id, player: row.player_name, overall, via: 'draft' });
    return { undone: true, pick: pickOut(row) };
  }

  return { view, profile, pick, undo, setPosition };
}
