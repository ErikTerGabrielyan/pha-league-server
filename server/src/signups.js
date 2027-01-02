// Season signups: players put their name in from the Front Office game, and staff can make that list the draft pool.
// Someone who signed up can also apply to own a team. Applications are for staff only.
// Kept by round label ("Season 1"), not season number, because the archive already has a season numbered 1.
import { LeagueError } from './league.js';
import { createSettings } from './settings.js';
import { finalRatings } from './star-votes.js';

export const POSITIONS = ['Goalkeeper', 'Fielder', 'Offense', 'Defense', 'Anywhere']; // Fielder = offense or defense
export const BACKUPS = POSITIONS.filter((p) => p !== 'Anywhere');
export const OWNED = { No: 'No', FBL: 'Yes, in FBL', Other: 'Yes, in another league', Both: 'Yes, in FBL and another league' };
export const EXPERIENCE = ['New', 'Some', 'Veteran'];
const NOTE_MAX = 100;
const OLD_NAMES_MAX = 5;
const PICKS = 3;
const isName = (n) => /^[A-Za-z0-9_]{3,20}$/.test(n);
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const oldNamesOf = (row) => JSON.parse(row?.old_names ?? '[]');
const LIST_MAX = 200;
const CLEARED = 'signups_cleared'; // the last few cleared lists, newest last, so clearing can be undone
const CLEARED_MAX = 5;

