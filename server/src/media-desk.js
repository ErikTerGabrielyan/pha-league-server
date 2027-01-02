// The media bot: covers actual season games on its own. A matchup preview before each game, a recap with league
// storylines after it, and a roundup every Monday. Off until staff run /media on, and quiet by itself outside a season.
//
// A game is covered when all three are true:
//   1. the current season isn't a test season (/new-season test:true)
//   2. both teams are in the league now
//   3. the result belongs to a game on /schedule (games.schedule_id, see scheduleEntryFor in league.js)
// The arena already keeps back anything it calls a scrimmage or a test. Staff can post a skipped game with /media post.
//
// media_posts remembers each post, so a restart or a result sent twice never posts twice.
import crypto from 'node:crypto';
import path from 'node:path';
import { config } from './config.js';
import { notPlayedYet } from './league.js';
import { gameMessage } from './media.js';
import { createFeatured, weekOf } from './featured.js';
import { dayText } from './season-plan.js';
import { createSettings } from './settings.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const PREVIEW_LEAD_MS = 3 * HOUR;
const RETRY_FOR_MS = 2 * HOUR;
const MAX_TRIES = 3;
const YELLOW = 0xfbe30c;
const TZ = process.env.LEAGUE_TZ || 'America/New_York';

/** League-time day, weekday and hour of a moment. */
export function leagueClock(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday, hour: Number(p.hour) };
}

