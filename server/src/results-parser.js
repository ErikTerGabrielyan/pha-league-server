// Reads the "FBL League Results" posts from #league-games (the league's existing stat logger) into game data.
//
// A post is a Discord embed shaped like this:
//   League game - Season Test Season
//   Final: Northern Nightmares 7 - 15 Philadelphia Phantoms
//   Philadelphia Phantoms win            (or "... win in overtime")
//   MVP / Goalkeeper / Defensive fields
//   one field per team with a monospace table:
//     MIN PTS SHM SHA SH% AST TO TKE INT SV GA SV%
//     bobe_rt  20:09  8  8  17  47.1%  1  6  3  9  0  0  -
//     TEAM TOTAL  ...
//     Violations 4 | Timeouts 0
//   footer: Game ID 20261212-010220-0d5832 - logged automatically by the League Server

import { seasonNumber } from './game-report.js';

const TIME = /^\d{1,3}:\d{2}$/;
const INT = /^\d+$/;
const PCT = /^(-|\d+(\.\d+)?%)$/;

/** Flatten a discord.js Embed (or plain embed JSON) into its text parts. */
export function embedParts(embed) {
  const e = embed?.data ?? embed ?? {};
  return {
    author: e.author?.name ?? '',
    title: e.title ?? '',
    description: e.description ?? '',
    fields: (e.fields ?? []).map((f) => ({ name: String(f.name ?? ''), value: String(f.value ?? '') })),
    footer: e.footer?.text ?? '',
  };
}

function minutes(mmss) {
  const [m, s] = mmss.split(':').map(Number);
  return Math.round((m + s / 60) * 100) / 100;
}

/** Parse one team table (the text inside the code block). */
export function parseTeamTable(text) {
  const clean = String(text).replace(/```[a-z]*\n?/gi, ' ').replace(/```/g, ' ');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const players = [];
  let violations = null;
  let timeouts = null;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'Violations' && INT.test(tokens[i + 1] ?? '')) violations = Number(tokens[i + 1]);
    if (tok === 'Timeouts' && INT.test(tokens[i + 1] ?? '')) timeouts = Number(tokens[i + 1]);
    // A player row is: name, MIN, PTS, SHM, SHA, SH%, AST, TO, TKE, INT, SV, GA, SV%
    if (!TIME.test(tokens[i + 1] ?? '')) continue;
    if (/^-+$/.test(tok) || tok === 'TOTAL') continue;
    const r = tokens.slice(i + 1, i + 13);
    if (r.length < 12) continue;
    const [min, pts, shm, sha, shp, ast, to, tke, int, sv, ga, svp] = r;
    if (![pts, shm, sha, ast, to, tke, int, sv, ga].every((x) => INT.test(x)) || !PCT.test(shp) || !PCT.test(svp)) continue;
    players.push({
      name: tok,
      min: minutes(min),
      pts: +pts,
      sm: +shm,
      sa: +sha,
      ast: +ast,
      to: +to,
      tka: +tke,
      int: +int,
      sv: +sv,
      ga: +ga,
    });
    i += 12;
  }
  return { players, violations, timeouts };
}

/**
 * Parse a whole result post. Returns null if the embed isn't a league result.
 * Result: { gameId, seasonLabel, season, teams: [nameA, nameB], score: { [name]: n }, overtime, winner,
 *           awards: { mvp, goalkeeper, defensive }, box: { [name]: { players, violations, timeouts } } }
 */
export function parseResultEmbed(embed) {
  const p = embedParts(embed);
  const all = [p.author, p.title, p.description, ...p.fields.flatMap((f) => [f.name, f.value]), p.footer]
    .join('\n')
    .replace(/\*\*/g, ''); // drop bold markers
  const final = all.match(/Final:\s*(.+?)\s+(\d+)\s*-\s*(\d+)\s+(.+?)\s*(?:\n|$)/);
  if (!final) return null;
  const [, teamA, scoreA, scoreB, teamB] = final;
  const gameId = all.match(/Game ID\s+([A-Za-z0-9-]+)/)?.[1] ?? null;
  const seasonLabel = all.match(/League game\s*-\s*Season\s+(.+?)\s*(?:\n|$)/)?.[1]?.trim() ?? null;
  const seasonNum = seasonNumber(seasonLabel);
  const overtime = /win in overtime|\bOT\b/i.test(all);
  const winner = Number(scoreA) > Number(scoreB) ? teamA : Number(scoreB) > Number(scoreA) ? teamB : null;

  const awards = {};
  for (const f of p.fields) {
    const key = { MVP: 'mvp', Goalkeeper: 'goalkeeper', Defensive: 'defensive' }[f.name.trim()];
    if (key) {
      const [player, ...rest] = f.value.replace(/\*\*/g, '').split('\n');
      awards[key] = { player: player.trim(), line: rest.join(' ').trim() };
    }
  }

  const box = {};
  for (const name of [teamA, teamB]) {
    const field = p.fields.find((f) => f.name.trim() === name);
    if (field) box[name] = parseTeamTable(field.value);
  }
  // Fallback: tables inside the description, in team order.
  if (Object.keys(box).length < 2) {
    const blocks = [...all.matchAll(/```[a-z]*\n?([\s\S]*?)```/gi)].map((m) => m[1]);
    if (blocks.length >= 2) {
      box[teamA] = parseTeamTable(blocks[0]);
      box[teamB] = parseTeamTable(blocks[1]);
    }
  }

  return {
    gameId,
    seasonLabel,
    season: seasonNum,
    teams: [teamA, teamB],
    score: { [teamA]: Number(scoreA), [teamB]: Number(scoreB) },
    overtime,
    winner,
    awards,
    box,
  };
}
