// Arenas and team facilities: which servers are open now, who is in them, and who may go into a team's own.
// Every arena and facility server reports itself every 20 seconds (POST /v1/venues/beat); the hub shows the list.
// Full contract: docs/VENUES-API.md.
import crypto from 'node:crypto';
import { robloxLogo } from './default-logos.js';
import { LeagueError } from './league.js';

export const STATUSES = ['private', 'scrim', 'open']; // the team only | anyone on a league team too | everyone
const GONE_MS = 65_000; // three missed reports
const PASS_MS = 5 * 60_000; // from pressing Join to arriving: a big place can load slowly
const GUEST_MS = 12 * 3600_000; // an invite lasts an evening
const GUESTS_MAX = 40;
const ASK_MS = 15 * 60_000; // a challenge waits this long for an answer
const SCRIM_MS = 2 * 3600_000; // after a yes, the visiting team can come in this long
const ASKS_MAX = 5;
const NO_MS = 5 * 60_000; // after a no, before the same team can ask again
const SERVERS_MAX = 200;

const isId = (v) => /^[1-9]\d{0,19}$/.test(String(v ?? ''));
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, max) => (Number.isFinite(Number(v)) ? Math.min(Math.max(Math.round(Number(v)), 0), max) : 0);

export function createVenues({ db, league, now = () => Date.now() }) {
  const servers = new Map(); // job -> the last report of a server that is open now
  const passes = new Map(); // roblox id -> Map(team -> until): pressed Join on a facility in the hub and hasn't arrived yet

  const asks = new Map(); // "DCP>NYH" -> until: DCP challenged NYH, who hasn't answered
  const scrims = new Map(); // "DCP>NYH" -> until: NYH said yes, so DCP may visit NYH's facility
  const refused = new Map(); // "DCP>NYH" -> until: NYH said no to DCP
  const pairs = (map) => {
    for (const [pair, until] of map) if (until <= now()) map.delete(pair);
    return [...map.keys()].map((pair) => pair.split('>'));
  };
  const visits = (from, to) => scrims.get(`${from}>${to}`) > now();

  const waiting = (user) => {
    const mine = passes.get(String(user));
    for (const [team, until] of mine ?? []) if (until < now()) mine.delete(team);
    if (mine && !mine.size) passes.delete(String(user));
    return [...(passes.get(String(user))?.keys() ?? [])];
  };

  const open = () => {
    for (const [job, s] of servers) if (now() - s.seen > GONE_MS) servers.delete(job);
    return [...servers.values()];
  };

  async function teamRow(code) {
    const t = await db('teams').where({ code: String(code ?? ''), active: true }).first();
    if (!t) throw new LeagueError('no_team', 'That team has no facility.');
    return t;
  }
  /** The facility's settings. Its own server ID is for hubs that don't say which place they send people to (see serverFor). */
  async function facility(code) {
    const t = await teamRow(code);
    const find = () => db('facilities').where({ team: t.code }).first();
    let f = await find();
    if (!f) {
      await db('facilities').insert({ team: t.code, server_id: crypto.randomUUID(), status: 'private', updated_at: now() }).onConflict('team').ignore();
      f = await find();
    }
    return { ...f, name: t.name };
  }

  /** The Roblox server of a team in one place, made once. A new place, such as the real game after a test one, gets its own. */
  async function serverFor(f, place) {
    if (!place) return f.server_id;
    const find = () => db('facility_servers').where({ team: f.team, place }).first();
    if (!(await find())) await db('facility_servers').insert({ team: f.team, place, server_id: crypto.randomUUID() }).onConflict(['team', 'place']).ignore();
    return (await find()).server_id;
  }

  /** What someone is to the league right now: the teams they own, coach or play for. An alt counts as its main. */
  async function standing(user) {
    const ids = [String(user)];
    const link = await db('account_links').where({ roblox_user_id: String(user) }).first();
    if (link?.link_type === 'alt') {
      const main = await db('account_links').where({ discord_user_id: link.discord_user_id, link_type: 'main' }).first();
      if (main) ids.push(main.roblox_user_id);
    }
    const { number: season } = await league.currentSeason();
    const spots = await db('roster').where({ season }).whereIn('roblox_user_id', ids).whereNull('left_at');
    const owned = await db('teams').where({ active: true }).whereIn('owner_roblox_id', ids);
    const active = new Set((await db('teams').where({ active: true }).select('code')).map((t) => t.code));
    const teams = {};
    for (const s of spots) if (active.has(s.team)) teams[s.team] = ['HC', 'AHC', 'OWN'].includes(s.role) ? 'boss' : 'player';
    for (const t of owned) teams[t.code] = 'boss';
    return teams;
  }

  /**
   * May this person be in this facility, and what may they do there?
   * role: "boss" (owner, coach, league staff), "player" (on the roster), "guest", or null when they can't come in.
   */
  async function access(f, user, { staff = false, teams = null } = {}) {
    teams ??= await standing(user);
    if (staff) return { role: 'boss', team: Object.keys(teams)[0] ?? null };
    if (teams[f.team]) return { role: teams[f.team], team: f.team };
    const theirs = Object.keys(teams)[0] ?? null;
    const guest = { role: 'guest', team: theirs };
    if (f.status === 'open' || (f.status === 'scrim' && theirs)) return guest;
    const visiting = Object.keys(teams).find((t) => visits(t, f.team)); // their challenge was accepted
    if (visiting) return { role: 'guest', team: visiting };
    const invited = await db('facility_guests').where({ team: f.team, roblox_user_id: String(user) }).where('until', '>', now()).first();
    return invited ? guest : { role: null, team: theirs };
  }

  const NO_ENTRY = (f) => (f.status === 'scrim' ? `The ${f.name} are only letting league teams in right now.` : `The ${f.name} facility is private right now.`);

  /** Somebody pressed Join in the hub. Answers with the Roblox server to send them to. */
  async function enter({ user, team, staff, place }) {
    if (place !== undefined && place !== null && !isId(place)) throw new LeagueError('bad_request', 'place must be a Roblox place ID.');
    const f = await facility(team);
    const a = await access(f, user, { staff });
    if (!a.role) throw new LeagueError('forbidden', NO_ENTRY(f));
    const serverId = await serverFor(f, place ? String(place) : null);
    for (const id of [...passes.keys()]) waiting(id);
    if (!passes.has(String(user))) passes.set(String(user), new Map());
    passes.get(String(user)).set(f.team, now() + PASS_MS);
    return { serverId, team: f.team, name: f.name };
  }

  /**
   * A facility server asks whose it is when its first player arrives. It can't be told by the player's own game, so it
   * asks here: the pass from the hub says which team they were sent to, and the answer sticks to that server for good.
   */
  async function claim({ psid, user }) {
    const key = text(psid, 100);
    if (!key) throw new LeagueError('bad_request', 'This is not a team server.');
    let f = await db('facilities').where({ private_server_id: key }).orWhere({ server_id: key }).first();
    f ??= await db('facility_servers').where({ server_id: key }).first();
    if (!f) {
      const teams = waiting(user);
      if (!teams.length) throw new LeagueError('forbidden', 'Open a team facility from the FBL Front Office.');
      if (teams.length > 1) {
        // They pressed Join on two teams, so this server could be either one's. A wrong answer would stick: start over.
        passes.delete(String(user));
        throw new LeagueError('forbidden', 'You pressed Join on two facilities. Pick one again in the FBL Front Office.');
      }
      f = await facility(teams[0]);
      // Consoles with cross-play off get their own server with the same ID, so the newest one may take over.
      await db('facilities').where({ team: f.team }).update({ private_server_id: key });
    }
    passes.get(String(user))?.delete(f.team); // they have arrived
    const t = await teamRow(f.team);
    return { id: t.code, name: t.name, color: t.primary_color ?? null, color2: t.secondary_color ?? null, logo: robloxLogo(t) };
  }

  /** One server's report. A facility hears back who may stay and who may use its commands. */
  async function beat(body = {}) {
    const job = text(body.job, 64);
    if (!job) throw new LeagueError('bad_request', 'job is missing.');
    if (!['arena', 'facility'].includes(body.kind)) throw new LeagueError('bad_request', 'kind must be arena or facility.');
    const list = Array.isArray(body.players) ? body.players.slice(0, 100) : [];
    const people = list.filter((p) => isId(p?.id)).map((p) => ({ id: String(p.id), name: text(p.name, 40), staff: p.staff === true }));
    const team = body.kind === 'facility' ? await facility(body.team) : null;
    if (body.closing === true) {
      servers.delete(job);
      return { ok: true };
    }
    if (!servers.has(job) && open().length >= SERVERS_MAX) throw new LeagueError('rate_limited', 'Too many servers are reporting.');
    const g = body.game && typeof body.game === 'object' ? body.game : null;
    servers.set(job, {
      job,
      kind: body.kind,
      team: team?.team ?? null,
      place: isId(body.place) ? String(body.place) : null,
      max: num(body.max, 200),
      people,
      since: servers.get(job)?.since ?? now(),
      seen: now(),
      game: g && {
        live: g.live === true,
        scheduleId: text(g.scheduleId, 32), // the game on the schedule it was set up from, or ''
        reserved: g.reserved === true, // that game's own server: nobody gets in by its job ID
        scrimmage: body.kind === 'facility' || g.scrimmage === true, // nothing played in a facility counts
        home: text(g.home, 64),
        away: text(g.away, 64),
        homeScore: num(g.homeScore, 999),
        awayScore: num(g.awayScore, 999),
        clock: text(g.clock, 12),
      },
    });
    if (!team) return { ok: true };
    const roles = {};
    for (const p of people) {
      passes.get(p.id)?.delete(team.team); // they have arrived
      const a = await access(team, p.id, { staff: p.staff });
      roles[p.id] = { role: a.role, team: a.team };
    }
    return { ok: true, status: team.status, roles, message: NO_ENTRY(team), ...(await board(team.team)) };
  }

  /** What a facility's own panel shows: its guests, and the other teams with any challenge between them. */
  async function board(code) {
    const guests = (await db('facility_guests').where({ team: code }).where('until', '>', now()).orderBy('until')).map((g) => ({ id: g.roblox_user_id, name: g.player_name, minutes: Math.ceil((g.until - now()) / 60_000) }));
    const settings = Object.fromEntries((await db('facilities')).map((f) => [f.team, f.status]));
    const asked = pairs(asks);
    const agreed = pairs(scrims);
    const has = (list, a, b) => list.some(([from, to]) => from === a && to === b);
    const teams = (await db('teams').where({ active: true }).whereNot({ code }).orderBy('name')).map((t) => ({
      id: t.code,
      name: t.name,
      status: settings[t.code] ?? 'private',
      online: open().filter((s) => s.team === t.code).reduce((n, s) => n + s.people.length, 0),
      // what there is between the two teams, seen from this one
      scrim: has(asked, t.code, code) ? 'asked_you' : has(agreed, code, t.code) ? 'go' : has(agreed, t.code, code) ? 'coming' : has(asked, code, t.code) ? 'waiting' : null,
    }));
    return { guests, teams };
  }

  /** One team asks another for a scrimmage. A yes lets the team that asked into the other's facility for two hours. */
  async function challenge({ user, team, staff, other }) {
    const from = await mine(user, team, staff);
    const to = await facility(other);
    if (from.team === to.team) throw new LeagueError('bad_request', "That's your own team.");
    if (visits(from.team, to.team)) return `The ${to.name} already said yes. Head over to their facility.`;
    if (asks.get(`${to.team}>${from.team}`) > now()) return answer({ user, team: from.team, staff, other: to.team, accept: true }); // both want it
    pairs(refused); // drops the old ones
    if (refused.has(`${from.team}>${to.team}`)) throw new LeagueError('bad_request', `The ${to.name} just said no. You can ask again in a few minutes.`);
    const sent = pairs(asks).filter(([a]) => a === from.team);
    if (!sent.some(([, b]) => b === to.team) && sent.length >= ASKS_MAX) throw new LeagueError('bad_request', `You can challenge ${ASKS_MAX} teams at a time.`);
    asks.set(`${from.team}>${to.team}`, now() + ASK_MS);
    const there = open().some((s) => s.team === to.team && s.people.length);
    return there ? `The ${to.name} have been challenged. They have 15 minutes to answer.` : `The ${to.name} have been challenged, but nobody is at their facility right now. It waits for 15 minutes.`;
  }
  async function answer({ user, team, staff, other, accept }) {
    const to = await mine(user, team, staff);
    const from = await facility(other);
    const pair = `${from.team}>${to.team}`;
    if (!(asks.get(pair) > now())) throw new LeagueError('bad_request', `The ${from.name} have no challenge waiting.`);
    asks.delete(pair);
    if (!accept) {
      refused.set(pair, now() + NO_MS);
      return `You turned down the ${from.name}.`;
    }
    asks.delete(`${to.team}>${from.team}`);
    scrims.set(pair, now() + SCRIM_MS);
    return `Scrimmage on. The ${from.name} can join you here for the next 2 hours.`;
  }

  /** Who may change a facility: everyone on the team. Taking back invites and the rest follow the same rule. */
  async function mine(user, team, staff) {
    const teams = await standing(user);
    const code = team ?? Object.keys(teams)[0];
    if (!code) throw new LeagueError('forbidden', "You aren't on a team.");
    if (!staff && !teams[code]) throw new LeagueError('forbidden', 'Only that team can change its facility.');
    return facility(code);
  }
  async function setStatus({ user, team, staff, status }) {
    if (!STATUSES.includes(status)) throw new LeagueError('bad_request', 'Pick private, scrim or open.');
    const f = await mine(user, team, staff);
    await db('facilities').where({ team: f.team }).update({ status, updated_at: now() });
    return { private: 'Your facility is private. Only your team can join.', scrim: "You're looking for a scrim. Anyone on a league team can join.", open: 'Your facility is open. Anyone can join.' }[status];
  }
  async function invite({ user, team, staff, guest, name }) {
    if (!isId(guest)) throw new LeagueError('bad_request', 'That is not a Roblox player.');
    const f = await mine(user, team, staff);
    await db('facility_guests').where('until', '<=', now()).del();
    const row = { team: f.team, roblox_user_id: String(guest), player_name: text(name, 40) || String(guest), until: now() + GUEST_MS };
    const others = await db('facility_guests').where({ team: f.team }).whereNot({ roblox_user_id: row.roblox_user_id }).count({ c: '*' }).first();
    if (Number(others.c) >= GUESTS_MAX) throw new LeagueError('bad_request', `A facility can have ${GUESTS_MAX} guests at a time.`);
    await db('facility_guests').insert(row).onConflict(['team', 'roblox_user_id']).merge();
    return `${row.player_name} can join for the next 12 hours.`;
  }
  async function uninvite({ user, team, staff, guest }) {
    const f = await mine(user, team, staff);
    const n = await db('facility_guests').where({ team: f.team, roblox_user_id: String(guest ?? '') }).del();
    return n ? 'Invite taken back.' : "They weren't invited.";
  }

  /** The hub's Arenas page, for one person. */
  async function view(user, { staff = false, schedule = [] } = {}) {
    const all = open();
    const teams = await standing(user);
    const settings = Object.fromEntries((await db('facilities')).map((f) => [f.team, f]));
    const invited = new Set((await db('facility_guests').where({ roblox_user_id: String(user) }).where('until', '>', now())).map((g) => g.team));
    const next = schedule.filter((g) => g.status === 'scheduled').sort((a, b) => a.at - b.at)[0] ?? null;
    const out = (s) => ({ online: s.people.length, max: s.max, players: s.people.map((p) => p.name), since: s.since, game: s.game });
    const clubs = await db('teams').where({ active: true }).orderBy('name');
    return {
      next: next?.id ?? null,
      arenas: arenas()
        .filter((s) => !s.game?.reserved) // the hub joins by job ID, which a game's own server refuses
        .map((s) => ({ job: s.job, place: s.place, ...out(s) })),
      facilities: clubs.map((t) => {
        const status = settings[t.code]?.status ?? 'private';
        const here = all.filter((s) => s.team === t.code);
        const busy = here.sort((a, b) => b.people.length - a.people.length)[0];
        return {
          teamId: t.code,
          status,
          mine: !!teams[t.code],
          canJoin: staff || !!teams[t.code] || invited.has(t.code) || status === 'open' || (status === 'scrim' && Object.keys(teams).length > 0) || Object.keys(teams).some((m) => visits(m, t.code)),
          ...(busy ? { ...out(busy), online: here.reduce((n, s) => n + s.people.length, 0), players: here.flatMap((s) => s.people.map((p) => p.name)) } : { online: 0, max: 0, players: [], since: null, game: null }),
        };
      }),
    };
  }

  /** Arenas open now, oldest first. Names of who is inside are in it, so don't hand it out as it is. */
  const arenas = () => open().filter((s) => s.kind === 'arena').sort((a, b) => a.since - b.since);

  return { arenas, enter, claim, beat, setStatus, invite, uninvite, challenge, answer, view };
}
