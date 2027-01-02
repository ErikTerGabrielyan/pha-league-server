// FBL media: post-game graphics (final score, box score, Player of the Game) with a written recap, plus the weekly
// Players of the Week and standings images. Everything is read from the league database, so it works the same for
// games sent by the arena, read from #league-games or imported with /import-results.
//
// Rendering uses headless Chromium (media/render.js). It starts only when an image is needed and closes when idle.
// If Chromium is missing or crashes, a warning is logged and the API and bot carry on.
//
// Discord posting is OFF unless MEDIA_CHANNEL_ID is set. Staff can always preview the images over HTTP:
//   GET /media/games/:id/final.png | boxscore.png | potg.png | recap.json
//   GET /media/week.png        Players of the Week (best single-game lines of the last 7 days)
//   GET /media/standings.png   current-season standings
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { config } from './config.js';
import { createSettings, cardWanted } from './settings.js';
import { createLogos } from './logos.js';
import { createStats } from './stats.js';
import { createStorylines } from './storylines.js';
import { trophyCase } from './trophies.js';
import { createWatch } from './watch.js';

const require = createRequire(import.meta.url);
const MEDIA_ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'media');
const GAME_FILES = ['final.png', 'boxscore.png', 'potg.png', 'recap.json'];
const WEEK_MS = 7 * 24 * 3600 * 1000;

// Chromium needs a few hundred MB. On a host with less than this in all, images are refused rather than risk the
// host stopping the whole server for running out of memory.
const MIN_MEMORY_MB = 700;
export function memoryLimitMb(detail = memoryDetail()) {
  // Node reports whichever is lower, the hard limit or the soft one. Passing the soft one only slows things down for a
  // moment, and Railway can set it well under what the plan gives, so the hard limit decides.
  if (detail.max) return detail.max;
  const limit = process.constrainedMemory?.() ?? 0;
  return limit > 0 && limit < 2 ** 50 ? Math.round(limit / 1024 / 1024) : null;
}

/** What the host allows and uses, in MB, for /health: the hard limit, the soft one it slows down at, and use now and at most. */
export function memoryDetail(dir = '/sys/fs/cgroup') {
  const mb = (v) => (/^\d+$/.test(v) && Number(v) < 2 ** 50 ? Math.round(Number(v) / 1024 / 1024) : null);
  const read = (...names) => {
    for (const n of names) {
      try {
        return mb(fs.readFileSync(path.join(dir, n), 'utf8').trim());
      } catch {
        /* not on this host */
      }
    }
    return null;
  };
  return {
    max: read('memory.max', 'memory/memory.limit_in_bytes'),
    high: read('memory.high', 'memory/memory.soft_limit_in_bytes'),
    used: read('memory.current', 'memory/memory.usage_in_bytes'),
    peak: read('memory.peak', 'memory/memory.max_usage_in_bytes'),
    server: Math.round(process.memoryUsage.rss() / 1024 / 1024),
  };
}

// A fingerprint of the templates and the pipeline code. Cached images made with an older look are re-rendered.
let looksCache = null;
export function looksVersion() {
  if (looksCache) return looksCache;
  const h = crypto.createHash('sha1');
  for (const sub of ['templates', 'pipeline', 'config']) {
    const d = path.join(MEDIA_ROOT, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).sort()) h.update(f).update(fs.readFileSync(path.join(d, f)));
  }
  return (looksCache = h.digest('hex').slice(0, 12));
}
const stampOk = (file) => {
  try {
    return fs.readFileSync(file, 'utf8').trim() === looksVersion();
  } catch {
    return false;
  }
};

const load = (m) => require(path.join(MEDIA_ROOT, m));

/** Team colors reach the bar template as six-digit hex, which its contrast math needs. */
function barColor(c, fallback) {
  const h = String(c ?? '').replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(h)) return `#${[...h].map((x) => x + x).join('')}`;
  return /^[0-9a-f]{6}$/i.test(h) ? `#${h}` : fallback;
}

/** Where cached images live: next to the SQLite file on the volume, or MEDIA_DIR. */
export function mediaDir() {
  if (config.mediaDir) return config.mediaDir;
  const sqlite = config.sqliteFile;
  if (sqlite && sqlite !== ':memory:') return path.join(path.dirname(path.resolve(sqlite)), 'media');
  return path.resolve('data', 'media');
}

/** Staff's own bar backgrounds. They live beside the cache but can't be drawn again, so pruning leaves them alone. */
export const BACKGROUNDS_DIR = 'bar-backgrounds';
/** The pictures that come with the bars, in media/assets/bar-backgrounds. */
export const PICTURES = { sunset: 'Stadium at sunset', stadium: 'Stadium from above', 'draft-hall': 'Draft hall', 'war-room': 'Draft table', net: 'Net', pitch: 'Field', overhead: 'Field from above', 'empty-seats': 'Empty seats', bench: 'Bench' };

/** Delete the oldest cached folders/files until the cache is under the cap (default 100 MB). */
export function pruneCache(dir = mediaDir(), capBytes = config.mediaCacheBytes) {
  if (!fs.existsSync(dir)) return 0;
  const entries = [];
  const sizeOf = (p) => {
    const st = fs.statSync(p);
    if (!st.isDirectory()) return st.size;
    return fs.readdirSync(p).reduce((s, f) => s + sizeOf(path.join(p, f)), 0);
  };
  for (const name of fs.readdirSync(dir)) {
    if (name === BACKGROUNDS_DIR) continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    entries.push({ p, size: sizeOf(p), at: st.mtimeMs });
  }
  let total = entries.reduce((s, e) => s + e.size, 0);
  let removed = 0;
  for (const e of entries.sort((a, b) => a.at - b.at)) {
    if (total <= capBytes) break;
    fs.rmSync(e.p, { recursive: true, force: true });
    total -= e.size;
    removed++;
  }
  return removed;
}

