// The league's games as pick'ems and fantasy see them: one entry per game, when it locks, who won, and what every
// player's night was worth. A result is its own row in `games` that points at the /schedule entry it was played for;
// here the two are one game under the entry's ID.
import { winnerOf } from '../league.js';
import { fielderPoints, keepingPoints, weekOf } from './rules.js';

const MIN = 60_000;
const PLAYED_IN = 45 * MIN; // a result is stamped at the end of the game; this is about when it began
const LIVE_STALE = 3 * MIN;
const EARLY = 60 * MIN; // how long before its time a live game between the two teams counts as this one
const num = (v) => (v === null || v === undefined ? null : Number(v));

/** stageOf(ms) -> 'season' | 'playoffs' */
export async function readBook(db, { season, now, stageOf }) {
  const rows = await db('games').where({ season });
  const live = (await db.schema.hasTable('live_games')) ? await db('live_games').select('home', 'away', 'status', 'started_at', 'updated_at', 'result_id') : [];
  const startedAt = new Map(live.filter((l) => l.result_id).map((l) => [l.result_id, Number(l.started_at)]));
  const onNow = live.filter((l) => l.status === 'live' && now - Number(l.updated_at) < LIVE_STALE);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const resultOf = new Map(rows.filter((r) => r.schedule_id && byId.has(r.schedule_id)).map((r) => [r.schedule_id, r]));

  const games = [];
  const resultIds = new Map(); // games.id of a result -> our game
  for (const r of rows) {
    if (r.schedule_id && byId.has(r.schedule_id)) continue; // shown as its entry
    const res = resultOf.get(r.id) ?? (['live', 'final'].includes(r.status) ? r : null);
    if (!res && r.status === 'planned') continue; // a week that isn't released is a secret
    const planned = res === r || r.status === 'postponed' ? null : num(r.starts_at);
    let lockAt = planned;
    if (res) {
      // Sent by the arena or read from a post: starts_at is when the result came in. Otherwise it's the start.
      const end = ['game', 'post'].includes(res.source) ? num(res.starts_at) : null;
      const began = startedAt.get(res.id) ?? (end === null ? num(res.starts_at) : end - PLAYED_IN);
      if (planned === null) lockAt = began;
      else if (startedAt.has(res.id)) lockAt = Math.min(planned, began);
      else if (end !== null && end < planned) lockAt = began;
    }
    const at = planned ?? lockAt ?? num(r.starts_at);
    const g = {
      id: r.id, home: r.home, away: r.away, at, lockAt,
      primetime: !!r.primetime,
      postponed: !res && r.status === 'postponed',
      final: res?.status === 'final',
      winner: null, score: null,
      forfeit: !!res?.decided,
      week: weekOf(at), stage: stageOf(at),
    };
    g.started = !g.postponed && (!!res || now >= lockAt || onNow.some((l) => [r.home, r.away].includes(l.home) && [r.home, r.away].includes(l.away) && at - now <= EARLY));
    if (res) {
      resultIds.set(res.id, g);
      const side = (code) => Number(code === res.home ? res.home_score : res.away_score);
      g.score = { [r.home]: side(r.home), [r.away]: side(r.away) };
      if (g.final) g.winner = { home: res.home, away: res.away }[winnerOf(res)] ?? null;
    }
    games.push(g);
  }
  games.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

  // What every player did, one entry per player and game, and one per team for its goalkeeping.
  const lines = [];
  const finals = [...resultIds].filter(([, g]) => g.final);
  const stats = finals.length ? await db('stat_lines').whereIn('game_id', db('games').where({ season, status: 'final' }).select('id')) : [];
  const keeping = new Map();
  const people = await accounts(db);
  for (const l of stats) {
    const g = resultIds.get(l.game_id);
    if (!g) continue;
    if (l.pos === 'GK') {
      const k = `${g.id}|${l.team}`;
      if (!keeping.has(k)) keeping.set(k, { g, team: l.team, rows: [] });
      keeping.get(k).rows.push(l);
      continue;
    }
    const did = ['pts', 'ast', 'sa', 'tka', 'int', 'to'].some((c) => Number(l[c]) > 0);
    if (!Number(l.min) && !did) continue; // on the bench all game
    lines.push({ game: g.id, week: g.week, stage: g.stage, start: g.lockAt, kind: 'F', ...people(l), points: fielderPoints(l) });
  }
  for (const { g, team, rows: gk } of keeping.values()) {
    if (!gk.some((l) => Number(l.sv) + Number(l.ga) + Number(l.min) > 0)) continue;
    lines.push({ game: g.id, week: g.week, stage: g.stage, start: g.lockAt, kind: 'GK', ref: `t:${team}`, points: keepingPoints(gk, g.winner === team) });
  }
  return { at: now, season, games, lines, byId: new Map(games.map((g) => [g.id, g])) };
}

/** Everybody's linked accounts: a game played on an alt counts for the main, and the other way round. */
async function accounts(db) {
  const groups = new Map();
  for (const r of await db('account_links').select('roblox_user_id', 'roblox_username', 'discord_user_id')) {
    const g = groups.get(r.discord_user_id) ?? { ids: [], names: [] };
    g.ids.push(String(r.roblox_user_id));
    g.names.push(String(r.roblox_username).toLowerCase());
    groups.set(r.discord_user_id, g);
  }
  const byId = new Map([...groups.values()].flatMap((g) => g.ids.map((id) => [id, g])));
  const byName = new Map([...groups.values()].flatMap((g) => g.names.map((n) => [n, g])));
  return (l) => {
    const id = l.roblox_user_id ? String(l.roblox_user_id) : null;
    const name = String(l.player_name).toLowerCase();
    const g = id ? byId.get(id) : byName.get(name);
    return { ids: g?.ids ?? (id ? [id] : null), names: [name, ...(g?.names ?? [])] };
  };
}

/** The lines of one fantasy pick: { kind, ref, name }. */
export function linesOf(lines, a) {
  if (a.kind === 'GK') return lines.filter((l) => l.kind === 'GK' && l.ref === a.ref);
  const name = a.name.toLowerCase();
  const id = a.ref.startsWith('n:') ? null : a.ref;
  return lines.filter((l) => l.kind === 'F' && (id && l.ids ? l.ids.includes(id) : l.names.includes(name)));
}
