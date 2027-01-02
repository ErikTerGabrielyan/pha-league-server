// When the team owners can make the draft. Each owner marks the hours they're free on a week in the hub, and staff see
// where those overlap. Staff open and close it with /draft-time. Nothing is decided here: staff pick the time.
//
// Time is counted in half hours since 1970 ("slots"), so every time zone lines up. An answer is its first slot and a
// string with one 0 or 1 per half hour. It belongs to the signup round ("Season 1"), like the star votes.
import { LeagueError } from './league.js';
import { dayText, leagueDay, parseDay } from './season-plan.js';

const KEY = 'draft_times';
const SLOT = 1_800_000;
const DAY = 86_400_000;
export const MAX_DAYS = 7; // what fits on the hub's week
const utc = (day) => Date.parse(`${day}T00:00:00Z`);

/** The times most owners share for the whole draft, best first and never overlapping: [{ at, until, free, missing }]. at is the earliest start, until the latest end. */
export function bestTimes(answers, { from, length, hours, now, most = 3 }) {
  const need = hours * 2;
  const runs = [];
  let run = null;
  for (let i = Math.max(0, Math.ceil(now / SLOT) - from); i + need <= length; i++) {
    const can = answers.filter((a) => a.free && !a.free.slice(i, i + need).includes('0'));
    const key = can.map((a) => a.id).join();
    if (run?.key === key) { run.end = i + need; continue; }
    run = { key, start: i, end: i + need, can };
    if (can.length) runs.push(run);
  }
  runs.sort((a, b) => b.can.length - a.can.length || b.end - b.start - (a.end - a.start) || a.start - b.start);
  const out = [];
  for (const r of runs) {
    if (out.length === most) break;
    if (out.some((o) => r.start < o.end && o.start < r.end)) continue;
    out.push(r);
  }
  return out.map((r) => ({ at: (from + r.start) * SLOT, until: (from + r.end) * SLOT, free: r.can.length, missing: answers.filter((a) => a.free && !r.can.includes(a)).map((a) => a.name) }));
}

