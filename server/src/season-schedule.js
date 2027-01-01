// The season schedule maker: staff describe a season, look at a private draft, and only then put it on /schedule.
// Nothing is saved as a game or posted until they press a button. The planning itself is in season-plan.js.
import crypto from 'node:crypto';
import { LeagueError, notPlayedYet } from './league.js';
import { planSeason } from './season-plan.js';

const DRAFT = 'schedule_draft';
const madeKey = (season) => `schedule_made:${season}`;

export function createSeasonSchedule({ db, league, office, settings, now = () => Date.now(), random = Math.random }) {
  async function seasonNow() {
    const { number } = await league.currentSeason();
    const row = await db('seasons').where({ number }).first();
    return { number, name: row?.name ?? `Season ${number}`, test: !!row?.is_test };
  }

  /** "PHI TOR / NOR, Kyoto Kitsune" -> [['PHI', 'TOR'], ['NOR', 'KYO']]. Empty = every current team in one group. */
  async function readTeams(text) {
    const teams = await league.listTeams();
    if (!String(text ?? '').trim()) return [teams.map((t) => t.code)];
    return String(text).split('/').map((part) => {
      let rest = ` ${part.toLowerCase().replace(/[,;&\s]+/g, ' ').trim()} `;
      const found = [];
      // Full names first, so "New York Knights" isn't read as four codes.
      for (const t of [...teams].sort((a, b) => b.name.length - a.name.length)) {
        const name = ` ${t.name.toLowerCase()} `;
        if (rest.includes(name)) { found.push(t.code); rest = rest.replace(name, ' '); }
      }
      for (const w of rest.split(' ').filter(Boolean)) {
        const t = teams.find((x) => x.code.toLowerCase() === w);
        if (!t) throw new LeagueError('no_team', `There's no team called "${w}". Teams now: ${teams.map((x) => x.code).join(', ')}.`);
        found.push(t.code);
      }
      return found;
    });
  }

  /** Games still to play this season, as Map team -> start times. */
  async function busyTeams(season) {
    const rows = await db('games').where({ season, status: 'scheduled' }).where('starts_at', '>', now()).where(notPlayedYet(db));
    const busy = new Map();
    for (const g of rows) for (const t of [g.home, g.away]) busy.set(t, [...(busy.get(t) ?? []), Number(g.starts_at)]);
    return { busy, count: rows.length };
  }

  /** options: { start, nights, teams, timesEach, timesOther, gamesPerTeam, series, perWeek, perNight, atOnce, skip } */
  async function build(options) {
    const season = await seasonNow();
    const clean = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== null && v !== undefined && v !== ''));
    const { teams, ...rest } = clean;
    const groups = await readTeams(teams);
    const { busy, count } = await busyTeams(season.number);
    const plan = planSeason({ ...rest, groups, busy, now: now(), random });
    const draft = { id: crypto.randomBytes(4).toString('hex'), season, options: clean, groups, already: count, ...plan };
    await settings.set(DRAFT, draft);
    return draft;
  }

  const current = () => settings.get(DRAFT);
  async function draftById(id) {
    const d = await current();
    if (!d || d.id !== id) throw new LeagueError('stale_draft', "That draft was replaced or already used. Run `/schedule draft` to see the latest one.");
    return d;
  }

  async function reshuffle(id) {
    return build((await draftById(id)).options);
  }

  async function discard(id) {
    await draftById(id);
    await settings.set(DRAFT, null);
  }

  /** Put the draft on the schedule. announce = one post in #schedule for the whole season. */
  async function publish(id, { announce = false, actor }) {
    const d = await draftById(id);
    const season = await seasonNow();
    if (season.number !== d.season.number) throw new LeagueError('stale_draft', `This draft is for ${d.season.name}, and the season is now ${season.name}. Build it again.`);
    const active = new Set((await league.listTeams()).map((t) => t.code));
    const gone = d.groups.flat().filter((t) => !active.has(t));
    if (gone.length) throw new LeagueError('stale_draft', `${gone.join(', ')} left the league since this draft. Build it again.`);
    if (d.games[0].at <= now()) throw new LeagueError('stale_draft', "The first game's time has passed. Build it again with a later start.");
    const done = await db.transaction(async (trx) => {
      // Using up the draft first means two people pressing the button can't add the season twice.
      const row = await trx('bot_settings').where({ key: DRAFT }).first();
      const used = row && JSON.parse(row.value)?.id === id && (await trx('bot_settings').where({ key: DRAFT, value: row.value }).update({ value: 'null', updated_at: now() }));
      if (!used) throw new LeagueError('stale_draft', 'Someone else just used this draft.');
      const r = await office.scheduleSeason({ games: d.games, announce, actor, trx });
      const was = await trx('bot_settings').where({ key: madeKey(season.number) }).first();
      const ids = [...(was ? JSON.parse(was.value) : []), ...r.games.map((g) => g.id)];
      await trx('bot_settings').insert({ key: madeKey(season.number), value: JSON.stringify(ids), updated_at: now() }).onConflict('key').merge();
      return r;
    });
    done.tell();
    return { draft: d, games: done.games };
  }

  /** Games the schedule maker added this season that are still to be played. Ones staff moved count too. */
  async function toClear() {
    const season = await seasonNow();
    return { season, games: await office.clearable((await settings.get(madeKey(season.number))) ?? []) };
  }

  async function clear(actor) {
    const season = await seasonNow();
    return office.clearGames({ ids: (await settings.get(madeKey(season.number))) ?? [], actor });
  }

  return { build, current, reshuffle, discard, publish, toClear, clear };
}
