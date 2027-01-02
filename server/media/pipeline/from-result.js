// Turns a finished FBL game into the JSON the graphics templates read.
//
// Accepts either of the two shapes the League Server already handles:
//   1. the arena's GameDirector report, as POSTed to /v1/results ({ gameId, home, away, players: [...] })
//   2. the parsed shape that readGameReport / parseResultEmbed return ({ gameId, teams, score, box, awards })
// Both end up as the same template data, so the bot can call this from either road.

const fs = require("fs");
const path = require("path");

const TEAMS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config", "teams.json"), "utf8"));

const n = (v) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0;
};

/** Arena report -> parsed shape (mirrors server/src/game-report.js readGameReport). */
function fromArenaReport(b) {
  const away = { name: String(b.away?.name ?? "").trim(), score: n(b.away?.score) };
  const home = { name: String(b.home?.name ?? "").trim(), score: n(b.home?.score) };
  const box = { [away.name]: { players: [] }, [home.name]: { players: [] } };
  for (const p of b.players ?? []) {
    const team = p?.side === "Home" ? home.name : p?.side === "Away" ? away.name : null;
    const name = String(p?.name ?? "").trim();
    if (!team || !name) continue;
    box[team].players.push({
      name, id: p.id ? String(p.id) : null,
      min: Math.round((n(p.secs) / 60) * 100) / 100,
      pts: n(p.pts), ast: n(p.ast), sm: n(p.shm), sa: n(p.sha), tka: n(p.tke), int: n(p.int), to: n(p.to), sv: n(p.sv), ga: n(p.ga),
    });
  }
  const kind = b.result?.kind;
  const decided = !kind ? null : kind === "tie" ? "TIE" : b.result.winner === "Home" ? home.name : away.name;
  const winner = decided ? (decided === "TIE" ? null : decided) : home.score > away.score ? home.name : away.score > home.score ? away.name : null;
  const award = (a) => (a?.name ? { player: String(a.name), line: String(a.line ?? "") } : undefined);
  return {
    gameId: String(b.gameId ?? ""),
    seasonLabel: b.season == null ? null : String(b.season),
    teams: [away.name, home.name],
    score: { [away.name]: away.score, [home.name]: home.score },
    overtime: b.overtime === true,
    winner, decided, forfeit: kind === "fft",
    awards: { mvp: award(b.awards?.mvp), goalkeeper: award(b.awards?.goalkeeper), defensive: award(b.awards?.defensive) },
    box,
  };
}

function toParsed(input) {
  if (input && Array.isArray(input.players) && input.home && input.away) return fromArenaReport(input);
  if (input && input.box && Array.isArray(input.teams)) return input;
  throw new Error("Not a game result: expected an arena report or a parsed result.");
}

/** Find a team by full name or code; unknown teams get a neutral look so a new team never breaks a post. */
function lookupTeam(name, registry = null) {
  const lower = String(name).toLowerCase();
  // The league database knows the current names, codes and colours; teams.json adds the arena jerseys.
  const live = registry && (registry[lower] || Object.values(registry).find((t) => t.code?.toLowerCase() === lower));
  if (live) {
    const extra = TEAMS[live.code] || {};
    const pick = (k) => live[k] || extra[k];
    return { code: live.code, name: live.name, city: pick("city"), nick: pick("nick"), primary: pick("primary") || "#222222", secondary: pick("secondary") || "#fbe30c", accent: pick("secondary") || "#fbe30c", ...(extra.jersey ? { jersey: extra.jersey } : {}), ...(extra.logoUrl ? { logoUrl: extra.logoUrl } : {}) };
  }
  for (const [code, t] of Object.entries(TEAMS)) {
    if (t.name.toLowerCase() === lower || code.toLowerCase() === lower) return { code, ...t };
  }
  const words = String(name).trim().split(/\s+/);
  const code = (words.length > 1 ? words.map((w) => w[0]).join("") : String(name).slice(0, 3)).toUpperCase().slice(0, 3);
  return { code, name, city: words.slice(0, -1).join(" ") || name, nick: words.at(-1), primary: "#222222", secondary: "#fbe30c", accent: "#fbe30c" };
}

