// Render post-game graphics from the league database without the bot, e.g. to check a game or the weekly images.
//   node scripts/render-media.js <gameId> [<gameId> ...]   final score, box score, POTG and recap for each game
//   node scripts/render-media.js week | standings          Players of the Week / standings
//   node scripts/render-media.js pick:<season>:<overall>   a draft pick card
// Images go to MEDIA_DIR (default: a media folder next to the SQLite file). Nothing is posted to Discord.
import { openDb } from '../src/db/index.js';
import { createLeague } from '../src/league.js';
import { createMedia } from '../src/media.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const db = await openDb();
const media = createMedia({ db, league: createLeague(db) });
try {
  for (const arg of process.argv.slice(2)) {
    const [kind, season, overall] = arg.split(':');
    const out = arg === 'week' || arg === 'standings' ? await media.renderLeagueImage(arg, { force: true }) : kind === 'pick' ? await media.renderPick(season, overall, { force: true }) : await media.renderGame(arg, { force: true });
    console.log(out ? `${arg}: ${out.dir ?? out.file}${out.recap ? `\n  ${out.recap.headline} [${out.recap.writer}]` : ''}` : `${arg}: nothing to render`);
  }
} finally {
  await require('../media/render.js').close();
  await db.destroy();
}
