// Reads the finished-game report FBL's GameDirector builds (Main, "LEAGUE RESULTS REPORT") into the same shape as a
// parsed Discord results post, so both roads end in league.ingestResult.
import { LeagueError } from './league.js';

const bad = (message) => new LeagueError('bad_request', message);
const count = (v) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
};
const award = (a) => (a?.name ? { player: String(a.name).slice(0, 40), line: String(a.line ?? '').slice(0, 200) } : undefined);

/** The arena writes "Season 1", and older ones wrote just "1". Anything else, like "Test Season", has no number. */
export const seasonNumber = (label) => {
  const n = String(label ?? '').match(/^(?:season\s+)?(\d+)$/i);
  return n ? Number(n[1]) : null;
};

export function readGameReport(body) {
  const b = body ?? {};
  const gameId = String(b.gameId ?? '');
  if (!/^[A-Za-z0-9-]{6,32}$/.test(gameId)) throw bad('gameId is missing or not a game ID.');
  if (gameId.startsWith('TEST-')) return { skip: 'test game' };
  const seasonLabel = b.season == null ? null : String(b.season).trim().slice(0, 64);
  if (seasonLabel === 'Scrimmage') return { skip: 'scrimmage' };

  const side = (s, label) => {
    const name = String(s?.name ?? '').trim().slice(0, 64);
    const score = Number(s?.score);
    if (!name || !Number.isInteger(score) || score < 0) throw bad(`${label} needs a name and a score.`);
    return { name, score };
  };
  const home = side(b.home, 'home');
  const away = side(b.away, 'away');
  if (home.name.toLowerCase() === away.name.toLowerCase()) throw bad('Home and away must be different teams.');
  if (!Array.isArray(b.players) || b.players.length > 60) throw bad('players must be a list of at most 60 stat lines.');

  const box = { [away.name]: { players: [] }, [home.name]: { players: [] } };
  for (const p of b.players) {
    // Someone who never had a side (joined and left without playing) has nothing to file.
    const team = p?.side === 'Home' ? home.name : p?.side === 'Away' ? away.name : null;
    const name = String(p?.name ?? '').trim().slice(0, 40);
    if (!team || !name) continue;
    box[team].players.push({
      name,
      id: /^[1-9]\d{0,19}$/.test(String(p.id ?? '')) ? String(p.id) : null,
      min: Math.round((count(p.secs) / 60) * 100) / 100,
      pts: count(p.pts), ast: count(p.ast), sm: count(p.shm), sa: count(p.sha), tka: count(p.tke),
      int: count(p.int), to: count(p.to), sv: count(p.sv), ga: count(p.ga),
    });
  }
  // Forfeits and short teams: the arena names the winner, whatever the score says.
  const kind = b.result?.kind;
  const decided = !kind ? null : kind === 'tie' ? 'TIE' : b.result.winner === 'Home' ? home.name : b.result.winner === 'Away' ? away.name : null;
  if (kind && !decided) throw bad('result needs a winner of Home or Away.');
  const winner = decided ? (decided === 'TIE' ? null : decided) : home.score > away.score ? home.name : away.score > home.score ? away.name : null;
  return {
    gameId,
    seasonLabel,
    season: seasonNumber(seasonLabel),
    teams: [away.name, home.name], // away first, like "Final: A x - y B"
    score: { [away.name]: away.score, [home.name]: home.score },
    overtime: b.overtime === true,
    winner,
    decided,
    forfeit: kind === 'fft',
    awards: { mvp: award(b.awards?.mvp), goalkeeper: award(b.awards?.goalkeeper), defensive: award(b.awards?.defensive) },
    box,
  };
}