export function createSignups({ db, settings = createSettings(db), now = () => Date.now() }) {
  /** The round people sign up for, and whether it's open. Closed until staff open it. */
  const round = async () => ({ season: 'Season 1', open: false, ...(await settings.get('signups')) });

  async function setOpen(open, season = null) {
    const cur = await round();
    const typed = clean(season ?? cur.season).slice(0, 40) || cur.season;
    // "season 1" is the list people are already on, not a new one.
    const known = [cur.season, ...(await db('signups').distinct('round')).map((r) => r.round)].find((r) => r.toLowerCase() === typed.toLowerCase());
    const next = { season: known ?? typed, open };
    await settings.set('signups', next);
    return next;
  }

  /** For /health: open or closed, and since when. */
  async function status() {
    const row = await db('bot_settings').where({ key: 'signups' }).first();
    return { open: (await round()).open, since: row ? Number(row.updated_at) : null };
  }

  const rows = async (season) => db('signups').where({ round: season ?? (await round()).season }).orderBy('created_at', 'desc').orderBy('roblox_user_id');
  const find = async (id) => db('signups').where({ round: (await round()).season, roblox_user_id: String(id) }).first();

  /** Why this account can't sign up, or null. */
  async function blocked(id) {
    const link = await db('account_links').where({ roblox_user_id: String(id) }).first();
    return link?.link_type === 'alt' ? 'This is an alt account. Sign up on your main.' : null;
  }

  /** What the hub's signup page needs for one player. */
  async function view(id) {
    const { season, open } = await round();
    const all = await rows(season);
    const mine = all.find((r) => r.roblox_user_id === String(id));
    const { rated, stars } = await finalRatings(db, season);
    const applied = id ? await application(id) : null;
    return {
      form: 2, // old names, Fielder and owner applications work here
      backups: true, // a signup can name a second position
      open,
      season,
      count: all.length,
      blocked: id ? await blocked(id) : null,
      mine: mine ? { position: mine.position, backup: mine.backup ?? null, experience: mine.experience, note: mine.note, oldNames: oldNamesOf(mine), at: Number(mine.created_at) } : null,
      teams: await ownableTeams(), // the teams an owner application can name
      owner: { mine: applied && { picks: applied.picks, owned: applied.owned, where: applied.where, why: applied.why, roster: applied.roster, at: applied.at } },
      players: all.slice(0, LIST_MAX).map((r) => ({ id: r.roblox_user_id, name: r.player_name, position: r.position, backup: r.backup ?? null, experience: r.experience, stars: stars.get(r.roblox_user_id) ?? null })),
      rated, // the board's star ratings for this season are final
    };
  }

  /** Codes of every team that can be asked for: all of the league's teams, past ones too, except folded ones. */
  async function ownableTeams() {
    const row = await db('league_archive').where({ key: 'league' }).first();
    const past = row ? JSON.parse(row.json).teams ?? {} : {};
    return (await db('teams').whereNotNull('code').orderBy('name')).filter((t) => t.active || !past[t.code]?.folded).map((t) => t.code);
  }

  /**
   * Sign up, or change a signup. Sending the same one twice is safe. Left out, oldNames and backup stay as saved, so an
   * older hub can't wipe them. An empty backup takes it away (Roblox can't send null).
   * byStaff: staff add somebody whose Roblox account can't link Discord. It works while signups are closed too, and
   * never changes a signup that is already there.
   */
  async function add({ user, name, position, experience, note, oldNames, backup } = {}, { byStaff = false } = {}) {
    const { season, open } = await round();
    if (!open && !byStaff) throw new LeagueError('signups_closed', `Signups for ${season} aren't open.`);
    const id = String(user ?? '');
    const player = String(name ?? '').trim();
    if (!/^\d{1,20}$/.test(id)) throw new LeagueError('bad_request', 'Missing user.');
    if (!isName(player)) throw new LeagueError('bad_player', 'Give a valid Roblox username.');
    if (!POSITIONS.includes(position)) throw new LeagueError('bad_request', `Choose a position: ${POSITIONS.join(', ')}.`);
    if (backup && !BACKUPS.includes(backup)) throw new LeagueError('bad_request', `Choose a backup position: ${BACKUPS.join(', ')}.`);
    if (backup && backup === position) throw new LeagueError('bad_request', 'Choose a backup that is different from your position.');
    if (!EXPERIENCE.includes(experience)) throw new LeagueError('bad_request', `Choose your experience: ${EXPERIENCE.join(', ')}.`);
    const text = clean(note);
    if (oldNames !== undefined && oldNames !== null && !Array.isArray(oldNames)) throw new LeagueError('bad_request', 'oldNames must be a list.');
    const typed = new Map((oldNames ?? []).map((n) => String(n ?? '').trim().replace(/^@/, '')).filter(Boolean).map((n) => [n.toLowerCase(), n]));
    typed.delete(player.toLowerCase());
    if (typed.size > OLD_NAMES_MAX) throw new LeagueError('bad_request', `List up to ${OLD_NAMES_MAX} old usernames.`);
    for (const n of typed.values()) if (!isName(n)) throw new LeagueError('bad_player', `"${n.slice(0, 30)}" isn't a Roblox username. They have 3 to 20 letters, numbers or underscores.`);
    if (text.length > NOTE_MAX) throw new LeagueError('bad_request', `Keep the note under ${NOTE_MAX} characters.`);
    const why = await blocked(id);
    if (why) throw new LeagueError('forbidden', why);
    if (!byStaff && !(await db('account_links').where({ roblox_user_id: id }).first())) throw new LeagueError('not_linked', 'Link your Discord first, then sign up.');
    const before = await find(id);
    if (byStaff && before) throw new LeagueError('duplicate', `${before.player_name} is already signed up for ${season}.`);
    const second = backup === undefined ? before?.backup : backup;
    const had = oldNamesOf(before);
    const names = oldNames === undefined || oldNames === null ? had : [...typed.values()];
    const at = now();
    // Someone who plays anywhere needs no backup, and a saved one goes when it becomes the first choice.
    const row = { player_name: player, position, backup: position === 'Anywhere' || second === position ? null : second || null, experience, note: text || null, old_names: JSON.stringify(names), updated_at: at };
    await db.transaction(async (trx) => {
      await trx('signups').insert({ round: season, roblox_user_id: id, created_at: at, ...row }).onConflict(['round', 'roblox_user_id']).merge(row);
      await trx('player_positions').insert({ roblox_user_id: id, position, updated_at: at }).onConflict('roblox_user_id').merge();
    });
    return { season, changed: !!before, oldNames: names, dropped: had.filter((n) => !names.some((x) => x.toLowerCase() === n.toLowerCase())) };
  }

  async function remove(id) {
    const { season } = await round();
    const mine = { round: season, roblox_user_id: String(id) };
    return db.transaction(async (trx) => {
      await trx('owner_applications').where(mine).del();
      return { season, removed: (await trx('signups').where(mine).del()) > 0 };
    });
  }

  // ---------------------------------------------------------------- applying to own a team
  const shape = (r) => r && { id: r.roblox_user_id, name: r.player_name, picks: JSON.parse(r.picks), owned: r.owned, where: r.where_owned, why: r.why, roster: r.roster, at: Number(r.created_at) };
  const application = async (id) => shape(await db('owner_applications').where({ round: (await round()).season, roblox_user_id: String(id) }).first()) ?? null;
  /** Every application for the round, oldest first. For staff. */
  const applications = async () => (await db('owner_applications').where({ round: (await round()).season }).orderBy('created_at').orderBy('roblox_user_id')).map(shape);

  /** Apply, or change an application. It needs a player signup first. */
  async function apply({ user, name, picks, owned, where, why, roster } = {}) {
    const { season, open } = await round();
    if (!open) throw new LeagueError('signups_closed', `Signups for ${season} aren't open.`);
    const id = String(user ?? '');
    const player = String(name ?? '').trim();
    if (!/^\d{1,20}$/.test(id)) throw new LeagueError('bad_request', 'Missing user.');
    if (!isName(player)) throw new LeagueError('bad_player', 'Give a valid Roblox username.');
    const no = await blocked(id);
    if (no) throw new LeagueError('forbidden', no);
    if (!(await find(id))) throw new LeagueError('not_signed_up', 'Sign up as a player first, then apply to own a team.');
    const codes = new Set(await ownableTeams());
    const list = Array.isArray(picks) ? picks.map((p) => String(p).trim().toUpperCase()) : [];
    if (list.length !== PICKS || new Set(list).size !== PICKS) throw new LeagueError('bad_request', `Choose ${PICKS} different teams, your favourite first.`);
    const unknown = list.find((c) => !codes.has(c));
    if (unknown) throw new LeagueError('no_team', `${unknown.slice(0, 10)} isn't a team you can ask for.`);
    if (!Object.hasOwn(OWNED, owned ?? '')) throw new LeagueError('bad_request', 'Say whether you have owned a team before.');
    const text = { where_owned: [clean(where), 100, 'where you owned a team'], why: [clean(why), 300, 'why you should own a team'], roster: [clean(roster), 300, 'who you would want on your team'] };
    for (const [value, max, label] of Object.values(text)) if (value.length > max) throw new LeagueError('bad_request', `Keep ${label} under ${max} characters.`);
    if (!text.why[0]) throw new LeagueError('bad_request', 'Say why you should own a team.');
    const at = now();
    const row = { player_name: player, picks: JSON.stringify(list), owned, where_owned: owned === 'No' ? null : text.where_owned[0] || null, why: text.why[0], roster: text.roster[0] || null, updated_at: at };
    const before = await application(id);
    await db('owner_applications').insert({ round: season, roblox_user_id: id, created_at: at, ...row }).onConflict(['round', 'roblox_user_id']).merge(row);
    return { season, changed: !!before };
  }

  async function unapply(id) {
    const { season } = await round();
    return { season, removed: (await db('owner_applications').where({ round: season, roblox_user_id: String(id) }).del()) > 0 };
  }

  // ---------------------------------------------------------------- clearing the whole list
  const saved = async (q, key) => JSON.parse((await q('bot_settings').where({ key }).first())?.value ?? 'null');
  const count = async (q, table, season) => Number((await q(table).where({ round: season }).count({ c: '*' }).first()).c);
  const sizes = async (q, season) => ({ signups: await count(q, 'signups', season), applications: await count(q, 'owner_applications', season) });

  /** What clearing would cover. Changes nothing. */
  async function clearable() {
    const { season, open } = await round();
    return { season, open, ...(await sizes(db, season)) };
  }

  /**
   * Empty the current round's list. what: 'signups', 'owners' (applications only) or 'all'. seen is what staff were
   * shown by clearable(): if the list isn't that any more, nothing is cleared. Star votes, positions and rosters stay.
   */
  async function clear({ what, seen, by = null }) {
    if (!['signups', 'owners', 'all'].includes(what)) throw new LeagueError('bad_request', 'Choose what to clear.');
    return db.transaction(async (trx) => {
      const season = (await saved(trx, 'signups'))?.season ?? 'Season 1';
      const here = await sizes(trx, season);
      if (season !== seen.season || here.signups !== seen.signups || here.applications !== seen.applications) throw new LeagueError('changed', 'The list has changed since you opened this, so nothing was cleared.');
      const taken = { season, at: now(), by, signups: [], applications: [] };
      for (const [key, table, wanted] of [['signups', 'signups', what !== 'owners'], ['applications', 'owner_applications', what !== 'signups']]) {
        if (!wanted) continue;
        taken[key] = await trx(table).where({ round: season });
        await trx(table).where({ round: season }).del();
      }
      if (!taken.signups.length && !taken.applications.length) throw new LeagueError('empty', 'There was nothing to clear.');
      const kept = [...((await saved(trx, CLEARED)) ?? []), taken].slice(-CLEARED_MAX);
      await trx('bot_settings').insert({ key: CLEARED, value: JSON.stringify(kept), updated_at: now() }).onConflict('key').merge();
      return { season, signups: taken.signups.length, applications: taken.applications.length };
    });
  }

  /** Put back what was cleared last. Whoever has signed up or applied again since keeps the newer one. */
  async function undoClear() {
    return db.transaction(async (trx) => {
      const kept = (await saved(trx, CLEARED)) ?? [];
      const last = kept.pop();
      if (!last) throw new LeagueError('nothing_cleared', "There's no cleared list to put back.");
      const back = { season: last.season, at: last.at, signups: 0, applications: 0, newer: 0 };
      for (const [key, table] of [['signups', 'signups'], ['applications', 'owner_applications']]) {
        for (const row of last[key]) {
          if (await trx(table).where({ round: row.round, roblox_user_id: row.roblox_user_id }).first()) { back.newer++; continue; }
          await trx(table).insert(row);
          back[key]++;
        }
      }
      await trx('bot_settings').where({ key: CLEARED }).update({ value: JSON.stringify(kept), updated_at: now() });
      return back;
    });
  }

  return { round, status, setOpen, rows, find, view, add, remove, apply, unapply, applications, clearable, clear, undoClear };
}
