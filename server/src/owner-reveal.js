// New owners, revealed one at a time. Staff line up who owns which team, look at the graphics in private and press a
// button when it's time. Until then nothing shows it: the team's owner and their Discord role only change with the post.
//
// ownerCard() works out everything on the two graphics from the league's own history (GET /public/league):
//   owner      the new owner in their team's uniform, with their career and trophies
//   franchise  the team's titles, record, awards and all-time leaders. A team without a past season has none.
// A number the history can't back up is left out, and notes tells staff what is missing before they post.
import { config } from './config.js';
import { LeagueError } from './league.js';
import { listedAs } from './merge-accounts.js';
import { buildProfiles } from './profiles.js';
import { createSignups } from './signups.js';

const key = (s) => String(s ?? '').trim().toLowerCase();
// Most important first: a graphic has room for a few.
const TROPHIES = [
  ['champion', 'Champion'],
  ['mvp', 'MVP', 'Most Valuable Player'],
  ['finals_mvp', 'Finals MVP'],
  ['hall_of_fame', 'Hall of Fame'],
  ['owner', 'Owner of the Year', 'Owner of the Year'],
  ['opoty', 'Offensive Player', 'Offensive Player of the Year'],
  ['dpoty', 'Defensive Player', 'Defensive Player of the Year'],
  ['gkoty', 'Goalkeeper', 'Goalkeeper of the Year'],
  ['all_star', 'All-Star'],
  ['roty', 'Rookie of the Year', 'Rookie of the Year'],
  ['do_it_all', 'Mr. Do It All', 'Mr. Do It All'],
  ['most_improved', 'Most Improved', 'Most Improved Player'],
  ['fourth_man', '4th Man', '4th Man of the Year'],
  ['calvitronic', 'Calvitronic', 'Calvitronic Award'],
  ['oddpegasus', 'OddPegasus', 'OddPegasus Award'],
  ['official', 'Goodest Official', 'Goodest Official'],
];
const byAward = new Map(TROPHIES.filter((t) => t[2]).map(([icon, label, award], i) => [key(award), { icon, label, i }]));

