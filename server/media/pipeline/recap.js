// Writes the post-game recap and storylines from the box score.
//
// With Claude credentials available (ANTHROPIC_API_KEY, or an `ant auth login` profile) it asks Claude to write
// them from the stat facts below. Without credentials, or if the call fails, it writes them from templates, so a
// post always goes out. Claude only sees the numbers, so it is told not to invent plays it can't know about.

const MODEL = process.env.FBL_RECAP_MODEL || "claude-opus-5-6";

const pct = (m, a) => (a ? Math.round((m / a) * 1000) / 10 : null);
const sum = (ps, k) => ps.reduce((s, p) => s + (p[k] ?? 0), 0);

/** Everything a writer needs, as plain numbers. No opinions here. */
function gameFacts(d, angles = []) {
  const side = (code) => {
    const ps = d.players[code] ?? [];
    const field = ps.filter((p) => p.pos === "F");
    const keepers = ps.filter((p) => (p.sv ?? 0) + (p.ga ?? 0) > 0);
    const sm = sum(field, "sm"), sa = sum(field, "sa");
    return {
      code, name: d.teams[code].name, score: d.score[code],
      shots: `${sm}-${sa}`, shootingPct: pct(sm, sa),
      assists: sum(ps, "ast"), takeaways: sum(ps, "tka"), interceptions: sum(ps, "int"), turnovers: sum(ps, "to"),
      saves: sum(keepers, "sv"),
      players: field.map((p) => ({ name: p.name, pts: p.pts, ast: p.ast, shots: `${p.sm}-${p.sa}`, shPct: pct(p.sm, p.sa), tka: p.tka, int: p.int, to: p.to, min: p.minText }))
        .sort((a, b) => b.pts - a.pts || b.ast - a.ast),
      goalkeepers: keepers.map((p) => ({ name: p.name, saves: p.sv, goalsAgainst: p.ga, svPct: pct(p.sv, p.sv + p.ga) })),
    };
  };
  const a = side(d.away), h = side(d.home);
  const [w, l] = a.score >= h.score ? [a, h] : [h, a];
  return {
    league: d.league, stage: d.stage, date: d.date, gameId: d.gameId,
    final: `${a.name} ${a.score} - ${h.score} ${h.name}`,
    winner: a.score === h.score ? null : w.name, loser: a.score === h.score ? null : l.name,
    margin: Math.abs(a.score - h.score), overtime: !!d.ot, forfeit: !!d.forfeit,
    awards: d.awards, awardLines: d.awardLines,
    teams: [a, h],
    angles: angles.map((a) => a.text),
  };
}

