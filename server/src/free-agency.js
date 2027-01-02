// Free agency after the draft, and waivers for people who join late. Rules in docs/FREE-AGENCY.md.
//   held   a season people signed up for, before staff run /free-agency open: teams can't offer contracts yet
//   open   everyone who could have been drafted can sign. Whoever signs up after the draft is on waivers instead
// Late joiners wait until the waiver week. Then teams put in claims, and the worst record picks first.
// free_agency_pool holds who may sign this season. Somebody is on waivers when they signed up and aren't in it.
import { createHash } from 'node:crypto';
import { LeagueError, teamRecords } from './league.js';
import { parseLeagueTime, LEAGUE_TZ } from './office.js';
import { createSettings } from './settings.js';
import { createSignups } from './signups.js';
import { finalRatings } from './star-votes.js';

const HOUR = 3600_000;
export const WAIVER_DEFAULTS = { week: 10, hours: 48 };
const key = (s) => String(s ?? '').trim().toLowerCase();

/** What a team hears after a claim. */
export const claimText = (r) => `${r.player.name} is your number ${r.choice} claim.${r.release ? ` ${r.release} is released if you get them and need the cap room.` : ''}${r.noRoom ? ` You'd be at ${r.noRoom.after}★, over the ${r.noRoom.cap}★ cap, so this claim fails unless you make room first.` : ''}`;

/** Noon, league time, on the Monday of the week this moment is in. */
export function mondayNoon(at) {
  const day = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: LEAGUE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  const d = new Date(Date.UTC(+day.year, +day.month - 1, +day.day));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return parseLeagueTime(`${d.toISOString().slice(0, 10)} 12:00`);
}