const mmss = (min) => {
  const s = Math.round((min ?? 0) * 60);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A goalkeeper is someone who only kept goal: saves or goals against, and no field stats. */
function toPlayer(p) {
  const kept = (p.sv ?? 0) + (p.ga ?? 0) > 0;
  const field = (p.pts ?? 0) + (p.sa ?? 0) + (p.ast ?? 0) + (p.tka ?? 0) + (p.int ?? 0) + (p.to ?? 0) > 0;
  const out = { name: p.name, pos: kept && !field ? "GK" : "F", min: p.min, minText: mmss(p.min) };
  if (out.pos === "GK") return { ...out, sv: p.sv ?? 0, ga: p.ga ?? 0, ast: p.ast ?? 0, tka: p.tka ?? 0, int: p.int ?? 0, to: p.to ?? 0 };
  Object.assign(out, { pts: p.pts ?? 0, ast: p.ast ?? 0, sm: p.sm ?? 0, sa: p.sa ?? 0, tka: p.tka ?? 0, int: p.int ?? 0, to: p.to ?? 0 });
  if (kept) Object.assign(out, { sv: p.sv ?? 0, ga: p.ga ?? 0 }); // rotated into goal: box score shows a second GK row
  if (p.id) out.userId = p.id;
  return out;
}

/**
 * parsed/arena result -> template data for final, boxscore and potg.
 * opts: { league, stage, venue, neutral, date, teams } (teams: { lowercaseName: { code, name, primary, secondary } } from the DB)
 */
function toTemplateData(input, opts = {}) {
  const r = toParsed(input);
  const [awayName, homeName] = r.teams;
  const away = lookupTeam(awayName, opts.teams);
  const home = lookupTeam(homeName, opts.teams);
  const byName = { [awayName]: away.code, [homeName]: home.code };
  const players = {};
  for (const [name, code] of Object.entries(byName)) players[code] = (r.box?.[name]?.players ?? []).map(toPlayer);

  const strip = ({ code, ...t }) => t;
  const award = (k) => r.awards?.[k]?.player;
  const mvp = award("mvp");
  const mvpTeam = mvp && Object.keys(players).find((c) => players[c].some((p) => p.name === mvp));
  // No MVP award (forfeit, short game): fall back to the top scorer on the winning side.
  const winCode = r.winner ? byName[r.winner] : null;
  const fallback = () => {
    const pool = players[winCode ?? away.code] ?? [];
    const best = [...pool].sort((a, b) => (b.pts ?? 0) - (a.pts ?? 0))[0];
    return best ? { team: winCode ?? away.code, name: best.name } : null;
  };

  const potg = mvpTeam ? { team: mvpTeam, name: mvp } : fallback();
  // A posed 3D render of the player, if one has been made (assets/renders/<username>/), beats the flat headshot.
  if (potg) {
    const dir = path.join(__dirname, "..", "assets", "renders", potg.name.toLowerCase());
    const pose = ["throw_side", "stride_hold", "arm_up"].find((f) => fs.existsSync(path.join(dir, `${f}.png`)));
    if (pose) potg.avatarUrl = `../assets/renders/${potg.name.toLowerCase()}/${pose}.png`;
  }

  return {
    league: opts.league ?? "FBL",
    stage: opts.stage ?? r.seasonLabel ?? "Regular Season",
    venue: opts.venue ?? "League Server",
    neutral: opts.neutral ?? false,
    date: opts.date ?? gameDate(r.gameId),
    gameId: r.gameId,
    away: away.code,
    home: home.code,
    teams: { [away.code]: strip(away), [home.code]: strip(home) },
    score: { [away.code]: r.score[awayName], [home.code]: r.score[homeName] },
    ot: !!r.overtime,
    forfeit: !!r.forfeit,
    potg,
    awards: { mvp: award("mvp"), goalkeeper: award("goalkeeper"), defensive: award("defensive") },
    awardLines: { mvp: r.awards?.mvp?.line, goalkeeper: r.awards?.goalkeeper?.line, defensive: r.awards?.defensive?.line },
    players,
  };
}

/** Game IDs start with the date: 20261212-015316-0d5832. */
function gameDate(id) {
  const m = /^(\d{4})(\d{2})(\d{2})-/.exec(String(id ?? ""));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : new Date().toISOString().slice(0, 10);
}

module.exports = { toTemplateData, toParsed, lookupTeam };