/** The same game always gets the same words, and different games don't all read alike. */
function pick(list, seed) {
  let h = 7;
  for (const c of String(seed ?? "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

/** No-credentials fallback: plain, accurate, a little hype. angles: [{ text, headline? }], biggest first. */
function templateRecap(f, angles = []) {
  const [a, h] = f.teams;
  const W = f.teams.find((t) => t.name === f.winner) ?? a;
  const L = f.teams.find((t) => t !== W);
  const top = (t) => t.players[0];
  const star = [...a.players, ...h.players].find((p) => p.name === f.awards?.mvp) ?? top(W);
  const finish = f.overtime ? "in overtime" : f.margin >= 8 ? pick(["in a rout", "going away", "and it wasn't close"], f.gameId) : f.margin <= 2 ? pick(["in a nail-biter", "in a tight one", "in a game that could have gone either way"], f.gameId) : "";
  const big = angles.find((a) => a.headline);
  const headline = big ? big.headline : f.winner
    ? `${W.name} ${f.overtime ? "survive" : pick(f.margin >= 8 ? ["roll past", "run over", "cruise past"] : f.margin <= 2 ? ["edge", "hold off", "slip past"] : ["beat", "take down", "get past"], f.gameId)} ${L.name} ${W.score}-${L.score}${f.overtime ? " in OT" : ""}`
    : `${a.name} and ${h.name} draw ${a.score}-${h.score}`;

  const wTopScorer = () => top(W);
  const pl = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
  const starTeam = star && f.teams.find((t) => t.players.includes(star));
  const statLine = (p) => `${pl(p.pts, "point")}${p.ast ? ` and ${pl(p.ast, "assist")}` : ""} on ${p.shots} shooting${p.shPct != null ? ` (${p.shPct}%)` : ""}`;

  const lines = [];
  if (f.forfeit) lines.push(`${W.name} take the win by forfeit.`);
  else if (f.winner) lines.push(`${W.name} beat ${L.name} ${W.score}-${L.score}${finish ? ` ${finish}` : ""}.`);
  if (star && starTeam === W && star === wTopScorer()) lines.push(`${star.name} led the way with ${statLine(star)}.`);
  else if (star && starTeam === W) lines.push(`Game MVP ${star.name} finished with ${statLine(star)}${star.int || star.tka ? `, ${pl(star.tka, "takeaway")} and ${pl(star.int, "interception")}` : ""}.`);
  else if (star) lines.push(`${L.code}'s ${star.name} took MVP honours in the loss with ${statLine(star)}${star.int ? `, plus ${pl(star.int, "interception")}` : ""}.`);
  if (W.shootingPct != null && L.shootingPct != null)
    lines.push(`${W.code} shot ${W.shootingPct}% to ${L.code}'s ${L.shootingPct}%, with ${W.assists} assists to ${L.assists}.`);

  const storylines = [];
  const wTop = top(W), lTop = top(L);
  if (wTop && wTop !== star) storylines.push(`${wTop.name} ${starTeam === W ? "led all scorers" : `paced ${W.code}`} with ${pl(wTop.pts, "point")} on ${wTop.shots} shooting.`);
  else if (lTop && lTop.pts > 0 && lTop !== star) storylines.push(`${lTop.name} kept ${L.code} in it with ${pl(lTop.pts, "point")}.`);
  if (f.awards?.goalkeeper) storylines.push(`Goalkeeper award: ${f.awards.goalkeeper}${f.awardLines?.goalkeeper ? ` (${f.awardLines.goalkeeper})` : ""}.`);
  else {
    const gk = [...W.goalkeepers].sort((x, y) => y.saves - x.saves)[0];
    if (gk && gk.saves) storylines.push(`${gk.name} made ${pl(gk.saves, "save")} in goal for ${W.code}${gk.svPct != null ? ` (${gk.svPct}% SV)` : ""}.`);
  }
  if (f.awards?.defensive) storylines.push(`Defensive award: ${f.awards.defensive}${f.awardLines?.defensive ? ` (${f.awardLines.defensive})` : ""}.`);
  if (W.turnovers + L.turnovers > 0) storylines.push(`Turnovers: ${W.code} ${W.turnovers}, ${L.code} ${L.turnovers}.`);
  // League storylines (streaks, upsets, milestones) say more than another line of the box score.
  const told = angles.map((a) => a.text);
  const names = [...a.players, ...h.players, ...a.goalkeepers, ...h.goalkeepers].map((p) => p.name);
  const fresh = storylines.filter((s) => !names.some((n) => s.includes(n) && told.some((t) => t.includes(n))));
  storylines.splice(0, storylines.length, ...told, ...fresh);
  return { headline, recap: lines.join(" "), storylines: storylines.slice(0, 4), writer: "template" };
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "recap", "storylines"],
  properties: {
    headline: { type: "string", description: "At most 70 characters." },
    recap: { type: "string", description: "2 to 4 sentences." },
    storylines: { type: "array", items: { type: "string" }, description: "2 to 4 short storylines, one sentence each." },
  },
};

const SYSTEM = `You write post-game recaps for FBL, a 4v4 Roblox league sport that mixes handball, hockey and soccer: two teams of field players and a goalkeeper score points by flicking a ball into the goal.
You get the final score and the full box score of one game as JSON. Write for the league's Discord: energetic, like a sports desk, but every claim must come from the numbers you were given.
You don't see play-by-play, so never describe specific plays, timing, momentum swings or comebacks unless the facts state them. Don't invent quotes, injuries, standings or history. Players' pronouns aren't known, so use their name or they/them.
Use player names exactly as written (they are Roblox usernames). Stats: PTS points, AST assists, shots made-attempted, SH% shooting percentage, TKA takeaways, INT interceptions, TO turnovers, SV saves.
headline: punchy, at most 70 characters. recap: 2 to 4 sentences. storylines: 2 to 4 one-sentence angles a fan would care about (a standout line, a goalkeeper, a defensive game, a stat that decided it, the series situation if given).
angles: facts the league's records show about this game, such as streaks, upsets, milestones and comebacks, biggest first. They are true, so lead with the best one and work in others, in your own words. They are the only history, standings or play-by-play you may mention.`;

async function claudeRecap(facts) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: `Game facts:\n${JSON.stringify(facts, null, 1)}` }],
  });
  if (res.stop_reason === "refusal" || res.stop_reason === "schema_enforcement_failed" || res.stop_reason === "max_tokens")
    throw new Error(`recap not usable (stop_reason ${res.stop_reason})`);
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const out = JSON.parse(text);
  return { ...out, storylines: out.storylines.slice(0, 4), writer: res.model };
}

/** Is there any Claude credential the SDK can pick up? */
function haveCredentials() {
  if (process.env.FBL_RECAP_WRITER === "template") return false;
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) return true;
  const fs = require("fs"), os = require("os"), path = require("path");
  return fs.existsSync(path.join(os.homedir(), ".config", "anthropic"));
}

async function writeRecap(data, { angles = [], logger = console } = {}) {
  const facts = gameFacts(data, angles);
  if (haveCredentials()) {
    try {
      return await claudeRecap(facts);
    } catch (e) {
      logger.warn(`Claude recap failed, using the template recap: ${e.message}`);
    }
  }
  return templateRecap(facts, angles);
}

module.exports = { writeRecap, gameFacts, templateRecap };