export function createDraftTimes({ db, league, office, linking, signups, settings, stars, now = () => Date.now() }) {
  /** { round, open, first, days, hours, at }, or null when nobody asked for this round yet. */
  async function setup() {
    const s = await settings.get(KEY);
    return s && s.round === (await signups.round()).season ? s : null;
  }
  /** The week as slots, wide enough for the same calendar days in every time zone (UTC+14 to UTC-12). */
  const week = (s) => ({ from: (utc(s.first) - 14 * 3_600_000) / SLOT, length: s.days * 48 + 52 });
  const daysOf = (s) => Array.from({ length: s.days }, (_, i) => new Date(utc(s.first) + i * DAY).toISOString().slice(0, 10));

  /**
   * The owners who are asked: [{ id, name, teamId, team, color }]. A test season's owners are made up, so while the league
   * is still on one, only owners revealed for the coming season count.
   */
  async function owners() {
    const { number } = await league.currentSeason();
    const test = !!(await db('seasons').where({ number }).first())?.is_test;
    const shown = test ? (await settings.get('owner_reveals'))?.teams ?? {} : null;
    const by = new Map();
    for (const t of await db('teams').where({ active: true }).whereNotNull('owner_roblox_id').orderBy('name')) {
      const id = String(t.owner_roblox_id);
      if (shown && !(shown[t.code]?.postedAt && String(shown[t.code].id) === id)) continue;
      if (by.has(id)) by.get(id).team += ` and ${t.name}`; // one person, one answer
      else by.set(id, { id, name: (await office.nameOf(id)) ?? t.name, teamId: t.code, team: t.name, color: t.primary_color ?? null });
    }
    return [...by.values()];
  }

  /** The owner behind a Roblox user. Their alts count as them. */
  async function ownerOf(user, list) {
    const link = linking ? await linking.getLinkByRoblox(user) : null;
    const ids = new Set([user, ...(link ? (await linking.getLinksByDiscord(link.discordUserId)).map((l) => String(l.robloxUserId)) : [])]);
    return list.find((o) => o.id === user) ?? list.find((o) => ids.has(o.id)) ?? null;
  }

  /** Each owner with their answer on this week. free is null until they've answered for any of it. */
  async function answers(s, list) {
    const { from, length } = week(s);
    const rows = new Map((await db('draft_times').where({ round: s.round })).map((r) => [r.roblox_user_id, r]));
    return list.map((o) => {
      const r = rows.get(o.id);
      const off = r ? from - Number(r.first_slot) : 0; // staff may have moved the week since
      const free = r && off < r.free.length && off > -length ? Array.from({ length }, (_, i) => r.free[i + off] ?? '0').join('') : null;
      return { ...o, free };
    });
  }

  /** For the hub: null for everybody but the owners and the board, and when there's nothing to show. */
  async function view(user) {
    const s = await setup();
    if (!s || !user) return null;
    const { from, length } = week(s);
    if (s.at ? s.at + DAY < now() : (from + length) * SLOT < now()) return null; // the draft, or the whole week, has been
    const list = await owners();
    const me = await ownerOf(String(user), list);
    const board = (!me || (!s.open && !s.at)) && (await stars.onBoard(user));
    if (!board && (!me || (!s.open && !s.at))) return null; // closed without a time: nothing for the owners to see
    const all = await answers(s, list);
    return {
      open: s.open, at: s.at ?? null, days: daysOf(s), from, length, hours: s.hours,
      me: me?.id ?? null,
      owners: all.map(({ id, name, team, teamId, color, free }) => ({ id, name, team, teamId, color, free })),
      best: bestTimes(all, { from, length, hours: s.hours, now: now() }),
    };
  }

  async function save({ user, from, free }) {
    const s = await setup();
    if (!s?.open) throw new LeagueError('not_open', "League staff aren't asking for draft times right now.");
    const me = await ownerOf(String(user), await owners());
    if (!me) throw new LeagueError('forbidden', 'Only team owners are asked for draft times.');
    const w = week(s);
    if (from !== w.from) throw new LeagueError('season_changed', 'League staff changed the days. Look at the new week and save again.');
    if (typeof free !== 'string' || free.length !== w.length || /[^01]/.test(free)) throw new LeagueError('bad_request', "That week didn't come through. Try again.");
    const row = { first_slot: from, free, updated_at: now() };
    await db('draft_times').insert({ round: s.round, roblox_user_id: me.id, ...row }).onConflict(['round', 'roblox_user_id']).merge(row);
    return free.includes('1') ? 'Your times are saved. You can change them until staff pick the time.' : "Saved. You're down as not free on any of these days.";
  }

  // ---------------------------------------------------------------- for staff
  /** Ask, or change the days or the draft's length. Answers are kept. What's left out stays, or is today, 7 days and 2 hours. */
  async function open({ first = null, days = null, hours = null } = {}) {
    const was = await setup();
    const today = dayText(leagueDay(now()));
    const start = first ? dayText(parseDay(first)) : was && was.first >= today ? was.first : today;
    if (start < today) throw new LeagueError('bad_request', 'The first day has already been.');
    if (utc(start) > utc(today) + 60 * DAY) throw new LeagueError('bad_request', 'Pick a first day in the next 60 days.');
    const s = { round: (await signups.round()).season, open: true, first: start, days: days ?? was?.days ?? MAX_DAYS, hours: hours ?? was?.hours ?? 2, at: null };
    if (!Number.isInteger(s.days) || s.days < 1 || s.days > MAX_DAYS) throw new LeagueError('bad_request', `Ask for 1 to ${MAX_DAYS} days.`);
    if (!Number.isInteger(s.hours) || s.hours < 1 || s.hours > 6) throw new LeagueError('bad_request', 'The draft can take 1 to 6 hours.');
    await settings.set(KEY, s);
    return status();
  }

  /** Stop asking. at: the time staff picked, which the owners then see in the hub. */
  async function close({ at = null } = {}) {
    const s = await setup();
    if (!s) throw new LeagueError('not_open', "Nobody has been asked yet. Start with `/draft-time open`.");
    if (at !== null && !(at > now())) throw new LeagueError('bad_time', 'That time has already been.');
    await settings.set(KEY, { ...s, open: false, at: at ?? s.at ?? null });
    return status();
  }

  async function status() {
    const s = await setup();
    const list = await owners();
    if (!s) return { asked: false, owners: list };
    const all = await answers(s, list);
    return { asked: true, ...s, daysList: daysOf(s), owners: all, best: bestTimes(all, { ...week(s), hours: s.hours, now: now() }) };
  }

  return { view, save, open, close, status };
}