export function createFreeAgency({ db, league, settings = createSettings(db), signups = createSignups({ db, settings }), assertCanManage = async () => {}, announce = () => {}, now = () => Date.now() }) {
  let last = Promise.resolve();
  /** One change at a time: a claim can't slip in while claims are being settled. */
  const inTurn = (fn) => {
    const job = last.then(fn);
    last = job.catch(() => {});
    return job;
  };

  const stateKey = (season) => `free_agency:${season}`;
  const stateOf = (season) => settings.get(stateKey(season));
  const rules = async () => ({ ...WAIVER_DEFAULTS, ...(await settings.get('waivers')) });
  const current = async () => {
    const { number } = await league.currentSeason();
    const row = await db('seasons').where({ number }).first();
    return { season: number, name: row?.name ?? `Season ${number}`, test: !!row?.is_test, state: await stateOf(number) };
  };

  /** True between the start of a season people sign up for and /free-agency open. Leagues that never open signups are never held. */
  async function held({ name, test, state }) {
    if (state || test) return false;
    const round = await settings.get('signups');
    return !!round && key(round.season ?? 'Season 1') === key(name);
  }

  const poolIds = async (season) => new Set((await db('free_agency_pool').where({ season })).map((r) => r.roblox_user_id));
  /** Anyone who has been on a team this season, and anyone who owns one. */
  async function teamIds(season) {
    const spots = await db('roster').where({ season }).whereNotNull('roblox_user_id').select('roblox_user_id', 'left_at');
    const owners = (await db('teams').where({ active: true }).whereNotNull('owner_roblox_id')).map((t) => String(t.owner_roblox_id));
    return { ever: new Set([...spots.map((r) => String(r.roblox_user_id)), ...owners]), now: new Set([...spots.filter((r) => !r.left_at).map((r) => String(r.roblox_user_id)), ...owners]) };
  }
  const addToPool = (q, season, ids, how) => Promise.all(ids.map((id) => q('free_agency_pool').insert({ season, roblox_user_id: id, how, created_at: now() }).onConflict(['season', 'roblox_user_id']).ignore()));

  // ---------------------------------------------------------------- who may sign
  /** Keeps only the people who may sign now. While a season is held or has no free agency step, that's everyone. */
  async function signable(people, idOf = (p) => p.robloxUserId) {
    const { season, state } = await current();
    if (!state) return people;
    const pool = await poolIds(season);
    const { ever } = await teamIds(season);
    return people.filter((p) => pool.has(String(idOf(p))) || ever.has(String(idOf(p))));
  }

  const waiverText = (who, state, week) => `${who} on waivers, like everyone who joins after the draft. ${state.waiversAt ? 'Teams put in claims with /gm claim' : `That lasts until week ${week}, when teams can put in claims`}, and the worst record picks first.`;

  /** Somebody on waivers, by Roblox ID or name, or null. */
  async function onWaivers(who) {
    const { season, state } = await current();
    return (await waiverList(season, state)).find((p) => p.id === String(who ?? '') || key(p.name) === key(who)) ?? null;
  }

  /** Throws when this player is on waivers or never signed up. Before the draft it lets everybody through. Without a name it talks to the player. */
  async function assertNotLate(id, name = null) {
    const { state } = await current();
    if (!state || (await signable([{ robloxUserId: id }])).length) return;
    if (await onWaivers(id)) throw new LeagueError('on_waivers', waiverText(name ? `${name} is` : "You're", state, (await rules()).week));
    throw new LeagueError('not_signed_up', name ? `${name} didn't sign up for ${state.round}. They can still sign up in the Front Office game, and go on waivers.` : `You didn't sign up for ${state.round}. You can still sign up in the Front Office game.`);
  }
  /** Throws when a team can't give this player a contract now. */
  async function assertCanSign(id, name) {
    if (await held(await current())) throw new LeagueError('not_open', 'Free agency opens after the draft. Teams can offer contracts then.');
    await assertNotLate(id, name);
  }
  /** What to add to a late joiner's signup message, or ''. fresh: a new signup, which teams hear about once waivers are open. */
  async function lateNote(id, { fresh = false } = {}) {
    const p = await onWaivers(id);
    if (!p) return '';
    if (fresh && p.closesAt) announce('free_agency', { action: 'joined', player: p });
    return ` The draft is over, so you're on waivers. ${p.closesAt ? 'Teams can claim you now' : `You can't play until week ${(await rules()).week}. Teams can claim you then`}, and the team with the worst record picks first.`;
  }

  // ---------------------------------------------------------------- opening free agency
  /** Who opening free agency would release, without changing anything. */
  async function preview() {
    const cur = await current();
    if (cur.state) throw new LeagueError('duplicate', `Free agency for ${cur.state.round} is already open.`);
    const { season: round } = await signups.round();
    const picks = await db('draft_picks').where({ season: cur.season }).max({ at: 'created_at' }).count({ c: '*' }).first();
    // The draft ends with its last pick: somebody who signs up between that and this command joined late too.
    const cutoff = Number(picks.at ?? 0) || now();
    const rows = await signups.rows(round);
    const inPool = new Map(rows.filter((r) => Number(r.created_at) <= cutoff).map((r) => [String(r.roblox_user_id), r.player_name]));
    if ((await settings.draftPool()) !== 'signups' || !rows.length) {
      for (const l of await db('account_links').where({ link_type: 'main' }).where('linked_at', '<=', cutoff)) inPool.set(String(l.roblox_user_id), inPool.get(String(l.roblox_user_id)) ?? l.roblox_username);
    }
    const teams = await teamIds(cur.season);
    const byName = new Set((await db('roster').where({ season: cur.season }).whereNull('left_at').whereNull('roblox_user_id')).map((r) => r.player_key));
    const free = [...inPool].filter(([id, name]) => !teams.now.has(id) && !byName.has(key(name))).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    const late = rows.filter((r) => !inPool.has(String(r.roblox_user_id)) && !teams.ever.has(String(r.roblox_user_id))).map((r) => r.player_name);
    return { ...cur, round, cutoff, picks: Number(picks.c), ids: [...inPool.keys()], free, late, week: (await rules()).week };
  }

  const open = ({ by = null } = {}) => inTurn(async () => {
    const p = await preview();
    await db.transaction((trx) => addToPool(trx, p.season, p.ids, 'draft'));
    await settings.set(stateKey(p.season), { round: p.round, openedAt: now(), cutoff: p.cutoff, by, waiversAt: null });
    await signups.setOpen(true); // late joiners still sign up in the Hub
    announce('free_agency', { action: 'opened', ...p });
    return p;
  });

  /** Undo /free-agency open, for when it was run too early. Contracts already signed stay. */
  const close = () => inTurn(async () => {
    const { season, state } = await current();
    if (!state) throw new LeagueError('bad_request', "Free agency isn't open.");
    if (state.waiversAt) throw new LeagueError('bad_request', "Waivers have started, so free agency can't be closed any more.");
    await db.transaction(async (trx) => {
      await trx('free_agency_pool').where({ season }).del();
      await trx('bot_settings').where({ key: stateKey(season) }).del();
    });
    return state;
  });

  // ---------------------------------------------------------------- waivers
  /** When a player's claims are settled, or null before the waiver week. */
  const closesAt = (state, joinedAt, hours) => (state.waiversAt ? Math.max(state.waiversAt, joinedAt) + (state.hours ?? hours) * HOUR : null);

  /** Everyone on waivers, who joined first at the top. */
  async function waiverList(season, state) {
    if (!state) return [];
    const { hours } = await rules();
    const pool = await poolIds(season);
    const { ever } = await teamIds(season);
    const starsOf = await league.lastStarsOf(season);
    const { stars } = await finalRatings(db, state.round);
    return (await signups.rows(state.round))
      .filter((r) => !pool.has(String(r.roblox_user_id)) && !ever.has(String(r.roblox_user_id)))
      .map((r) => ({ id: String(r.roblox_user_id), name: r.player_name, position: r.position, backup: r.backup ?? null, experience: r.experience, stars: starsOf(r.player_name) ?? stars.get(String(r.roblox_user_id)) ?? null, joinedAt: Number(r.created_at), closesAt: closesAt(state, Number(r.created_at), hours) }))
      .sort((a, b) => a.joinedAt - b.joinedAt);
  }

  /** Team codes, worst first: the standings upside down. Level teams are put in an order that stays the same all season. */
  async function order(season) {
    const records = await teamRecords(db, season);
    const diff = {};
    for (const g of await db('games').where({ season, status: 'final' })) {
      const d = Number(g.home_score) - Number(g.away_score);
      diff[g.home] = (diff[g.home] ?? 0) + d;
      diff[g.away] = (diff[g.away] ?? 0) - d;
    }
    const net = (c) => (records[c]?.wins ?? 0) - (records[c]?.losses ?? 0);
    const lot = (c) => createHash('sha1').update(`${season}:${c}`).digest('hex');
    return (await league.listTeams()).map((t) => t.code).sort((a, b) => net(a) - net(b) || (diff[a] ?? 0) - (diff[b] ?? 0) || lot(a).localeCompare(lot(b)));
  }

  /** When waivers open by themselves: noon on Monday of the waiver week. Null without a game that week. Staff only: that week may be hidden. */
  async function opensAt(season) {
    const { week } = await rules();
    const g = await db('games').where({ season }).where('week', '>=', week).whereIn('status', ['scheduled', 'planned', 'live', 'final']).whereNotNull('starts_at').orderBy('starts_at').first();
    return g ? mondayNoon(Number(g.starts_at)) : null;
  }

  async function startWaivers() {
    const { season, state } = await current();
    if (!state) throw new LeagueError('not_open', 'Open free agency first, with /free-agency open.');
    if (state.waiversAt) throw new LeagueError('duplicate', 'Waivers are already open.');
    const next = { ...state, waiversAt: now(), hours: (await rules()).hours }; // a later change of hours doesn't move this deadline
    await settings.set(stateKey(season), next);
    const players = await waiverList(season, next);
    announce('free_agency', { action: 'waivers', players, closesAt: next.waiversAt + next.hours * HOUR, order: await order(season) });
    return { players, closesAt: next.waiversAt + next.hours * HOUR };
  }

  const claimsOf = (season, team) => db('waiver_claims').where({ season, team }).orderBy('rank').orderBy('created_at');
  async function saveClaims(season, team, rows) {
    await db.transaction(async (trx) => {
      await trx('waiver_claims').where({ season, team }).del();
      for (const [i, r] of rows.entries()) await trx('waiver_claims').insert({ ...r, rank: i + 1 });
    });
  }
  const findPlayer = (list, who) => {
    const p = list.find((x) => x.id === String(who ?? '').trim() || key(x.name) === key(who));
    if (!p) throw new LeagueError('bad_player', `${who} isn't on waivers.`);
    return p;
  };

  /** A team's claims, first choice first, with players who have left waivers taken out. */
  async function claims(team, actor = {}) {
    await assertCanManage(actor, team);
    const { season, state } = await current();
    const list = new Map((await waiverList(season, state)).map((p) => [p.id, p]));
    const roster = await league.activeRoster(season, team);
    return (await claimsOf(season, team)).filter((c) => list.has(c.roblox_user_id)).map((c, i) => ({ choice: i + 1, ...list.get(c.roblox_user_id), release: roster.find((r) => String(r.robloxUserId) === c.release_id)?.name ?? null }));
  }

  /** Put in a claim, or move one. Only the team and its own staff see it. release: who goes if there's no cap room. */
  const claim = ({ team, player, choice = null, release = null, actor = {} }) => inTurn(async () => {
    const t = await league.getTeam(team);
    await assertCanManage(actor, t.code);
    const { season, state } = await current();
    if (!state?.waiversAt) throw new LeagueError('not_open', state ? `Claims open in week ${(await rules()).week}.` : 'Nobody is on waivers.');
    const p = findPlayer(await waiverList(season, state), player);
    if (p.closesAt <= now()) throw new LeagueError('offer_closed', `Claims for ${p.name} have closed.`);
    const { roster, used, cap } = await league.teamSummary(t.code);
    const out = release ? roster.find((r) => String(r.robloxUserId) === String(release) || key(r.name) === key(release)) : null;
    if (release && !out) throw new LeagueError('not_on_team', `${release} isn't on the ${t.name}.`);
    if (out?.role === 'OWN') throw new LeagueError('bad_player', `${out.name} owns the team, so they can't be released.`);
    if (out && !out.robloxUserId) throw new LeagueError('bad_player', `${out.name} has no Roblox ID on file. Ask league staff to release them.`);
    const all = await claimsOf(season, t.code);
    const was = all.findIndex((c) => c.roblox_user_id === p.id);
    const rest = all.filter((c) => c.roblox_user_id !== p.id);
    const at = choice === null ? (was < 0 ? rest.length : was) : Math.min(Math.max(1, Number(choice) || 1), rest.length + 1) - 1;
    rest.splice(at, 0, { season, team: t.code, roblox_user_id: p.id, release_id: out ? String(out.robloxUserId) : null, made_by: actor.discordUserId ? `discord:${actor.discordUserId}` : `roblox:${actor.robloxUserId ?? ''}`, created_at: now() });
    await saveClaims(season, t.code, rest);
    const after = used - (out?.stars ?? 0) + (p.stars ?? 0);
    return { player: p, team: t, choice: at + 1, release: out?.name ?? null, noRoom: after > cap ? { after, cap } : null };
  });

  const unclaim = ({ team, player, actor = {} }) => inTurn(async () => {
    const t = await league.getTeam(team);
    await assertCanManage(actor, t.code);
    const { season, state } = await current();
    const p = findPlayer(await waiverList(season, state), player);
    const all = await claimsOf(season, t.code);
    if (!all.some((c) => c.roblox_user_id === p.id)) throw new LeagueError('no_offer', `You have no claim on ${p.name}.`);
    await saveClaims(season, t.code, all.filter((c) => c.roblox_user_id !== p.id));
    return p;
  });

  /**
   * Settle the claims on everyone whose time is up. Teams go worst first, one player each, then around again until no
   * claim is left that works. Whoever nobody got becomes a free agent.
   */
  async function settle(season, state) {
    const due = (await waiverList(season, state)).filter((p) => p.closesAt && p.closesAt <= now());
    if (!due.length) return null;
    const left = new Map(due.map((p) => [p.id, p]));
    const turns = await order(season);
    const lists = new Map();
    for (const code of turns) lists.set(code, (await claimsOf(season, code)).filter((c) => left.has(c.roblox_user_id)));
    const claimed = [], failed = [];
    for (let again = true; again; ) {
      again = false;
      for (const code of turns) {
        const list = lists.get(code);
        while (list.length) {
          const c = list.shift();
          const p = left.get(c.roblox_user_id);
          if (!p) continue; // a team before them got this one
          let result;
          try {
            result = await league.sign({ player: p.name, robloxUserId: p.id, team: code, stars: p.stars, allowUnrated: true, release: c.release_id ? [c.release_id] : [], by: 'waivers', waivers: true });
          } catch (err) {
            if (!(err instanceof LeagueError)) throw err;
            failed.push({ team: code, player: p.name, why: err.message, madeBy: c.made_by });
            continue;
          }
          left.delete(p.id);
          claimed.push({ ...p, team: result.team });
          for (const r of result.released) announce('transaction', { kind: 'release', result: r, robloxUserId: r.robloxUserId, player: r.transaction.player, via: 'waivers' });
          announce('transaction', { kind: 'sign', result, robloxUserId: p.id, player: p.name, via: 'waivers' });
          again = true;
          break;
        }
      }
    }
    await db.transaction(async (trx) => {
      await addToPool(trx, season, due.map((p) => p.id), 'waivers');
      await trx('waiver_claims').where({ season }).whereIn('roblox_user_id', due.map((p) => p.id)).del();
      await trx('audit_log').insert({ action: 'waivers', actor: 'league', details: JSON.stringify({ season, order: turns, claimed: claimed.map((c) => ({ id: c.id, name: c.name, team: c.team.code })), failed, cleared: [...left.keys()] }), created_at: now() });
    });
    const done = { order: turns, claimed, cleared: [...left.values()], failed };
    announce('free_agency', { action: 'settled', ...done });
    return done;
  }

  /** Runs every minute: opens waivers when their week starts, and settles claims when their time is up. */
  const tick = () => inTurn(async () => {
    const { season, state } = await current();
    if (!state) return;
    if (!state.waiversAt) {
      const at = await opensAt(season);
      if (at && at <= now()) await startWaivers();
      return;
    }
    await settle(season, state);
  });

  /** Staff: let somebody skip waivers. They can sign anywhere right away. */
  const clear = ({ player }) => inTurn(async () => {
    const { season, state } = await current();
    const p = findPlayer(await waiverList(season, state), player);
    await addToPool(db, season, [p.id], 'staff');
    await db('waiver_claims').where({ season, roblox_user_id: p.id }).del();
    return p;
  });

  async function setRules(patch) {
    await settings.set('waivers', { ...(await rules()), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== undefined)) });
    return rules();
  }

  /** Everything /free-agency status and /waivers list show. opensAt is for staff only. */
  async function status() {
    const cur = await current();
    return { ...cur, held: await held(cur), rules: await rules(), players: await waiverList(cur.season, cur.state), order: cur.state ? await order(cur.season) : [], opensAt: cur.state && !cur.state.waiversAt ? await opensAt(cur.season) : null };
  }

  /** For the Hub: no date before waivers open, because that week may still be hidden. */
  async function view(teams = []) {
    const s = await status();
    const mine = s.state?.waiversAt ? await Promise.all(teams.map(async (code) => ({ teamId: code, claims: (await claims(code, { staff: true })).map((c) => ({ playerId: c.id, name: c.name, choice: c.choice, release: c.release })) }))) : [];
    return { state: s.state ? 'open' : s.held ? 'held' : 'none', waivers: { open: !!s.state?.waiversAt, week: s.rules.week, order: s.order, players: s.players.map(({ joinedAt, ...p }) => p), claims: mine } };
  }

  let timer = null;
  function start({ logger = console } = {}) {
    timer ??= setInterval(() => void tick().catch((err) => logger.warn(`[waivers] ${err.message}`)), 60_000);
    timer.unref?.();
  }

  return { signable, onWaivers, assertNotLate, assertCanSign, lateNote, preview, open, close, startWaivers: () => inTurn(startWaivers), claim, unclaim, claims, clear, tick, setRules, status, view, start, stop: () => clearInterval(timer) };
}