/** The logos owners picked and staff approved (team-logos.js), by team code. They win over the logos that come with the graphics. */
export async function pickedLogos(db) {
  const rows = await db('teams').join('team_logos', 'team_logos.id', 'teams.logo_picture_id').select('teams.code', 'team_logos.image');
  return Object.fromEntries(rows.map((r) => [r.code, `data:image/png;base64,${Buffer.from(r.image).toString('base64')}`]));
}

export function createMedia({ db, league, logger = console, dir = mediaDir(), renderer = null, recapWriter = null, stats = createStats({ league }), addLogoUrls = createLogos({ logger }) } = {}) {
  const r = () => {
    if (renderer) return renderer;
    const mb = memoryLimitMb();
    if (mb && mb < MIN_MEMORY_MB) throw new Error(`this server only has ${mb} MB of memory, and graphics need ${MIN_MEMORY_MB} MB`);
    const { render } = load('render.js');
    return {
      async render(template, data, ...rest) {
        const picked = data?.teams ? await pickedLogos(db) : {};
        const teams = Object.fromEntries(Object.entries(data?.teams ?? {}).map(([c, t]) => [c, picked[c] ? { ...t, logoUrl: picked[c] } : t]));
        return render(template, data?.teams ? { ...data, teams } : data, ...rest);
      },
    };
  };
  const adapter = () => load('pipeline/from-result.js');
  const writer = () => recapWriter ?? load('pipeline/recap.js');
  const inflight = new Map();
  const storylines = createStorylines({ db, league, logger, watch: createWatch({ league, stats }) });

  async function teamRegistry() {
    const out = {};
    for (const t of await league.listTeams(db, { all: true })) out[t.name.toLowerCase()] = t;
    return out;
  }

  /** The game, rebuilt from the database in the shape the graphics pipeline reads. Null if it isn't final. */
  async function gameResult(gameId) {
    const g = await db('games').where({ id: String(gameId) }).first();
    if (!g || g.status !== 'final') return null;
    const teams = await league.listTeams(db, { all: true });
    const nameOf = (code) => teams.find((t) => t.code === code)?.name ?? code;
    const awayName = nameOf(g.away), homeName = nameOf(g.home);
    const lines = await db('stat_lines').where({ game_id: g.id }).orderBy('id');
    const box = { [awayName]: { players: [] }, [homeName]: { players: [] } };
    for (const team of [g.away, g.home]) {
      const byName = new Map();
      for (const l of lines.filter((x) => x.team === team)) {
        const key = l.player_name.toLowerCase();
        const p = byName.get(key) ?? { name: l.player_name, id: l.roblox_user_id, min: 0, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0 };
        for (const k of ['min', 'pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga']) p[k] += Number(l[k] ?? 0);
        byName.set(key, p);
      }
      box[nameOf(team)].players = [...byName.values()].map((p) => ({ ...p, min: Math.round(p.min * 100) / 100 }));
    }
    // Awards: saved with the game's result story (MVP in player/dek, keeper and defensive in body).
    const story = await db('stories').where({ game_id: g.id }).first();
    const awards = {};
    if (story?.player) awards.mvp = { player: story.player, line: String(story.dek ?? '').replace(/^MVP [^:]*:\s*/, '') };
    for (const para of story?.body ? safeJson(story.body, []) : []) {
      const m = /^(Goalkeeper|Defensive player) of the game: (.+?) \((.*)\)\.$/.exec(para);
      if (m) awards[m[1] === 'Goalkeeper' ? 'goalkeeper' : 'defensive'] = { player: m[2], line: m[3] };
    }
    const season = await db('seasons').where({ number: g.season }).first();
    const winner = league && g.decided ? (g.decided === 'TIE' ? null : nameOf(g.decided)) : Number(g.home_score) > Number(g.away_score) ? homeName : Number(g.away_score) > Number(g.home_score) ? awayName : null;
    return {
      gameId: g.id,
      seasonLabel: season?.name ?? `Season ${g.season}`,
      teams: [awayName, homeName],
      score: { [awayName]: Number(g.away_score), [homeName]: Number(g.home_score) },
      overtime: Number(g.period) > 2,
      winner,
      decided: g.decided ?? null,
      awards,
      box,
      startsAt: Number(g.starts_at ?? g.updated_at),
    };
  }

  /** The template data and the written recap for one game, without any images. Null if there is no box score. */
  async function writeUp(gameId) {
    const data = await gameData(gameId);
    return data && { data, recap: await writer().writeRecap(data, { angles: await storylines.forGame(gameId), logger }), files: [] };
  }

  async function gameData(gameId) {
    const result = await gameResult(gameId);
    // A forfeit has no box score, so there is nothing to draw.
    if (!result || !Object.values(result.box).some((t) => t.players.length)) return null;
    return adapter().toTemplateData(result, { league: config.leagueShort || 'FBL', stage: result.seasonLabel, teams: await teamRegistry(), date: isoDate(result.startsAt) });
  }

  /** Render (or reuse) one game's three images and recap. Returns { dir, data, recap, files } or null. */
  function renderGame(gameId, { force = false } = {}) {
    const key = String(gameId);
    if (inflight.has(key)) return inflight.get(key);
    const job = (async () => {
      const out = path.join(dir, 'games', key.replace(/[^A-Za-z0-9-]/g, ''));
      const have = GAME_FILES.every((f) => fs.existsSync(path.join(out, f))) && stampOk(path.join(out, 'version'));
      if (have && !force) {
        return { dir: out, data: safeJson(fs.readFileSync(path.join(out, 'data.json'), 'utf8'), null), recap: safeJson(fs.readFileSync(path.join(out, 'recap.json'), 'utf8'), null), files: GAME_FILES.slice(0, 3).map((f) => path.join(out, f)), cached: true };
      }
      const data = await gameData(key);
      if (!data) return null;
      fs.mkdirSync(out, { recursive: true });
      const files = [];
      for (const t of ['final', 'boxscore', 'potg']) {
        const file = path.join(out, `${t}.png`);
        await r().render(t, data, file, { avatars: !data.potg?.avatarUrl && config.robloxLookup !== false });
        files.push(file);
      }
      const recap = await writer().writeRecap(data, { angles: await storylines.forGame(key), logger });
      fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(data));
      fs.writeFileSync(path.join(out, 'recap.json'), JSON.stringify(recap, null, 2));
      fs.writeFileSync(path.join(out, 'version'), looksVersion());
      pruneCache(path.join(dir, 'games'));
      return { dir: out, data, recap, files, cached: false };
    })().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  }

  /** Data for the Players of the Week card: the best single-game lines of the last 7 days, one per player, up to 4. */
  async function weekData({ until = Date.now(), days = 7, only = null } = {}) {
    // A league week runs Monday to Sunday, Eastern time: the card covers the week of the latest game up to `until`.
    const played = (g) => Number(g.starts_at ?? g.updated_at); // not when it was last edited or imported
    const finals = (await db('games').where({ status: 'final' })).filter((g) => played(g) <= until && played(g) >= until - (days + 7) * 86400000 && (!only || only.has(g.id)));
    if (!finals.length) return null;
    const { start, end } = etWeek(Math.max(...finals.map(played)));
    const games = finals.filter((g) => played(g) >= start && played(g) < end);
    if (!games.length) return null;
    const teamsList = await league.listTeams(db, { all: true });
    const lines = await db('stat_lines').whereIn('game_id', games.map((g) => g.id));
    const byGame = Object.fromEntries(games.map((g) => [g.id, g]));
    const merged = new Map();
    for (const l of lines) {
      const k = `${l.game_id}|${l.player_name.toLowerCase()}`;
      const p = merged.get(k) ?? { game: l.game_id, team: l.team, name: l.player_name, pos: 'F', min: 0, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0, field: false };
      for (const c of ['min', 'pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga']) p[c] += Number(l[c] ?? 0);
      if (l.pos === 'F') p.field = true;
      merged.set(k, p);
    }
    const score = gameRating; // the same rating the grade comes from (media/templates/lib.js, docs/PER.md)
    const best = new Map();
    for (const p of merged.values()) {
      // A keeper for this card if goalkeeping was most of the game's value (some players split a game between both).
      p.pos = !p.field || 2.5 * p.sv - 1.5 * p.ga > 2.7 * p.pts + 1.6 * (p.ast + p.tka + p.int) - 0.8 * Math.max(0, p.sa - p.sm) ? 'GK' : 'F';
      const s = score(p);
      const prev = best.get(p.name.toLowerCase());
      if (!prev || s > prev.s) best.set(p.name.toLowerCase(), { p, s });
    }
    if (!best.size) return null; // only forfeits
    const top = [...best.values()].sort((a, b) => b.s - a.s).slice(0, 4);
    const teams = {};
    const teamOut = (code) => {
      const t = teamsList.find((x) => x.code === code) ?? { code, name: code };
      const extra = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
      const { code: _c, ...rest } = extra;
      teams[code] = rest;
    };
    const cards = top.map(({ p }, i) => {
      const g = byGame[p.game];
      const opp = p.team === g.home ? g.away : g.home;
      teamOut(p.team);
      teamOut(opp);
      const mine = p.team === g.home ? Number(g.home_score) : Number(g.away_score);
      const theirs = p.team === g.home ? Number(g.away_score) : Number(g.home_score);
      const stat = p.pos === 'GK' ? { pos: 'GK', min: p.min, sv: p.sv, ga: p.ga, ast: p.ast, int: p.int, to: p.to, pts: p.pts, tka: p.tka, sm: p.sm, sa: p.sa } : { pos: 'F', min: p.min, pts: p.pts, ast: p.ast, sm: p.sm, sa: p.sa, tka: p.tka, int: p.int, to: p.to, sv: p.sv, ga: p.ga };
      const side = p.team === g.home ? 'home' : 'away';
      const card = { name: p.name, team: p.team, opp, score: mine, oppScore: theirs, date: usDate(played(g), true), number: i + 1, side, kit: kitOf(p.team, side), p: stat };
      return card;
    });
    // Always in uniform: their own picture in the kit if one was captured, else a faceless player in it (drawn by the template).
    for (const c of cards) {
      const row = await db('roster').whereRaw('lower(player_name) = ?', [c.name.toLowerCase()]).whereNotNull('roblox_user_id').orderBy('joined_at', 'desc').first().catch(() => null);
      const worn = row && inUniform({ id: row.roblox_user_id }, c.team, c.side);
      if (worn) c.uniformUrl = worn.src;
    }
    const cur = await league.currentSeason();
    const srow = await db('seasons').where({ number: cur.number }).first();
    return { league: config.leagueShort || 'FBL', title: 'Players of the Week', subtitle: weekLabel(start, end), teams, cards };
  }

  async function standingsData() {
    const pub = await league.publicLeague();
    const n = pub.league.currentSeason;
    const season = pub.seasons.find((s) => s.n === n);
    if (!season?.standings?.length) return null;
    const teams = {};
    for (const row of season.standings) {
      const t = pub.teams[row.team] ?? { name: row.team };
      const { code: _c, ...rest } = adapter().lookupTeam(t.name, { [String(t.name).toLowerCase()]: { code: row.team, ...t } });
      teams[row.team] = rest;
    }
    // Folded or inactive teams drop out unless they actually played this season.
    const active = new Set((await league.listTeams()).map((t) => t.code));
    const rows = season.standings.filter((s) => active.has(s.team) || Number(s.w) + Number(s.l) > 0).map((s) => ({ team: s.team, w: s.w, l: s.l, conf: s.conf ?? null, gb: s.gb ?? '-', pf: s.pf, pa: s.pa }));
    return { league: config.leagueShort || 'FBL', title: 'Standings', subtitle: season.name ?? `Season ${n}`, teams, groups: [{ name: 'Overall', rows }] };
  }

  /** Weekly images are cached for an hour. kind: 'week' | 'standings'. */
  function renderLeagueImage(kind, { force = false, maxAgeMs = 3600 * 1000 } = {}) {
    const key = `league:${kind}`;
    if (inflight.has(key)) return inflight.get(key);
    const job = (async () => {
      const file = path.join(dir, `${kind}.png`);
      if (!force && fs.existsSync(file) && stampOk(`${file}.version`) && Date.now() - fs.statSync(file).mtimeMs < maxAgeMs) return { file, cached: true };
      const data = kind === 'week' ? await weekData() : await standingsData();
      if (!data) return null;
      await r().render(kind === 'week' ? 'potg-week' : 'standings', data, file, { avatars: config.robloxLookup !== false });
      fs.writeFileSync(`${file}.version`, looksVersion());
      return { file, data, cached: false };
    })().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  }


  /** A place for one drawing, so two made at once (a preview and a real post, say) can't swap pictures. Old ones are deleted. */
  function ownFile(name) {
    pruneCache(path.join(dir, 'cards'), 20 * 1024 * 1024);
    const file = path.join(dir, 'cards', crypto.randomUUID(), name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    return file;
  }

  /** A beat writer's picture (src/writers.js): rankings, wire or mike. The caller deletes it with clean(). */
  async function renderCard(template, data) {
    const teams = {};
    for (const t of await league.listTeams(db, { all: true })) {
      const { code: _c, ...rest } = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
      teams[t.code] = rest;
    }
    const file = ownFile(`${template}.png`);
    const clean = () => fs.rmSync(path.dirname(file), { recursive: true, force: true });
    try {
      await r().render(template, { ...data, league: config.leagueShort, teams }, file, { avatars: false });
    } catch (err) {
      clean();
      throw err;
    }
    return { file, clean };
  }

  /** The card shown before a game. Not cached: the records on it change with every result. */
  async function renderMatchup(m, template = 'matchup') {
    const teams = {};
    for (const code of [m.away, m.home]) {
      const t = m.teams[code];
      const { code: _c, ...rest } = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
      teams[code] = rest;
    }
    const file = ownFile(`${template}.png`);
    await r().render(template, { ...m, league: config.leagueShort || 'FBL', teams }, file, { avatars: false });
    return file;
  }

  /**
   * The Game of the Week (src/featured.js). m: featured.current(). Drawn again when anything on it changes, or with force.
   * sample: for previews, in a file of its own so the public picture stays the real pick.
   */
  function renderFeatured(m, { force = false, sample = false } = {}) {
    const file = path.join(dir, sample ? 'featured-sample.png' : 'featured.png');
    const sides = { [m.away]: 'away', [m.home]: 'home' };
    // The uniform pictures count too, so a new one is drawn in as soon as it's here.
    const worn = Object.entries(sides).map(([code, side]) => inUniform(m.sides[code].star, code, side));
    const stamp = `${looksVersion()} ${crypto.createHash('sha1').update(JSON.stringify([m, worn])).digest('hex')}`;
    if (!sample && !force && fs.existsSync(file) && fs.existsSync(`${file}.version`) && fs.readFileSync(`${file}.version`, 'utf8') === stamp) return Promise.resolve(file);
    // The picture is public, so many people can ask for the same new one at once: they all wait for one drawing.
    const key = `featured:${file}:${stamp}`;
    if (inflight.has(key)) return inflight.get(key);
    const job = (async () => {
      const teams = {}, avatars = {}, kits = {};
      for (const code of [m.away, m.home]) {
        const t = m.teams[code];
        const { code: _c, ...rest } = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
        teams[code] = rest;
        // Always in uniform: their own picture in the kit, or else a faceless player the template draws in it. Never the
        // avatar in its own clothes.
        kits[code] = kitOf(code, sides[code]);
        avatars[code] = inUniform(m.sides[code].star, code, sides[code])?.src ?? null;
      }
      await r().render('featured', { ...m, league: config.leagueShort || 'FBL', teams, avatars, kits }, file, { avatars: false, timeout: 60_000 }); // drawing two figures takes a few seconds
      if (!sample) fs.writeFileSync(`${file}.version`, stamp);
      return file;
    })().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  }

  /**
   * The graphic for one new owner (src/owner-reveal.js): { file, inUniform, clean }. It lives apart from the
   * pictures /media serves, since nobody outside staff may see it before the reveal. Each drawing has a folder of its own, so
   * a preview never changes a picture that is being posted. clean() deletes it.
   */
  async function renderOwner(card) {
    const t = (await league.listTeams(db, { all: true })).find((x) => x.code === card.code);
    const { code: _c, ...team } = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
    const own = path.join(MEDIA_ROOT, 'assets', 'logos', `${t.code}.webp`);
    team.logoUrl = (await logoOf(t)) ?? (fs.existsSync(own) ? `../assets/logos/${t.code}.webp` : undefined);
    const worn = inUniform(card.owner, t.code, 'home', undefined, 'reveal');
    const [face] = worn || config.robloxLookup === false ? [null] : await load('avatars.js').headshots([{ id: card.owner.id, name: card.owner.name }]);
    const data = { ...card, teams: { [t.code]: team }, avatar: worn?.src ?? null, kit: kitOf(t.code, 'home'), face };
    const out = path.join(dir, 'owner-reveals', crypto.randomUUID());
    const clean = () => fs.rmSync(out, { recursive: true, force: true });
    const file = path.join(out, `${t.code}-owner.png`);
    try {
      fs.mkdirSync(out, { recursive: true });
      await r().render('owner', data, file, { avatars: false, timeout: 60_000 }); // a drawn figure takes a few seconds
    } catch (err) {
      clean();
      throw err;
    }
    return { file, inUniform: !!worn, clean };
  }

  /** The two images of the weekly roundup: Players of the Week from these games, and the standings. */
  async function renderRoundup({ until, only }) {
    const files = [];
    for (const [template, name, data] of [['potg-week', 'roundup-week.png', await weekData({ until, only })], ['standings', 'roundup-standings.png', await standingsData()]]) {
      if (!data) continue;
      const file = ownFile(name);
      await r().render(template, data, file, { avatars: config.robloxLookup !== false });
      files.push(file);
    }
    return files;
  }

  /** Who owns a team, by Roblox username: linked account, then a known player, then Roblox itself. */
  async function ownerName(teamCode) {
    const t = await db('teams').where({ code: teamCode }).first();
    const id = t?.owner_roblox_id;
    if (!id) return null;
    const link = await db('account_links').where({ roblox_user_id: id }).first().catch(() => null);
    if (link?.roblox_username) return link.roblox_username;
    const pl = await db('players').where({ roblox_user_id: id }).first().catch(() => null);
    if (pl?.roblox_username) return pl.roblox_username;
    if (config.robloxLookup === false) return null;
    try {
      const r = await fetch(`https://users.roblox.com/v1/users/${id}`);
      return r.ok ? (await r.json()).name ?? null : null;
    } catch {
      return null;
    }
  }

  /** Data for one draft pick card: the pick, the team, its owner and the player's all-time profile. */
  async function pickData(season, overall, given = null) {
    const row = given ?? await db('draft_picks').where({ season: Number(season), overall: Number(overall) }).first();
    if (!row) return null;
    const teamsList = await league.listTeams(db, { all: true });
    const t = teamsList.find((x) => x.code === row.team) ?? { code: row.team, name: row.team };
    const { code: _c, ...team } = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
    const { buildProfiles } = await import('./profiles.js');
    const feed = await league.publicLeague();
    const prof = buildProfiles(feed).find({ id: row.roblox_user_id, name: row.player_name });
    const pref = row.roblox_user_id ? await db('player_positions').where({ roblox_user_id: row.roblox_user_id }).first().catch(() => null) : null;
    const lastRow = prof?.rows?.length ? [...prof.rows].sort((a, b) => b.s - a.s)[0] : null;
    const perRound = (await league.listTeams()).length; // teams drafting now, not every team in the history
    const inRound = Number(row.overall) - (Number(row.round) - 1) * perRound;
    const srow = await db('seasons').where({ number: Number(season) }).first();
    const owner = await ownerName(row.team);
    const player = {
      name: row.player_name,
      stars: row.stars === null ? null : Number(row.stars),
      position: pref?.position ?? null,
      plays: prof?.plays ?? null,
      lastTeam: lastRow?.t && lastRow.t !== 'FA' && lastRow.t !== row.team ? lastRow.t : null,
      career: prof?.career ?? null,
      ranks: prof?.ranks ?? {},
      awards: prof?.awards ?? [],
      titles: prof?.titles ?? [],
      allStar: prof?.allStar ?? 0,
      hof: prof?.hof ?? null,
    };
    const short = (s) => feed.seasons?.find((x) => Number(x.n) === Number(s))?.short ?? `S${s}`;
    player.trophies = prof ? trophyCase({
      titles: prof.titles.map((x) => short(x.s)),
      awards: [...prof.finalsMvp.map((s) => ({ award: 'Finals MVP', season: short(s) })), ...prof.awards.map((x) => ({ award: x.award, season: short(x.s) }))],
      allStars: prof.allStars.map(short),
      hof: prof.hof,
    }) : [];
    const pose = poseFor(row.player_name);
    if (pose) player.avatarUrl = pose;
    return {
      league: config.leagueShort || 'FBL',
      stage: `${srow?.name ?? `Season ${season}`} Draft`,
      season: Number(season),
      overall: Number(row.overall),
      round: Number(row.round),
      pickInRound: inRound >= 1 && inRound <= perRound ? inRound : null,
      team: row.team,
      teams: { [row.team]: team },
      owner: owner ? { name: owner, role: 'Owner' } : null,
      player,
    };
  }

  /** Render one pick card, cached per pick. */
  function renderPick(season, overall, { force = false } = {}) {
    const key = `pick:${season}:${overall}`;
    if (inflight.has(key)) return inflight.get(key);
    const job = (async () => {
      const file = path.join(dir, 'draft', `${Number(season)}-${Number(overall)}.png`);
      const row = await db('draft_picks').where({ season: Number(season), overall: Number(overall) }).first();
      if (!row) return null;
      // A pick can be undone and made again for someone else, so the card remembers whose it is.
      const stamp = `${looksVersion()} ${row.team} ${row.roblox_user_id ?? ''} ${row.player_name}`;
      const made = fs.existsSync(`${file}.version`) ? fs.readFileSync(`${file}.version`, 'utf8') : null;
      if (!force && fs.existsSync(file) && made === stamp) return { file, cached: true };
      const data = await pickData(season, overall);
      if (!data) return null;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await r().render('pick', data, file, { avatars: config.robloxLookup !== false });
      fs.writeFileSync(`${file}.version`, stamp);
      pruneCache(path.join(dir, 'draft'));
      return { file, data, cached: false };
    })().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  }

  /** A card for a pick that isn't saved, for the test panel. row looks like one from draft_picks. The caller deletes the file. */
  async function renderPickSample(row) {
    const data = await pickData(row.season, row.overall, row);
    const file = path.join(dir, 'draft-samples', `${crypto.randomUUID()}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await r().render('pick', data, file, { avatars: config.robloxLookup !== false });
    return { file, data };
  }

  function teamLook(t) {
    const x = adapter().lookupTeam(t.name, { [t.name.toLowerCase()]: t });
    // The league's own name for the team, split where its city ends. A renamed team may have no known city.
    const city = x.city && t.name.startsWith(`${x.city} `) ? x.city : '';
    return { code: t.code, city, name: t.name.slice(city.length).trim(), primary: barColor(t.primary, '#2d2d2d'), secondary: barColor(t.secondary, '#f4f4f2'), ...(x.logoUrl ? { logoUrl: x.logoUrl } : {}) };
  }

  /** A team's logo as a data URI, or null while it has none to show. */
  async function logoOf(t) {
    const own = t.picture && (await db('team_logos').where({ id: t.picture }).first('image')); // the one its owner picked
    if (own) return `data:image/png;base64,${Buffer.from(own.image).toString('base64')}`;
    if (!t.logo || config.robloxLookup === false) return null;
    try {
      const { teams: [x] } = await addLogoUrls({ teams: [{ logo: t.logo }] });
      const res = x.logoUrl && (await fetch(x.logoUrl, { signal: AbortSignal.timeout(5000) }));
      return res?.ok ? `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}` : null;
    } catch {
      return null;
    }
  }

  /** The picture for one Transfer Portal post (portal.js), or a player on the trade block (kind "block", trade-block.js): { kind, team, note, background, card }. The caller deletes it. */
  async function renderPortal({ kind, team, note, background, card }) {
    const look = (config.robloxLookup !== false && load('avatars.js')) || { headshots: async (list) => list.map(() => null) };
    const data = { kind, logo: config.leagueShort.toUpperCase() === 'FBL', note, background: background.startsWith('pic:') ? { src: `../assets/post-backgrounds/${background.slice(4)}.jpg` } : background };
    if (kind !== 'lfp') {
      const [avatar] = await look.headshots([{ id: card.playerId, name: card.name }], { body: true });
      Object.assign(data, { player: card.name, avatar, stars: card.stars, position: card.position, backup: card.backup, stats: card.stats, honors: card.stats.honors, trophies: card.stats.trophies });
      if (team) data.team = teamLook((await league.listTeams(db, { all: true })).find((x) => x.code === team)); // the trade block
    } else {
      const t = (await league.listTeams(db, { all: true })).find((x) => x.code === team);
      const club = teamLook(t);
      const faces = await look.headshots([card.owner, ...card.people].filter(Boolean));
      if (card.owner) data.owner = { ...card.owner, face: faces.shift() };
      Object.assign(data, { team: { ...club, logoUrl: (await logoOf(t)) ?? club.logoUrl }, positions: card.positions, record: card.record, place: card.place, placeOf: card.placeOf, people: card.people.map((p, i) => ({ ...p, face: faces[i] })) });
    }
    const file = path.join(dir, 'portal', `${crypto.randomUUID()}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await r().render('portal', data, file, { avatars: false, scale: 1 });
    return file;
  }

  /**
   * Bars for #transactions, one per move, stacked in one image. moves: [{ type, player, robloxUserId, team, from,
   * role, round, pick, season, background }] with team objects. background: { look } for a built-in one, or
   * { file, recolor } for an image, which takes the team's colors unless recolor is false.
   * Every call gets a file of its own, so two moves at once can't swap pictures. The caller deletes it.
   */
  async function renderBars(moves) {
    const teams = {};
    const teamOut = (t) => {
      if (!t) return null;
      teams[t.code] = teamLook(t);
      return t.code;
    };
    const faces = config.robloxLookup === false ? [] : await load('avatars.js').headshots(moves.map((m) => ({ id: m.robloxUserId, name: m.player })));
    const backgroundOut = ({ look = 'breakaway', file, recolor = true } = {}) => {
      if (file) return { src: `data:image/${path.extname(file).slice(1).replace('jpg', 'jpeg')};base64,${fs.readFileSync(file).toString('base64')}`, recolor };
      return PICTURES[look] ? { src: `../assets/bar-backgrounds/${look}.jpg`, recolor } : look;
    };
    const bars = moves.map((m, i) => {
      const team = teamOut(m.team), from = teamOut(m.from);
      return { id: `bar${i}`, type: m.type, player: m.player, avatar: faces[i] ?? null, background: backgroundOut(m.background), team, from, to: team, role: m.role ?? null, round: m.round ?? null, pick: m.pick ?? null, season: m.season ?? null };
    });
    const file = path.join(dir, 'bars', `${crypto.randomUUID()}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await r().render('move', { logo: config.leagueShort.toUpperCase() === 'FBL', teams, bars }, file, { avatars: false });
    return file;
  }

  return { renderCard, renderBars, renderPortal, storylines, writeUp, renderMatchup, renderFeatured, renderOwner, renderRoundup, gameResult, renderGame, weekData, standingsData, renderLeagueImage, pickData, renderPick, renderPickSample, dir };
}

/** The Discord message for one game: an embed with the final score image and the box score and POTG beside it. */
export function gameMessage(rendered) {
  const { data, recap, files } = rendered;
  const a = data.away, h = data.home;
  const winner = data.score[a] === data.score[h] ? null : data.score[a] > data.score[h] ? a : h;
  const color = parseInt(String((winner && (data.teams[winner].accent || data.teams[winner].secondary)) || '#fbe30c').replace('#', ''), 16) || 0xfbe30c;
  return {
    content: `**FINAL${data.ot ? ' (OT)' : ''}** · ${data.teams[a].name} ${data.score[a]} - ${data.score[h]} ${data.teams[h].name}`,
    embeds: [
      {
        title: String(recap.headline).slice(0, 256),
        description: `${recap.recap}\n\n${recap.storylines.map((s) => `• ${s}`).join('\n')}`.slice(0, 4000),
        color,
        ...(files.length ? { image: { url: 'attachment://final.png' } } : {}),
        footer: { text: `${data.league} · ${data.stage} · Game ID ${data.gameId}` },
      },
    ],
    files: files.map((f) => ({ attachment: f, name: path.basename(f) })),
    allowedMentions: { parse: [] },
  };
}

/** The Discord message for one draft pick: the card, with a line naming the pick. */
export function pickMessage(rendered) {
  const { data, file } = rendered;
  const team = data.teams[data.team];
  const c = data.player.career;
  const line = c?.gp ? `${c.seasons} season${c.seasons === 1 ? '' : 's'} · ${c.gp} games · ${c.pts} pts · ${c.ast} ast` : 'New to the league';
  return {
    content: `**Round ${data.round}, pick ${data.overall}** · The ${team.name} select **${data.player.name}**`,
    embeds: [
      {
        color: parseInt(String(team.accent || team.secondary || '#fbe30c').replace('#', ''), 16) || 0xfbe30c,
        description: line,
        image: { url: `attachment://${path.basename(file)}` },
        footer: { text: `${data.league} · ${data.stage}` },
      },
    ],
    files: [{ attachment: file, name: path.basename(file) }],
    allowedMentions: { parse: [] },
  };
}