/** feed: league.publicLeague(). owner: { id, name }. Everything the graphics show about one team and its new owner. */
export function ownerCard(feed, code, owner) {
  const team = feed.teams?.[code];
  if (!team) throw new LeagueError('no_team', `There's no team ${code}.`);
  const notes = [];
  const tests = new Set((feed.seasons ?? []).filter((s) => s.test).map((s) => Number(s.n)));
  const real = (s) => !tests.has(Number(s));

  // Titles, awards and the Hall of Fame name the team in words. A team keeps its code when it's renamed, so its names over
  // time are the one it has now and the ones the history was written with (feed.pastNames).
  const names = new Set([team.name, ...(feed.pastNames?.[code] ?? [])].map(key));
  const ours = (name) => names.has(key(name));
  const beaten = (c) => /^Defeated (.+?) (?:\(|\d+-\d+$)/.exec(c.result ?? '')?.[1] ?? null;

  // ---------------------------------------------------------------- the owner
  const profiles = buildProfiles(feed);
  const listed = listedAs(feed, owner.id, owner.name);
  const p = profiles.find({ id: owner.id, name: listed }) ?? profiles.find({ name: listed });
  const same = (n) => p && profiles.find({ name: n }) === p;
  const played = (s) => p?.rows.filter((r) => r.s === Number(s)).map((r) => r.t) ?? [];
  const codeOf = (name) => Object.keys(feed.teams).find((c) => key(feed.teams[c].name) === key(name) || (feed.pastNames?.[c] ?? []).some((n) => key(n) === key(name)));

  const titles = new Set((p?.titles ?? []).map((t) => t.s));
  for (const c of feed.champions ?? []) {
    if (titles.has(Number(c.s)) || feed.champRosters?.[c.s]?.length) continue;
    // No list of who won this one. Being the champion's owner, or Finals MVP while playing for them, settles it.
    const there = played(c.s).includes(codeOf(c.team));
    if (same(c.owner) || ((same(c.mvp) || same(c.coMvp)) && there)) titles.add(Number(c.s));
    else if (there) notes.push(`${p.name} played for ${c.team} in Season ${c.s}, which they won, but the history has no list of that title team. It isn't counted.`);
  }
  const won = new Map();
  const give = (icon, s) => won.set(icon, [...(won.get(icon) ?? []), Number(s)]);
  for (const s of titles) give('champion', s);
  for (const c of feed.champions ?? []) if (same(c.mvp) || same(c.coMvp)) give('finals_mvp', c.s);
  for (const a of p?.awards ?? []) if (byAward.has(key(a.award))) give(byAward.get(key(a.award)).icon, a.s);
  if (p) for (const [s, lists] of Object.entries(feed.allstars ?? {})) if (lists.some((l) => (l.players ?? []).some(same))) give('all_star', s);
  if (p?.hof) won.set('hall_of_fame', []);
  const trophies = TROPHIES.filter(([icon]) => won.has(icon)).map(([icon, label]) => ({ icon, label, seasons: won.get(icon).sort((x, y) => x - y), ...(icon === 'hall_of_fame' && Number(p.hof) ? { note: `Class ${p.hof}` } : {}) }));

  const c = p?.career;
  const stat = (k, label) => c?.[k] > 0 && { label, value: c[k], rank: p.ranks[k] ?? null };
  const career = !c?.seasons ? [] : [{ label: c.seasons === 1 ? 'Season' : 'Seasons', value: c.seasons, rank: null }, ...(p.plays === 'Goalkeeper' ? [stat('sv', 'Saves'), stat('int', 'Interceptions'), stat('ast', 'Assists')] : p.plays === 'Both' ? [stat('pts', 'Points'), stat('sv', 'Saves'), stat('ast', 'Assists')] : [stat('pts', 'Points'), stat('ast', 'Assists'), stat('int', 'Interceptions')])].filter(Boolean);
  const here = [...new Set((p?.rows ?? []).filter((r) => r.t === code && real(r.s)).map((r) => r.s))].sort((a, b) => a - b);
  if (!p) notes.push(`There's no league history for ${owner.name}, so the graphic shows no career. If they played under an old name, combine it with /history first.`);

  // ---------------------------------------------------------------- the team
  const seasons = (feed.seasons ?? []).filter((s) => real(s.n) && Number(s.n) > 0).map((s) => ({ n: Number(s.n), row: s.standings?.find((r) => r.team === code), in: s.teams?.includes(code) })).filter((s) => s.row || s.in);
  const counted = seasons.filter((s) => Number(s.row?.w) + Number(s.row?.l) > 0);
  const missing = seasons.filter((s) => !counted.includes(s)).map((s) => s.n);
  let franchise = null;
  if (seasons.length) {
    const w = counted.reduce((a, s) => a + Number(s.row.w), 0), l = counted.reduce((a, s) => a + Number(s.row.l), 0);
    const pct = (s) => s.row.w / (s.row.w + s.row.l);
    const best = [...counted].sort((a, b) => pct(b) - pct(a) || b.row.w - a.row.w)[0];
    const champs = (feed.champions ?? []).filter((x) => ours(x.team)).map((x) => ({ s: Number(x.s), beat: beaten(x), score: /(\d+-\d+)/.exec(x.result ?? '')?.[1] ?? null, series: /Series/.test(x.result ?? ''), mvp: x.mvp ?? null }));
    const lost = (feed.champions ?? []).filter((x) => ours(beaten(x))).map((x) => Number(x.s));
    const awards = new Map();
    for (const [s, list] of Object.entries(feed.awards ?? {})) {
      for (const a of real(s) ? list : []) {
        const t = ours(a.team) && byAward.get(key(a.award));
        if (t) awards.set(t.icon, { ...t, wins: [...(awards.get(t.icon)?.wins ?? []), { s: Number(s), player: profiles.find({ name: a.player })?.name ?? a.player }] });
      }
    }
    const total = (k) => {
      const all = [...profiles.byKey.values()].map((x) => ({ name: x.name, value: x.rows.filter((r) => r.t === code && real(r.s)).reduce((a, r) => a + r[k], 0) })).sort((a, b) => b.value - a.value)[0];
      return all?.value > 0 ? all : null;
    };
    franchise = {
      seasons: seasons.map((s) => s.n),
      record: counted.length ? { w, l, missing } : null,
      best: best && { s: best.n, w: Number(best.row.w), l: Number(best.row.l) },
      titles: champs.sort((a, b) => a.s - b.s),
      finals: champs.length + lost.length,
      lost,
      awards: [...awards.values()].sort((a, b) => a.i - b.i).map(({ i: _i, ...a }) => ({ ...a, wins: a.wins.sort((x, y) => x.s - y.s) })),
      leaders: [['Points', 'pts'], ['Assists', 'ast'], ['Saves', 'sv']].map(([label, k]) => ({ label, ...total(k) })).filter((x) => x.name),
      hof: (feed.hof ?? []).filter((h) => ours(h.team)).map((h) => h.player),
    };
    if (missing.length) notes.push(`The history has no win-loss record for ${missing.map((n) => `Season ${n}`).join(', ')}, and the graphic says so.`);
  }
  return { code, owner: { id: owner.id ? String(owner.id) : null, name: owner.name, career, trophies, here }, franchise, notes };
}

/**
 * The reveals staff have lined up, one per team. Kept in bot_settings:
 *   { channel, teams: { TOR: { id, name, by, at, postingAt, postedAt } } }
 * postingAt is saved before anything is sent. If it's still there afterwards (a timeout, a restart, a failed save), nobody
 * can tell from here whether the post went out, so staff look at the channel and say which it was: finish() or reveal again.
 */
export function createReveals({ db, league, office, media, settings, now = () => Date.now(), logger = console }) {
  const KEY = 'owner_reveals';
  const busy = new Set(); // teams being posted now, so two presses never post twice
  const saved = async () => ({ channel: '', teams: {}, ...(await settings.get(KEY)) });
  // All teams share one setting, so changes run one after another. change may throw to refuse, and then nothing is saved.
  let queue = Promise.resolve();
  const save = (change) => {
    const job = queue.then(async () => {
      const all = await saved();
      change(all);
      await settings.set(KEY, all);
    });
    queue = job.catch(() => {});
    return job;
  };
  const same = (a, b) => !!a && !!b && a.id === b.id && a.at === b.at;
  const settled = (all, t) => {
    if (busy.has(t.code) && all.teams[t.code]?.postingAt) throw new LeagueError('conflict', `${t.name}'s reveal is being posted right now.`);
    if (all.teams[t.code]?.postingAt) throw new LeagueError('conflict', `I can't tell if ${t.name}'s reveal went out. Open \`/owner-reveal preview\` and settle that first.`);
  };

  /** For somebody who hasn't linked Discord and isn't on a roster: Roblox's own name for the account. */
  async function robloxName(id) {
    if (config.robloxLookup === false) return null;
    try {
      const r = await fetch(`https://users.roblox.com/v1/users/${id}`, { signal: AbortSignal.timeout(5000) });
      return r.ok ? ((await r.json()).name ?? null) : null;
    } catch {
      return null;
    }
  }

  async function lineUp({ team, robloxUserId = null, by = null }) {
    const t = await league.getTeam(team);
    const id = String(robloxUserId ?? (await db('teams').where({ code: t.code }).first()).owner_roblox_id ?? '');
    if (!id) throw new LeagueError('bad_player', `${t.name} has no owner yet, so say who it will be.`);
    if (!/^\d{1,20}$/.test(id)) throw new LeagueError('bad_player', 'A Roblox user ID is only numbers.');
    const name = (await office.nameOf(id)) ?? (await robloxName(id));
    if (!name) throw new LeagueError('no_player', `I can't find the Roblox account ${id}.`);
    await save((all) => {
      settled(all, t);
      all.teams[t.code] = { id, name, by, at: now(), postingAt: null, postedAt: null };
    });
    return t;
  }

  async function remove(team) {
    const t = await league.getTeam(team);
    await save((all) => {
      if (!all.teams[t.code]) throw new LeagueError('not_found', `Nothing is lined up for ${t.name}.`);
      settled(all, t);
      delete all.teams[t.code];
    });
    return t;
  }

  async function entry(team) {
    const t = await league.getTeam(team);
    const r = (await saved()).teams[t.code];
    if (!r) throw new LeagueError('not_found', `Nothing is lined up for ${t.name}. Start with /owner-reveal add.`);
    return { t, r };
  }

  /** Draws the graphics. { team, owner, files, notes, clean }. Call clean() once the files are sent. */
  async function draw(team) {
    const { t, r } = await entry(team);
    const feed = await league.publicLeague();
    feed.pastNames = {};
    for (const n of await db('team_names')) (feed.pastNames[n.code] ??= []).push(n.name_key);
    const card = ownerCard(feed, t.code, { id: r.id, name: r.name });
    const row = await db('teams').where({ code: t.code }).first();
    const current = row.owner_roblox_id ? String(row.owner_roblox_id) : null;
    if (current === r.id && !r.postedAt) card.notes.push(`${r.name} is already set as ${t.name}'s owner, so the hub and their Discord role show it now.`);
    else if (current && current !== r.id) card.notes.push(`${t.name} has another owner now, who loses the team when this is posted.`);
    const other = await db('teams').where({ owner_roblox_id: r.id, active: true }).whereNot({ code: t.code }).first();
    if (other) card.notes.push(`${r.name} also owns ${other.name}.`);
    const { number } = await league.currentSeason();
    const playing = await db('seasons').where({ number }).first();
    if (playing?.is_test && !r.postedAt) card.notes.push(`The league is still on ${playing.name}. Owners revealed now carry over to the next season, unless /new-season is run with clear_owners.`);
    const { season } = await createSignups({ db, settings }).round();
    const { files, inUniform, clean } = await media.renderOwner({ ...card, stage: season });
    if (!inUniform) card.notes.push(`There's no picture of ${r.name} in uniform yet, so a faceless player stands in.`);
    return { team: t, owner: r, files, notes: card.notes, clean };
  }

  /** Make it true: the owner first, then the mark. If this fails, the reveal stays unsettled and finish() tries again. */
  async function complete(t, r) {
    const done = await office.setOwner({ team: t.code, robloxUserId: r.id });
    await save((all) => { if (same(all.teams[t.code], r)) Object.assign(all.teams[t.code], { postingAt: null, postedAt: now() }); });
    return done.previous;
  }

  /** One thing at a time per team. */
  async function alone(t, fn) {
    if (busy.has(t.code)) throw new LeagueError('duplicate', `${t.name}'s reveal is being posted right now.`);
    busy.add(t.code);
    try {
      return await fn();
    } finally {
      busy.delete(t.code);
    }
  }

  /**
   * Post a reveal, then make it true. post(files, { team, owner }) sends it. again: the postingAt of an earlier try that staff
   * checked and say isn't in the channel. Returns { team, owner, previous, problem }: problem is set if the post is up but
   * the owner or the mark couldn't be saved.
   */
  async function reveal(team, post, { again = null } = {}) {
    const { t, r } = await entry(team);
    return alone(t, async () => {
      if (r.postedAt) throw new LeagueError('duplicate', `${t.name}'s reveal is already posted.`);
      const { files, clean } = await draw(t.code);
      try {
        // Checked and marked in one step: staff may have changed who it is, or posted it, while it was being drawn.
        await save((all) => {
          const e = all.teams[t.code];
          if (!same(e, r) || e.postedAt) throw new LeagueError('conflict', `${t.name}'s reveal was changed just now. Look at it again first.`);
          if (e.postingAt && e.postingAt !== again) throw new LeagueError('conflict', `I can't tell if ${t.name}'s reveal went out. Open \`/owner-reveal preview\` and settle that first.`);
          e.postingAt = now();
        });
        try {
          await post(files, { team: t, owner: r });
        } catch (err) {
          // Discord said no, so nothing went out. Anything else (a timeout, a server error) could have gone either way.
          if (err?.status >= 400 && err.status < 500) {
            await save((all) => { if (same(all.teams[t.code], r)) all.teams[t.code].postingAt = null; });
            throw err;
          }
          logger.warn(`[owner reveal] ${t.code} may or may not be posted: ${err.message}`);
          throw new LeagueError('unsure', `I can't tell if it posted (${err.message}). Look in the channel, then open \`/owner-reveal preview\` to finish it or post it again. The owner is as it was.`);
        }
      } finally {
        clean();
      }
      try {
        return { team: t, owner: r, previous: await complete(t, r), problem: null };
      } catch (err) {
        logger.warn(`[owner reveal] ${t.code} is posted but not finished: ${err.message}`);
        return { team: t, owner: r, previous: null, problem: err.message };
      }
    });
  }

  /** Staff saw the post in the channel: make it true without posting again. started: the postingAt they were shown. */
  async function finish(team, started) {
    const { t } = await entry(team);
    return alone(t, async () => {
      const { r } = await entry(team);
      if (!r.postingAt || r.postingAt !== started) throw new LeagueError('conflict', `${t.name}'s reveal was changed just now. Look at it again first.`);
      return { team: t, owner: r, previous: await complete(t, r), problem: null };
    });
  }

  const channel = async () => (await saved()).channel;
  const setChannel = (id) => save((all) => { all.channel = id; });
  return { lineUp, remove, draw, reveal, finish, saved, channel, setChannel };
}