export function createDesk({ db, league, media, settings = createSettings(db), logger = console, now = () => Date.now(), featured = createFeatured({ db, league, storylines: media.storylines, settings, now }) }) {
  const stories = media.storylines;
  let client = null;
  let timer = null;
  let queue = Promise.resolve();
  // One post at a time, so two quick finals come out in order and Chromium has one job.
  const inTurn = (fn) => {
    const job = queue.then(fn);
    queue = job.catch(() => {});
    return job;
  };

  async function season() {
    const { number } = await league.currentSeason();
    const row = await db('seasons').where({ number }).first();
    return { number, name: row?.name ?? `Season ${number}`, test: !!row?.is_test };
  }

  /** Why this game isn't covered, or null if it is. */
  async function whyNot(g) {
    const s = await season();
    if (s.test) return `${s.name} is a test season`;
    if (Number(g.season) !== s.number) return "it isn't from the current season";
    const active = new Set((await league.listTeams()).map((t) => t.code));
    if (!active.has(g.home) || !active.has(g.away)) return "one of the teams isn't in the league now";
    // A game started from the schedule itself (S31-PHI-TOR-...) has no separate entry.
    if (g.status === 'final' && !g.schedule_id && !/^S\d+-/.test(g.id)) return "it wasn't on the schedule";
    return null;
  }

  // ---------------------------------------------------------------- what was posted
  const getPost = (kind, ref) => db('media_posts').where({ kind, ref }).first();
  async function mark(kind, ref, patch) {
    const row = { ...patch, note: patch.note ? String(patch.note).slice(0, 300) : null, updated_at: now() };
    await db('media_posts').insert({ kind, ref, attempts: 0, ...row }).onConflict(['kind', 'ref']).merge(row);
  }

  /** Send one thing once. build() makes the message; whatever goes wrong is kept for /media status and tried again. */
  async function post(kind, ref, build, { channelId, fingerprint = null, again = false }) {
    const was = await getPost(kind, ref);
    if (was && !again && ['posting', 'posted'].includes(was.status)) return null;
    const attempts = Number(was?.attempts ?? 0) + 1;
    await mark(kind, ref, { status: 'posting', attempts, channel_id: channelId, fingerprint });
    try {
      const message = await build();
      if (!message) throw new Error('there was nothing to post');
      const channel = await client.channels.fetch(channelId);
      const sent = await channel.send({ allowedMentions: { parse: [] }, ...message });
      await mark(kind, ref, { status: 'posted', message_id: sent?.id ?? null });
      logger.log(`[media bot] posted ${kind} ${ref}`);
      return sent ?? true;
    } catch (err) {
      await mark(kind, ref, { status: 'failed', note: err.message });
      logger.warn(`[media bot] ${kind} ${ref}: ${err.message}`);
      return null;
    }
  }

  // ---------------------------------------------------------------- after a game
  /** The recap, with images if they can be made and without them if not. */
  async function recapMessage(gameId) {
    let out;
    try {
      out = await media.renderGame(gameId, { force: true });
    } catch (err) {
      logger.warn(`[media bot] no graphics for ${gameId}, posting the words only: ${err.message}`);
      out = await media.writeUp(gameId);
    }
    return out && gameMessage(out);
  }

  async function fingerprintOf(gameId) {
    const g = await db('games').where({ id: gameId }).first();
    const lines = await db('stat_lines').where({ game_id: gameId }).orderBy('team').orderBy('player_name').orderBy('pos');
    const story = await db('stories').where({ game_id: gameId }).first();
    const facts = [g.home, g.away, g.home_score, g.away_score, g.decided, g.period, story?.player, story?.body, lines.map(({ id: _id, ...l }) => Object.values(l))];
    return crypto.createHash('sha1').update(JSON.stringify(facts)).digest('hex');
  }

  /** From the `final` event. True when this game's post is the media bot's, so the plain recap stays quiet. */
  async function onFinal({ gameId, created }) {
    const { on, channel } = await settings.mediaBot();
    const ref = String(gameId);
    const was = await getPost('recap', ref);
    if (!created) {
      // A corrected result changes the post that's already there. Nothing new goes out.
      if (was?.status !== 'posted') return false;
      await inTurn(() => fixPost(was)).catch((err) => logger.warn(`[media bot] could not correct ${ref}: ${err.message}`));
      return true;
    }
    if (!on || !channel) return false;
    const g = await db('games').where({ id: ref }).first();
    if (!g) return false;
    const reason = await whyNot(g);
    if (reason) {
      if (!was) await mark('recap', ref, { status: 'skipped', note: reason });
      logger.log(`[media bot] skipped ${ref}: ${reason}`);
      return false;
    }
    // A forfeit has no box score and no story to tell. The plain result post covers it.
    if (!(await db('stat_lines').where({ game_id: ref }).first())) {
      await mark('recap', ref, { status: 'skipped', note: 'it has no box score (a forfeit)' });
      return true;
    }
    await inTurn(async () => post('recap', ref, () => recapMessage(ref), { channelId: channel, fingerprint: await fingerprintOf(ref) }));
    return true;
  }

  async function fixPost(was) {
    const print = await fingerprintOf(was.ref);
    if (print === was.fingerprint || !was.message_id) return;
    const message = await recapMessage(was.ref);
    if (!message) return;
    const channel = await client.channels.fetch(was.channel_id);
    const old = await channel.messages.fetch(was.message_id);
    await old.edit({ ...message, attachments: [] });
    await mark('recap', was.ref, { status: 'posted', fingerprint: print });
    logger.log(`[media bot] corrected ${was.ref}`);
  }

  /** /media post: staff post one game by hand, whatever the switch says about it. */
  async function postGame(gameId) {
    const { channel } = await settings.mediaBot();
    if (!channel) return { ok: false, why: 'Pick a channel first with /media on.' };
    const g = await db('games').where({ id: String(gameId), status: 'final' }).first();
    if (!g) return { ok: false, why: "I can't find a finished game with that ID." };
    return inTurn(async () => {
      if ((await getPost('recap', g.id))?.status === 'posted') return { ok: false, why: 'That game is already posted.' };
      const sent = await post('recap', g.id, () => recapMessage(g.id), { channelId: channel, fingerprint: await fingerprintOf(g.id), again: true });
      return sent ? { ok: true, channel } : { ok: false, why: `It didn't post: ${(await getPost('recap', g.id))?.note}` };
    });
  }

  // ---------------------------------------------------------------- before a game
  async function matchupMessage(game) {
    const m = { ...(await stories.matchup(game, { until: now() })), featured: await featured.is(game.id) };
    const A = m.teams[m.away].name, H = m.teams[m.home].name;
    const at = Math.floor(m.startsAt / 1000);
    let file = null;
    try {
      file = await media.renderMatchup(m);
    } catch (err) {
      logger.warn(`[media bot] no matchup graphic: ${err.message}`);
    }
    return {
      content: `**GAME DAY${m.featured ? ', GAME OF THE WEEK' : ''}** · ${A} @ ${H} · <t:${at}:R>`,
      embeds: [
        {
          title: `${A} (${m.sides[m.away].record}) @ ${H} (${m.sides[m.home].record})`,
          description: [`<t:${at}:F>${m.venue ? ` · ${m.venue}` : ''}`, '', ...m.notes.map((n) => `• ${n}`)].join('\n').slice(0, 4000),
          color: YELLOW,
          ...(file ? { image: { url: `attachment://${path.basename(file)}` } } : {}),
          footer: { text: `${config.leagueShort} · ${m.stage}` },
        },
      ],
      files: file ? [{ attachment: file, name: path.basename(file) }] : [],
      allowedMentions: { parse: [] },
    };
  }

  // ---------------------------------------------------------------- the game of the week
  async function featuredMessage(m, { sample = false } = {}) {
    const A = m.teams[m.away].name, H = m.teams[m.home].name;
    const at = Math.floor(m.startsAt / 1000);
    const rec = (c) => (m.sides[c].gp ? ` (${m.sides[c].record}${m.sides[c].place ? `, ${m.sides[c].place}` : ''})` : '');
    let file = null;
    try {
      file = await media.renderFeatured(m, { force: true, sample });
    } catch (err) {
      logger.warn(`[media bot] no game of the week graphic: ${err.message}`);
    }
    return {
      content: `**GAME OF THE WEEK** · ${A} @ ${H} · <t:${at}:R>`,
      embeds: [
        {
          title: `${A}${rec(m.away)} @ ${H}${rec(m.home)}`.slice(0, 256),
          description: [`<t:${at}:F>${m.venue ? ` · ${m.venue}` : ''}`, '', ...(m.top ? ['• First place against second place.'] : []), ...m.notes.map((x) => `• ${x}`)].join('\n').slice(0, 4000),
          color: YELLOW,
          ...(file ? { image: { url: 'attachment://game-of-the-week.png' } } : {}),
          footer: { text: `${config.leagueShort} · ${m.stage}` },
        },
      ],
      files: file ? [{ attachment: file, name: 'game-of-the-week.png' }] : [],
      allowedMentions: { parse: [] },
    };
  }

  const featuredPrint = (m) => crypto.createHash('sha1').update(`${m.id} ${m.startsAt}`).digest('hex');
  /** One post a week. If the pick or its time changes, that post changes too instead of a second one going out. */
  async function postFeatured(channelId) {
    const ref = dayText(weekOf(now()));
    const was = await getPost('featured', ref);
    const m = await featured.current();
    if (!m) {
      if (was?.status === 'posted' && was.message_id && was.fingerprint !== 'off') {
        await editPost(was, 'off', async () => ({ content: '**GAME OF THE WEEK** · That game is off, and there is no other one to pick this week.', embeds: [], files: [] }));
      }
      return;
    }
    if (m.status !== 'scheduled' || m.startsAt <= now()) return;
    const print = featuredPrint(m);
    if (was?.status === 'posted') {
      if (was.fingerprint === print || !was.message_id) return;
      await editPost(was, print, () => featuredMessage(m));
      return;
    }
    // This close to the game, its game day post is out and already says it's the Game of the Week.
    if (m.startsAt - now() > PREVIEW_LEAD_MS && due(was)) await post('featured', ref, () => featuredMessage(m), { channelId, fingerprint: print });
  }
  async function editPost(was, print, build) {
    try {
      const channel = await client.channels.fetch(was.channel_id);
      const old = await channel.messages.fetch(was.message_id);
      await old.edit({ allowedMentions: { parse: [] }, ...(await build()), attachments: [] });
      await mark('featured', was.ref, { status: 'posted', fingerprint: print });
    } catch (err) {
      // Tried a few more times, then left alone: someone may have deleted the post.
      const attempts = Number(was.attempts) + 1;
      await mark('featured', was.ref, { status: 'posted', attempts, note: err.message, ...(attempts > MAX_TRIES ? { fingerprint: print } : {}) });
      throw err;
    }
  }

  // ---------------------------------------------------------------- every Monday
  async function roundupMessage({ until, onlyCovered = true }) {
    const s = await season();
    const since = until - 7 * DAY;
    const inWeek = (await stories.finals(s.number, until)).filter((g) => g.at >= since);
    const only = new Set(inWeek.filter((g) => !onlyCovered || g.schedule_id || /^S\d+-/.test(g.id)).map((g) => g.id));
    const r = only.size ? await stories.roundup({ season: s.number, since, until, only }) : null;
    if (!r) return null;
    let files = [];
    try {
      files = await media.renderRoundup({ until, only });
    } catch (err) {
      logger.warn(`[media bot] no roundup graphics: ${err.message}`);
    }
    const names = files.map((f) => path.basename(f));
    return {
      content: `**THE WEEK IN ${config.leagueShort}**`,
      embeds: [
        {
          title: `${r.games} game${r.games === 1 ? '' : 's'} this week${r.leader ? `, and ${r.leader} are in first` : ''}`.slice(0, 256),
          description: r.notes.join('\n').slice(0, 4000) || undefined,
          color: YELLOW,
          ...(names[0] ? { image: { url: `attachment://${names[0]}` } } : {}),
          footer: { text: `${config.leagueShort} · ${s.name}` },
        },
        ...names.slice(1).map((n) => ({ color: YELLOW, image: { url: `attachment://${n}` } })),
      ],
      files: files.map((f, i) => ({ attachment: f, name: names[i] })),
      allowedMentions: { parse: [] },
    };
  }

  // ---------------------------------------------------------------- the clock
  const retry = (row) => row?.status === 'failed' && Number(row.attempts) < MAX_TRIES && now() - Number(row.updated_at) < RETRY_FOR_MS;
  const due = (row) => !row || retry(row);

  /** Runs every minute: previews that are due, the Monday roundup, and anything that failed a moment ago. */
  async function tick() {
    // The hub and the website show the pick too, so it's made even while the bot's own posts are off.
    await featured.refresh().catch((err) => logger.warn(`[media bot] game of the week: ${err.message}`));
    const { on, channel } = await settings.mediaBot();
    if (!client || !on || !channel) return;
    const s = await season();
    if (s.test) return;

    const soon = await db('games').where({ season: s.number, status: 'scheduled' }).whereBetween('starts_at', [now(), now() + PREVIEW_LEAD_MS]).where(notPlayedYet(db)).orderBy('starts_at');
    for (const g of soon) {
      // A game moved to another day gets a fresh preview; one moved by an hour doesn't.
      const ref = `${g.id}@${leagueClock(Number(g.starts_at)).day}`;
      if (!due(await getPost('preview', ref)) || (await whyNot(g))) continue;
      await inTurn(() => post('preview', ref, () => matchupMessage(g), { channelId: channel }));
    }

    const t = leagueClock(now());
    // Until 6 PM, so a server that was down at noon still posts it, but not once Monday night's games are on.
    if (t.weekday === 'Mon' && t.hour >= 12 && t.hour < 18 && due(await getPost('weekly', t.day))) {
      const until = now();
      const message = await inTurn(() => roundupMessage({ until }));
      if (message) await inTurn(() => post('weekly', t.day, () => message, { channelId: channel }));
      else await mark('weekly', t.day, { status: 'skipped', note: 'no season games in the last 7 days' });
    }

    await inTurn(() => postFeatured(channel)).catch((err) => logger.warn(`[media bot] game of the week: ${err.message}`));

    for (const row of await db('media_posts').where({ kind: 'recap', status: 'failed' })) {
      if (retry(row)) await inTurn(async () => post('recap', row.ref, () => recapMessage(row.ref), { channelId: channel, fingerprint: await fingerprintOf(row.ref) }));
    }
  }

  function start(c, { everyMs = 60_000 } = {}) {
    client = c;
    let busy = false;
    clearInterval(timer);
    timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      await tick().catch((err) => logger.warn(`[media bot] ${err.message}`));
      busy = false;
    }, everyMs);
    timer.unref();
  }

  /** For /media status. */
  async function status() {
    const { on, channel } = await settings.mediaBot();
    const s = await season();
    const last = await db('media_posts').orderBy('updated_at', 'desc').limit(5);
    return { on, channel, season: s, last };
  }

  /** What each kind of post looks like right now, from the newest games. Nothing is sent. */
  // game: a made-up game for the matchup. any: take an older season's game when this one has none (the hub's test panel).
  const preview = (kind, how) => inTurn(() => sample(kind, how));
  async function sample(kind, { game = null, any = false } = {}) {
    const s = await season();
    if (kind === 'featured') {
      if (game) return featuredMessage(await featured.describe(game), { sample: true });
      const picked = await featured.current();
      if (picked) return featuredMessage(picked, { sample: true });
      // No pick yet: the next game shows what the post looks like.
      const next = await db('games').where({ status: 'scheduled' }).where('starts_at', '>', now()).where(notPlayedYet(db)).orderBy('starts_at').first();
      return next ? featuredMessage(await featured.describe(next), { sample: true }) : null;
    }
    if (kind === 'matchup') {
      if (game) return matchupMessage(game);
      const next = await db('games').where({ status: 'scheduled' }).where('starts_at', '>', now()).where(notPlayedYet(db)).orderBy('starts_at').first();
      const last = next ? null : (await stories.finals(s.number)).at(-1);
      return next ? matchupMessage(next) : last ? matchupMessage({ ...last, starts_at: now() + HOUR }) : null;
    }
    let games = (await stories.finals(s.number)).reverse();
    if (!games.length && any) games = await db('games').where({ status: 'final' }).orderBy('starts_at', 'desc').limit(5);
    if (kind === 'weekly') return games.length ? roundupMessage({ until: games[0].at, onlyCovered: false }) : null;
    for (const g of games.slice(0, 5)) {
      const out = await recapMessage(g.id);
      if (out) return out;
    }
    return null;
  }

  return { onFinal, postGame, tick, start, stop: () => clearInterval(timer), status, preview, whyNot, featured };
}