/**
 * Hook media into the bot. Called next to wireOfficeEvents.
 * On every final: refresh the cached images, and post to the recaps channel (/posts, or MEDIA_CHANNEL_ID) only the
 * first time a game becomes final and never for /import-results backfills. No channel = nothing is posted. Errors are logged here and never escape.
 */
export function wireMedia(client, { office, league, db, logger = console, media = null, settings = createSettings(db), desk = null, plainPick = async () => {} } = {}) {
  const m = media ?? createMedia({ db, league, logger });
  office?.events?.on('final', ({ gameId, created, backfill } = {}) => {
    (async () => {
      // A season game the media bot covers gets its own post, so the plain recap stays quiet.
      if (!backfill && (await desk?.onFinal({ gameId, created }))) return;
      const channelId = created && !backfill ? await settings.channel('recaps') : '';
      // Only spend a render now if we're posting or replacing an image someone already looked at.
      const cached = fs.existsSync(path.join(m.dir, 'games', String(gameId ?? '').replace(/[^A-Za-z0-9-]/g, '')));
      if (!channelId && !cached) return;
      const rendered = await m.renderGame(gameId, { force: true });
      if (!rendered || !channelId) return;
      const channel = await client.channels.fetch(channelId);
      await channel.send(gameMessage(rendered));
      logger.log(`[media] posted graphics for ${gameId}`);
    })().catch((err) => logger.warn(`[media] ${gameId}: ${err.message}`));
  });

  // Draft night: a card for each pick the hall saves (live mode only; practice picks never reach the server).
  office?.events?.on('transaction', (ev = {}) => {
    if (ev.kind !== 'draft' || !ev.overall || !cardWanted(ev)) return;
    (async () => {
      const channelId = await settings.channel('picks');
      if (!channelId) return;
      const instead = await settings.cardReplacesPost(ev);
      try {
        const season = ev.result?.season ?? (await league.currentSeason()).number;
        const out = await m.renderPick(season, ev.overall, { force: true });
        if (!out) throw new Error('that pick is not saved any more');
        const channel = await client.channels.fetch(channelId);
        await channel.send(pickMessage(out));
        logger.log(`[media] posted draft pick ${ev.overall}`);
      } catch (err) {
        // The card was standing in for the plain post, so the pick still has to be announced.
        if (instead) await plainPick(ev);
        throw err;
      }
    })().catch((err) => logger.warn(`[media] draft pick ${ev.overall}: ${err.message}`));
  });
  return m;
}

