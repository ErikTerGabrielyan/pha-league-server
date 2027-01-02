// The Board of Directors and up rate everyone who signed up, 0 to 5 stars, in the hub. When staff close the vote each
// player's average, to the nearest half star, is their rating for that season.
//
// Kept by signup round ("Season 1"), because people sign up before that season exists. The ratings are written when the
// vote closes if the season is already running, and otherwise when /new-season starts a season with that name.
// Who may vote is asked of Discord, never of the hub.
import { LeagueError } from './league.js';

const key = (s) => String(s ?? '').trim().toLowerCase();
const finalKey = (round) => `star_final:${key(round)}`;
const half = (x) => Math.round(x * 2) / 2;
const exact = (x) => Math.round(x * 100) / 100;
const YES_MS = 60_000, NO_MS = 3 * 60_000, FAIL_MS = 15_000;
const WAIT_MS = 1500; // a slow Discord must not hold up the hub

async function finalOf(db, round) {
  const row = await db('bot_settings').where({ key: finalKey(round) }).first();
  return row ? JSON.parse(row.value) : null;
}

/** A round's finished ratings, as staff have them now: { rated, stars: Map(Roblox ID -> stars) }. rated is false while voting is open. */
export async function finalRatings(db, round) {
  const final = await finalOf(db, round);
  const stars = new Map((final?.players ?? []).map((p) => [p.id, p.stars]));
  if (final?.applied !== undefined) {
    // The season runs on these now, and /rate may have changed one.
    const now = new Map((await db('ratings').where({ season: final.applied })).map((r) => [r.player_key, Number(r.stars)]));
    for (const p of final.players) if (now.has(key(p.name))) stars.set(p.id, now.get(key(p.name)));
  }
  return { rated: !!final, stars };
}

/** Write a closed vote's ratings into its season. onlyNew: not again, so a later /rate is never undone. Returns how many. */
export async function applyStars(db, season, { onlyNew = false } = {}) {
  const final = await finalOf(db, season.name);
  if (!final || (onlyNew && final.applied === season.number)) return 0;
  await db.transaction(async (trx) => {
    const at = Date.now();
    for (const p of final.players) {
      const row = { season: season.number, player_key: key(p.name), player_name: p.name, stars: p.stars, rated_by: 'board vote', rated_at: at };
      await trx('ratings').insert(row).onConflict(['season', 'player_key']).merge();
      await trx('roster').where({ season: season.number }).whereNull('left_at').where((q) => q.where('roblox_user_id', p.id).orWhere('player_key', key(p.name))).update({ stars: p.stars });
    }
    await trx('bot_settings').where({ key: finalKey(season.name) }).update({ value: JSON.stringify({ ...final, applied: season.number }), updated_at: at });
  });
  return final.players.length;
}

