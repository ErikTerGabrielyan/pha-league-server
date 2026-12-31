// Draft night. The Roblox draft hall runs the clock and the order; every pick it announces is saved here, which puts
// the player on the roster, logs a DRAFT transaction and fires the bot's Discord post. Contract: docs/DRAFT-API.md.
import { LeagueError } from './league.js';
import { buildProfiles } from './profiles.js';

const keyOf = (s) => String(s ?? '').trim().toLowerCase();
const PROFILE_TTL_MS = 60_000;

export function createDraft({ db, league, office, now = () => Date.now() }) {
  let cache = null;
  async function profiles() {
    if (!cache || now() - cache.at > PROFILE_TTL_MS) cache = { at: now(), value: buildProfiles(await league.publicLeague()) };
    return cache.value;
  }

  const pickOut = (p) => ({
    overall: Number(p.overall),
    round: Number(p.round),
    teamId: p.team,
    playerId: p.roblox_user_id,
    name: p.player_name,
    stars: p.stars === null ? null : Number(p.stars),
    at: Number(p.created_at),
  });

  async function view() {
    const { number: season, cap } = await league.currentSeason();
    const row = await db('seasons').where({ number: season }).first();
    const { teams } = await office.teamsWithRosters();
    const picks = await db('draft_picks').where({ season }).orderBy('overall');
    const prospects = [];
    for (const fa of await office.freeAgents()) {
      prospects.push({ id: fa.robloxUserId, name: fa.name, stars: await league.lastStars(season, fa.name) });
    }
    return {
      season: { number: season, name: row?.name ?? `Season ${season}`, cap },
      teams: teams.map((t) => ({
        id: t.code,
        name: t.name,
        city: t.city ?? null,
        nick: t.nick ?? null,
        color: t.primary ?? null,
        color2: t.secondary ?? null,
        ownerId: t.ownerRobloxId ?? null,
        capUsed: t.capUsed,
        players: t.roster.map((p) => ({ id: p.robloxUserId, name: p.name, role: p.role, stars: p.stars })),
      })),
      prospects,
      picks: picks.map(pickOut),
    };
  }

  async function profile({ id, name }) {
    const p = (await profiles()).find({ id, name });
    if (!p) throw new LeagueError('no_player', 'No league history for that player.');
    return p;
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

    const signing = league.sign({
      player,
      robloxUserId: playerId,
      team: team.code,
      stars: actor.staff ? body.stars : undefined,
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

  return { view, profile, pick, undo };
}