/** Express routes for previews. Never renders for a game that isn't final. */
export function mediaRoutes(app, media, logger = console, featured = null) {
  const send = (res, file) => res.set('Cache-Control', 'public, max-age=300').sendFile(path.resolve(file));
  app.get('/media/games/:id/:file', async (req, res) => {
    const file = String(req.params.file);
    if (!GAME_FILES.includes(file) || !/^[A-Za-z0-9-]{1,32}$/.test(req.params.id)) return res.status(404).json({ error: 'not_found' });
    try {
      const out = await media.renderGame(req.params.id);
      if (!out) return res.status(404).json({ error: 'not_found', message: 'No final game with a box score under that ID.' });
      send(res, path.join(out.dir, file));
    } catch (err) {
      logger.warn(`[media] preview ${req.params.id}: ${err.message}`);
      res.status(503).json({ error: 'media_unavailable', message: 'Graphics are not available right now.' });
    }
  });
  app.get('/media/draft/:season/:overall.png', async (req, res) => {
    const season = Number(req.params.season), overall = Number(req.params.overall);
    if (!Number.isInteger(season) || !Number.isInteger(overall) || season < 0 || overall < 1 || overall > 999) return res.status(404).json({ error: 'not_found' });
    try {
      const out = await media.renderPick(season, overall);
      if (!out) return res.status(404).json({ error: 'not_found', message: 'No saved pick there.' });
      send(res, out.file);
    } catch (err) {
      logger.warn(`[media] draft ${season}/${overall}: ${err.message}`);
      res.status(503).json({ error: 'media_unavailable', message: 'Graphics are not available right now.' });
    }
  });
  app.get('/media/game-of-the-week.png', async (_req, res) => {
    try {
      const m = await featured?.current();
      if (!m) return res.status(404).json({ error: 'not_found', message: 'There is no Game of the Week right now.' });
      send(res, await media.renderFeatured(m));
    } catch (err) {
      logger.warn(`[media] game of the week: ${err.message}`);
      res.status(503).json({ error: 'media_unavailable', message: 'Graphics are not available right now.' });
    }
  });
  for (const kind of ['week', 'standings']) {
    app.get(`/media/${kind}.png`, async (req, res) => {
      try {
        const out = await media.renderLeagueImage(kind);
        if (!out) return res.status(404).json({ error: 'not_found', message: kind === 'week' ? 'No games in the last 7 days.' : 'No standings yet.' });
        send(res, out.file);
      } catch (err) {
        logger.warn(`[media] ${kind}: ${err.message}`);
        res.status(503).json({ error: 'media_unavailable', message: 'Graphics are not available right now.' });
      }
    });
  }
}