export function createStarVotes({ db, league, linking, signups, settings, stats, now = () => Date.now(), waitMs = WAIT_MS }) {
  let ask = null; // set by the bot: Discord user ID -> may they vote?
  const known = new Map(); // Discord user ID -> { ok, until, asking }
  const connect = (fn) => { ask = fn; known.clear(); };

  /** Does Discord say this member is on the board or above? No bot, or no answer, is a no. */
  async function mayVote(discordUserId) {
    if (!ask || !discordUserId) return false;
    const id = String(discordUserId);
    const k = known.get(id) ?? { ok: false, until: 0, asking: null };
    known.set(id, k);
    if (k.until > now()) return k.ok;
    k.asking ??= Promise.resolve()
      .then(() => ask(id))
      .then((ok) => { k.ok = !!ok; k.until = now() + (k.ok ? YES_MS : NO_MS); }, () => { k.ok = false; k.until = now() + FAIL_MS; })
      .finally(() => { k.asking = null; });
    let timer;
    await Promise.race([k.asking, new Promise((r) => { timer = setTimeout(r, waitMs); })]);
    clearTimeout(timer);
    return k.until > now() && k.ok;
  }

  const discordOf = async (user) => (user && linking ? (await linking.getLinkByRoblox(user))?.discordUserId ?? null : null);

  /** Everyone's most recent rating: (id, name) -> { stars, season } or null. Test seasons only count if there is nothing else. */
  async function pastRatings() {
    const book = await stats.starBook();
    const by = new Map();
    const add = (k, season, stars) => { if (!by.has(k)) by.set(k, new Map()); by.get(k).set(Number(season), Number(stars)); };
    for (const r of book.rows) add(key(r.name), r.season, r.stars);
    // The database last: it is newer than the archive, and a rating given by staff wins over an old contract.
    for (const r of await db('roster').whereNotNull('stars').orderBy('joined_at')) {
      add(r.player_key, r.season, r.stars);
      if (r.roblox_user_id) add(`#${r.roblox_user_id}`, r.season, r.stars);
    }
    for (const r of await db('ratings')) add(r.player_key, r.season, r.stars);
    const seasons = new Map((await db('seasons')).map((s) => [Number(s.number), { name: s.name, test: !!s.is_test }]));
    const about = (s) => seasons.get(s) ?? book.season(s);
    return (id, name) => {
      const found = [`#${id}`, ...book.names(id, name).map(key)].flatMap((k) => [...(by.get(k) ?? [])]).map(([s, stars]) => ({ s, stars, ...about(s) }));
      found.sort((a, b) => a.test - b.test || b.s - a.s);
      return found[0] ? { stars: found[0].stars, season: found[0].name } : null;
    };
  }

  async function votes(round) {
    const by = new Map();
    for (const v of await db('star_votes').where({ round })) {
      if (!by.has(v.roblox_user_id)) by.set(v.roblox_user_id, new Map());
      by.get(v.roblox_user_id).set(v.discord_user_id, Number(v.stars));
    }
    return { of: (id) => by.get(String(id)) ?? new Map() };
  }
  const mean = (m) => [...m.values()].reduce((a, x) => a + x, 0) / m.size;

  /** The voting page, or null for anyone who may not vote. Nobody sees an average before giving their own vote. */
  async function view(user) {
    const me = await discordOf(user);
    if (!(await mayVote(me))) return null;
    const { season } = await signups.round();
    const rows = await signups.rows(season);
    const open = !(await finalOf(db, season));
    const all = await votes(season);
    const past = await pastRatings();
    const mineIds = new Set((await linking.getLinksByDiscord(me)).map((l) => String(l.robloxUserId)));
    const voters = new Set(rows.flatMap((r) => [...all.of(r.roblox_user_id).keys()]));
    return {
      season,
      open,
      voters: voters.size,
      players: rows.map((r) => {
        const v = all.of(r.roblox_user_id);
        const mine = v.get(me) ?? null;
        const self = mineIds.has(r.roblox_user_id);
        return { id: r.roblox_user_id, name: r.player_name, position: r.position, backup: r.backup ?? null, experience: r.experience, votes: v.size, mine, self, average: v.size && (mine !== null || !open) ? exact(mean(v)) : null, last: past(r.roblox_user_id, r.player_name)?.stars ?? null };
      }),
    };
  }

  async function rate({ user, playerId, stars } = {}) {
    const me = await discordOf(user);
    if (!me) throw new LeagueError('not_linked', 'Link your Discord first.');
    if (!(await mayVote(me))) throw new LeagueError('forbidden', 'Only the Board of Directors and up rate players.');
    const { season } = await signups.round();
    if (await finalOf(db, season)) throw new LeagueError('bad_request', `The star vote for ${season} has closed.`);
    const id = String(playerId ?? '');
    const row = (await signups.rows(season)).find((r) => r.roblox_user_id === id);
    if (!row) throw new LeagueError('no_player', "That player isn't signed up.");
    if ((await linking.getLinksByDiscord(me)).some((l) => String(l.robloxUserId) === id)) throw new LeagueError('forbidden', "You can't rate yourself.");
    if (typeof stars !== 'number' || !(stars >= 0 && stars <= 5) || half(stars) !== stars) throw new LeagueError('bad_stars', 'Star ratings go from 0 to 5 in half-star steps.');
    const vote = { stars, updated_at: now() };
    await db('star_votes').insert({ round: season, roblox_user_id: id, discord_user_id: me, ...vote }).onConflict(['round', 'roblox_user_id', 'discord_user_id']).merge(vote);
    return `You gave ${row.player_name} ${stars}★.`;
  }

  /** One player's rating: the finished average once the vote closes, and until then their last one. Never the votes. */
  async function ratingOf(id, name) {
    if (!id && !name) return null;
    const { season } = await signups.round();
    const { stars } = await finalRatings(db, season);
    if (stars.has(String(id))) return { stars: stars.get(String(id)), season, final: true };
    const last = (await pastRatings())(id ? String(id) : null, name);
    return last && { ...last, final: false };
  }

  // ---------------------------------------------------------------- for staff
  async function status() {
    const { season } = await signups.round();
    const rows = await signups.rows(season);
    const all = await votes(season);
    return {
      season,
      final: await finalOf(db, season),
      players: rows.map((r) => ({ id: r.roblox_user_id, name: r.player_name, votes: all.of(r.roblox_user_id).size })),
      voters: new Set(rows.flatMap((r) => [...all.of(r.roblox_user_id).keys()])).size,
    };
  }

  async function close() {
    const { season, open: signupsOpen } = await signups.round();
    if (await finalOf(db, season)) throw new LeagueError('bad_request', `The star vote for ${season} is already closed.`);
    const all = await votes(season);
    const rows = await signups.rows(season);
    const players = rows.filter((r) => all.of(r.roblox_user_id).size).map((r) => {
      const v = all.of(r.roblox_user_id);
      return { id: r.roblox_user_id, name: r.player_name, stars: half(mean(v)), exact: exact(mean(v)), votes: v.size };
    }).sort((a, b) => b.exact - a.exact || a.name.localeCompare(b.name));
    if (!players.length) throw new LeagueError('bad_request', 'Nobody has been rated yet.');
    await settings.set(finalKey(season), { season, closedAt: now(), players });
    const { number } = await league.currentSeason();
    const cur = await db('seasons').where({ number }).first();
    const applied = cur && !cur.is_test && key(cur.name) === key(season) ? await applyStars(db, { number, name: season }) : 0;
    return { season, players, applied, signupsOpen, unrated: rows.filter((r) => !all.of(r.roblox_user_id).size).map((r) => r.player_name) };
  }

  async function reopen() {
    const { season } = await signups.round();
    if (!(await finalOf(db, season))) throw new LeagueError('bad_request', `The star vote for ${season} is open.`);
    await db('bot_settings').where({ key: finalKey(season) }).del();
    return season;
  }

  /** Is this Roblox user on the Board of Directors or above? */
  const onBoard = async (user) => mayVote(await discordOf(String(user ?? '')));

  return { connect, mayVote, onBoard, view, rate, ratingOf, status, close, reopen };
}
