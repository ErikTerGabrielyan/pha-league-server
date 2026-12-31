// Season signups: players put their name in from the Front Office game, and staff can make that list the draft pool.
// Kept by round label ("Season 1"), not season number, because the archive already has a season numbered 1.
import { LeagueError } from './league.js';
import { createSettings } from './settings.js';

export const POSITIONS = ['Goalkeeper', 'Offense', 'Defense', 'Anywhere']; // the draft hall's own choices
export const EXPERIENCE = ['New', 'Some', 'Veteran'];
const NOTE_MAX = 100;
const LIST_MAX = 200;

export function createSignups({ db, settings = createSettings(db), now = () => Date.now() }) {
  /** The round people sign up for, and whether it's open. Closed until staff open it. */
  const round = async () => ({ season: 'Season 1', open: false, ...(await settings.get('signups')) });

  async function setOpen(open, season = null) {
    const cur = await round();
    const next = { season: String(season ?? cur.season).trim().slice(0, 40) || cur.season, open };
    await settings.set('signups', next);
    return next;
  }

  const rows = async (season) => db('signups').where({ round: season ?? (await round()).season }).orderBy('created_at', 'desc').orderBy('roblox_user_id');
  const find = async (id) => db('signups').where({ round: (await round()).season, roblox_user_id: String(id) }).first();

  /** Why this account can't sign up, or null. */
  async function blocked(id) {
    const link = await db('account_links').where({ roblox_user_id: String(id) }).first();
    if (link?.link_type === 'alt') return 'This is an alt account. Sign up on your main.';
    const team = await db('teams').where({ active: true, owner_roblox_id: String(id) }).first();
    return team ? `You own the ${team.name}, so you don't need to sign up.` : null;
  }

  /** What the hub's signup page needs for one player. */
  async function view(id) {
    const { season, open } = await round();
    const all = await rows(season);
    const mine = all.find((r) => r.roblox_user_id === String(id));
    return {
      open,
      season,
      count: all.length,
      blocked: id ? await blocked(id) : null,
      mine: mine ? { position: mine.position, experience: mine.experience, note: mine.note, at: Number(mine.created_at) } : null,
      players: all.slice(0, LIST_MAX).map((r) => ({ id: r.roblox_user_id, name: r.player_name, position: r.position, experience: r.experience })),
    };
  }

  /** Sign up, or change a signup. Sending the same one twice is safe. */
  async function add({ user, name, position, experience, note } = {}) {
    const { season, open } = await round();
    if (!open) throw new LeagueError('signups_closed', `Signups for ${season} aren't open.`);
    const id = String(user ?? '');
    const player = String(name ?? '').trim();
    if (!/^\d{1,20}$/.test(id)) throw new LeagueError('bad_request', 'Missing user.');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(player)) throw new LeagueError('bad_player', 'Give a valid Roblox username.');
    if (!POSITIONS.includes(position)) throw new LeagueError('bad_request', `Choose a position: ${POSITIONS.join(', ')}.`);
    if (!EXPERIENCE.includes(experience)) throw new LeagueError('bad_request', `Choose your experience: ${EXPERIENCE.join(', ')}.`);
    const text = String(note ?? '').replace(/\s+/g, ' ').trim();
    if (text.length > NOTE_MAX) throw new LeagueError('bad_request', `Keep the note under ${NOTE_MAX} characters.`);
    const why = await blocked(id);
    if (why) throw new LeagueError('forbidden', why);
    const before = await find(id);
    const at = now();
    const row = { player_name: player, position, experience, note: text || null, updated_at: at };
    await db.transaction(async (trx) => {
      await trx('signups').insert({ round: season, roblox_user_id: id, created_at: at, ...row }).onConflict(['round', 'roblox_user_id']).merge(row);
      await trx('player_positions').insert({ roblox_user_id: id, position, updated_at: at }).onConflict('roblox_user_id').merge();
    });
    return { season, changed: !!before };
  }

  async function remove(id) {
    const { season } = await round();
    return { season, removed: (await db('signups').where({ round: season, roblox_user_id: String(id) }).del()) > 0 };
  }

  return { round, setOpen, rows, find, view, add, remove };
}