/**
 * A player's picture in their team's uniform: media/assets/uniforms/<TEAM>/<Roblox user id>-<home|away>.webp, made with
 * scripts/cut-captures.py. Without one for this side, the team's other uniform. size: so a replaced picture is noticed.
 * pose: one made for a certain graphic (<id>-home-reveal.webp) comes first, if there is one.
 */
export function inUniform(player, code, side, root = path.join(MEDIA_ROOT, 'assets', 'uniforms'), pose = null) {
  if (!/^\d+$/.test(String(player?.id ?? '')) || !/^\w+$/.test(code)) return null;
  for (const kit of [...(pose ? [`${side}-${pose}`] : []), side, side === 'home' ? 'away' : 'home']) {
    const name = `${code}/${player.id}-${kit}.webp`;
    const size = fs.statSync(path.join(root, name), { throwIfNoEntry: false })?.size;
    if (size) return { src: `../assets/uniforms/${name}`, size };
  }
  return null;
}
/** The flat picture of a team's home or away kit, or null for a team without one. */
function kitOf(code, side) {
  const kits = require(path.join(MEDIA_ROOT, 'config', 'teams.json'))[code]?.kits;
  const kit = kits?.[side] ?? kits?.home;
  return kit ? `../assets/jerseys/${kit}.png` : null;
}
function poseFor(name) {
  const d = path.join(MEDIA_ROOT, 'assets', 'renders', String(name).toLowerCase());
  const pose = ['throw_side', 'stride_hold', 'arm_up'].find((f) => fs.existsSync(path.join(d, `${f}.png`)));
  return pose ? `../assets/renders/${String(name).toLowerCase()}/${pose}.png` : null;
}
function safeJson(s, dflt) {
  try {
    return JSON.parse(s);
  } catch {
    return dflt;
  }
}
/** One game's rating, the same formula as FBL.rating in media/templates/lib.js. */
function gameRating(p) {
  const miss = Math.max(0, (p.sa || 0) - (p.sm || 0));
  const v = 2.7 * p.pts + 1.6 * (p.ast + p.tka + p.int) - 1.6 * p.to - 0.8 * miss + 2.5 * p.sv - 1.5 * p.ga;
  return v * Math.sqrt(20 / Math.max(p.min || 20, 5));
}
const ET = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function etParts(ms) {
  const o = Object.fromEntries(ET.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +o.year, m: +o.month, d: +o.day, wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(o.weekday), h: +o.hour, min: +o.minute };
}
/** Midnight Eastern at the start of a calendar day, as a time. */
function etMidnight(y, m, d) {
  const t = Date.UTC(y, m - 1, d, 5); // midnight in winter; 1 am in summer, fixed below
  return t - etParts(t).h * 3600000;
}
/** The Monday-to-Sunday week (Eastern) holding ms: start and end as times, end exclusive. */
function etWeek(ms) {
  const e = etParts(ms);
  const day = (k) => { const x = new Date(Date.UTC(e.y, e.m - 1, e.d + k)); return etMidnight(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()); };
  return { start: day(-e.wd), end: day(7 - e.wd) };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function weekLabel(start, end) {
  const a = etParts(start), b = etParts(end - 1);
  return a.m === b.m ? `${MONTHS[a.m - 1]} ${a.d}\u2013${b.d}` : `${MONTHS[a.m - 1]} ${a.d} \u2013 ${MONTHS[b.m - 1]} ${b.d}`;
}
const isoDate = (ms) => new Date(ms || Date.now()).toISOString().slice(0, 10);
const usDate = (ms, eastern = false) => {
  if (eastern) { const e = etParts(ms || Date.now()); return `${e.m}/${e.d}/${e.y}`; }
  const d = new Date(ms || Date.now());
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
};
export { WEEK_MS, etWeek, weekLabel, gameRating };
