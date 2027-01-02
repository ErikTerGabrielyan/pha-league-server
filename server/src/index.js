// Entry point: opens the database, starts the game API and (if a token is set) the Discord bot.
import { config, requireGameKey } from './config.js';
import { createBackups } from './backup.js';
import { openDb } from './db/index.js';
import { createLinking } from './linking.js';
import { createApi } from './api.js';
import { createLeague } from './league.js';

requireGameKey();
const backups = createBackups();
try {
  backups.onStart();
} catch (err) {
  console.error(`[backup] could not save a copy before starting: ${err.message}`);
}
const db = await openDb();

// First start: load teams, the current rosters and the season history from seed/league.json.
{
  const { refreshFromSeed } = await import('./db/import-league.js');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const fromServer = (f) => path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), f);
  const seed = fromServer(config.seedFile);
  // Also re-runs when seed/league.json has changed since the last import (for example new history),
  // which refreshes teams, seasons and the archive but keeps rosters and transactions made since.
  if (fs.existsSync(seed)) {
    const data = JSON.parse(fs.readFileSync(seed, 'utf8'));
    const liveFile = config.seedLiveFile ? fromServer(config.seedLiveFile) : null;
    const live = liveFile && fs.existsSync(liveFile) ? JSON.parse(fs.readFileSync(liveFile, 'utf8')) : null;
    await refreshFromSeed(db, data, { live, log: (m) => console.log(`[db] ${m}`) });
  }
}
const linking = createLinking(db);
const league = createLeague(db);
const { createOffice } = await import('./office.js');
const { createHub } = await import('./hub.js');
const { createDraft } = await import('./draft.js');
const office = createOffice(db, league, linking);
const { createSettings } = await import('./settings.js');
const { createSignups } = await import('./signups.js');
const settings = createSettings(db);
const signups = createSignups({ db, settings });
const { createMedia, memoryDetail } = await import('./media.js');
const { createStats } = await import('./stats.js');
const { createFeatured } = await import('./featured.js');
const stats = createStats({ league });
const media = createMedia({ db, league, stats });
const featured = createFeatured({ db, league, storylines: media.storylines, settings });
const hub = createHub({ db, league, office, linking, signups, stats, featured });
const draft = createDraft({ db, league, office, settings, signups });
const { createLiveFeed } = await import('./live-feed.js');
const live = createLiveFeed(db);

const { healthStatus } = await import('./bot/check-setup.js');
const { gameTimesOn } = await import('./reminders.js');
const { barsStatus } = await import('./bot/move-bars.js');
let bot = null;
const { createDesk } = await import('./media-desk.js');
const desk = createDesk({ db, league, media, settings, featured });
const { createWriters } = await import('./writers.js');
const writers = createWriters({ db, league, media, settings });
const { createLogos } = await import('./logos.js');
const { createTestPosts } = await import('./bot/test-posts.js');
const testPosts = createTestPosts({ client: () => bot, league, media, settings, desk });
let play = null;
if (config.playGames) {
  const { migratePlay } = await import('./db/play-schema.js');
  const { createPlay } = await import('./play/index.js');
  await migratePlay(db);
  play = createPlay({ db, league, linking, stats });
  play.start();
}
let analytics = null;
let drawing = null;
if (config.advancedStats) {
  const { createAnalytics, migrateAnalytics } = await import('./analytics/index.js');
  await migrateAnalytics(db);
  analytics = createAnalytics({ db, league, stats });
  const { createDrawing } = await import('./analytics/draw.js');
  drawing = createDrawing({ league, db });
  // New games are also worked out when somebody looks. This saves them even if nobody does.
  setInterval(() => analytics.sync().catch((err) => console.error(`[analytics] ${err.message}`)), 10 * 60_000).unref();
}
const app = createApi({ analytics, play, testPosts, addLogoUrls: config.robloxLookup ? createLogos() : undefined, linking, league, hub, draft, live, gameApiKey: config.gameApiKey, publicCorsOrigin: config.publicCorsOrigin, resultsSeason: config.resultsSeason, status: () => ({ ...healthStatus(bot, { backups }), memory: memoryDetail(), ...(barsStatus() ? { moveBars: barsStatus() } : {}), ...(gameTimesOn() === null ? {} : { gameTimes: gameTimesOn() ? 'on' : 'off' }) }), signupStatus: signups.status, onFinal: (g) => office.announceFinal(g), onRestore: async (r) => (bot ? (await import('./bot/restore-log.js')).postRestore(bot, settings, r) : false), media, featured });
app.listen(config.port, () => {
  console.log(`[api] ${config.leagueShort} league server listening on http://localhost:${config.port}`);
  console.log(`[db] using ${config.databaseUrl ? 'Postgres' : `SQLite at ${config.sqliteFile}`}`);
  console.log(`[api] website feeds: http://localhost:${config.port}/public/league and /public/live`);
});

backups.startDaily();
office.freeAgency.start();

if (config.discordToken) {
  const { startBot } = await import('./bot/index.js');
  // A Discord problem (a wrong token, say) must not take the game API down with it.
  bot = await startBot({ linking, league, db, office, backups, media, desk, writers, settings, stars: hub.stars, draftTimes: hub.draftTimes, portal: hub.portal, block: hub.block, play, analytics: analytics && { analytics, drawing } }).catch((err) => {
    console.error(`[bot] could not start: ${err.message}. The game API is still running.`);
    return null;
  });
} else {
  console.log('[bot] DISCORD_TOKEN not set, running the API only');
}

// Railway stops the old server on every deploy: keep any game being played.
process.once('SIGTERM', async () => {
  await live.saveAll();
  process.exit(0);
});
