// All settings come from environment variables (or a .env file next to package.json).
// Every default here is chosen so the server runs locally with zero setup.
import 'dotenv/config';

function int(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n)) throw new Error(`${name} must be a whole number, got "${v}"`);
  return n;
}

export const config = {
  port: int('PORT', 3000),

  // Database. Leave DATABASE_URL empty to use a local SQLite file (great for testing).
  // Set it to a Postgres URL (Supabase, Railway, Neon...) for the real league.
  databaseUrl: process.env.DATABASE_URL || '',
  sqliteFile: process.env.SQLITE_FILE || './data/fbl.sqlite',

  // Shared secret the Roblox game server sends in the X-FBL-Game-Key header.
  gameApiKey: process.env.GAME_API_KEY || '',

  // Link code rules.
  codeLength: int('LINK_CODE_LENGTH', 6),
  codeTtlSeconds: int('LINK_CODE_TTL_SECONDS', 600), // 10 minutes
  maxFailedAttemptsPerWindow: int('LINK_MAX_FAILED_ATTEMPTS', 5),
  failedAttemptWindowSeconds: int('LINK_FAILED_ATTEMPT_WINDOW_SECONDS', 600),
  maxAltsPerDiscord: int('LINK_MAX_ALTS', 1),

  // Discord bot. Leave DISCORD_TOKEN empty to run the API only.
  discordToken: process.env.DISCORD_TOKEN || '',
  discordClientId: process.env.DISCORD_CLIENT_ID || '',
  discordGuildId: process.env.DISCORD_GUILD_ID || '',
  registerCommandsOnStart: (process.env.REGISTER_COMMANDS_ON_START ?? 'true') !== 'false',
  linkedRoleName: process.env.LINKED_ROLE_NAME ?? 'Registered',
  freeAgentRoleName: process.env.FREE_AGENT_ROLE_NAME ?? 'Free Agent',
  // Optional role for every player on a team (PHA: "Signed Player"). Swapped with Free Agent on sign and release.
  // Star rating used when a player is signed without one and has none yet (PHA doesn't rate players yet). Empty = must be given.
  defaultStars: process.env.DEFAULT_STARS ? Number(process.env.DEFAULT_STARS) : null,
  // Discord channel for schedule posts (#schedule).
  scheduleChannelId: process.env.SCHEDULE_CHANNEL_ID || '',
  signedRoleName: process.env.SIGNED_ROLE_NAME || '',
  // false = never make team roles on start; for a Discord that already has its own (FBL).
  createTeamRoles: (process.env.CREATE_TEAM_ROLES ?? 'true') !== 'false',
  setNickname: (process.env.SET_NICKNAME ?? 'true') !== 'false',
  linkChannelId: process.env.LINK_CHANNEL_ID || '', // optional: only allow /link in this channel
  // Used when LINK_CHANNEL_ID is empty: /link is kept to the channel with this name. Empty, or no such channel = anywhere.
  linkChannelName: process.env.LINK_CHANNEL_NAME ?? 'bot-commands',
  staffChannelId: process.env.STAFF_CHANNEL_ID || '', // optional: owners' team name, colour and logo requests go here
  logChannelId: process.env.LINK_LOG_CHANNEL_ID || '', // optional: staff log of links/unlinks

  // League office.
  // Discord roles allowed to run /sign, /release and /trade (server admins always can). Comma separated.
  transactionRoleNames: (process.env.TRANSACTION_ROLE_NAMES ?? 'Commissioner,Board')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // true = those same roles may also use /import-results, /new-season, /team and /team-owner, for a Discord where
  // the people running the league don't have Manage Server or Administrator (FBL).
  staffRunLeague: /^(1|true|yes)$/i.test(process.env.STAFF_RUN_LEAGUE || ''),
  // Command-only channels (/channel-lock). Messages typed in a channel the bot posts in are deleted unless staff wrote
  // them. FBL only, unless set to true.
  lockPostChannels: process.env.LOCK_POST_CHANNELS ? /^true$/i.test(process.env.LOCK_POST_CHANNELS) : (process.env.LEAGUE_SHORT || 'FBL') === 'FBL',
  transactionsChannelId: process.env.TRANSACTIONS_CHANNEL_ID || '', // optional: post every move here
  // Which website may read /public/league and /public/live. "*" lets any site read them (they're public anyway).
  publicCorsOrigin: process.env.PUBLIC_CORS_ORIGIN || '*',

  // Channels where "FBL League Results" posts final box scores (#league-games). Comma separated channel IDs.
  // Setting this makes the bot read messages, so "Message Content Intent" must be on in the Developer Portal.
  resultsChannelIds: (process.env.RESULTS_CHANNEL_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  // Season number to file those games under when the post doesn't say a number (e.g. "Season Test Season").
  // Empty = the season after the current one, so test games stay out of the real season's history.
  // Ask Discord for message contents (needs "Message Content Intent" on in the developer portal).
  readMessages: /^(1|true|yes)$/i.test(process.env.READ_MESSAGES || ''),
  // Other names a results post may use for a team, e.g. an old arena team name or a typo: "Miami Flamingos=KYO,Edmonton Eiders=EDM".
  teamAliases: Object.fromEntries(
    (process.env.TEAM_ALIASES ?? 'Miami Flamingos=KYO,Edmonton Eiders=EDM,DC Owls=DCO')
      .split(',')
      .map((pair) => pair.split('=').map((x) => x.trim()))
      .filter(([name, code]) => name && code)
      .map(([name, code]) => [name.toLowerCase(), code.toUpperCase()]),
  ),
  // League brand, used in bot messages and logs. The PHA install sets these in .env.
  leagueName: process.env.LEAGUE_NAME || 'Flickball League',
  // true = a result only counts when both teams are in the league now, so casual matches played as past or made-up
  // teams stay out of the standings. Off elsewhere: PHA files those games and adds teams it doesn't know.
  leagueTeamsOnly: process.env.LEAGUE_TEAMS_ONLY ? /^true$/i.test(process.env.LEAGUE_TEAMS_ONLY) : process.env.LEAGUE_SHORT === 'FBL',
  leagueShort: process.env.LEAGUE_SHORT || 'FBL',
  // Which seed files load on first start. PHA uses seed/pha-league.json and no live seed.
  seedFile: process.env.SEED_FILE || './seed/league.json',
  seedLiveFile: process.env.SEED_LIVE_FILE ?? './seed/live.json',

  // #getting-started welcome message. The bot posts it once and edits that same message on every start,
  // so changing a link here and restarting updates the post in place.
  welcomeChannelId: process.env.WELCOME_CHANNEL_ID || '',
  robloxGroupUrl: process.env.ROBLOX_GROUP_URL || '',
  gameUrl: process.env.GAME_URL || '',
  gameName: process.env.GAME_NAME || '',
  arenaUrl: process.env.ARENA_URL || '',
  helpChannelId: process.env.HELP_CHANNEL_ID || '',

  // Post-game graphics and recaps (src/media.js). Empty channel = render previews only, post nothing.
  mediaChannelId: process.env.MEDIA_CHANNEL_ID || '',
  mediaDir: process.env.MEDIA_DIR || '',
  // Draft pick cards: their own channel (falls back to MEDIA_CHANNEL_ID) and how many rounds get one (0 = every round).
  mediaDraftChannelId: process.env.MEDIA_DRAFT_CHANNEL_ID || '',
  mediaDraftRounds: /^\d+$/.test(process.env.MEDIA_DRAFT_ROUNDS || '') ? Number(process.env.MEDIA_DRAFT_ROUNDS) : 0,
  mediaCacheBytes: Number(process.env.MEDIA_CACHE_MB || 100) * 1024 * 1024,
  robloxLookup: !/^(off|false|0)$/i.test(process.env.ROBLOX_LOOKUP || ''),

  // Roblox user IDs that may use the hub's test panel, which sends made-up posts to Discord. FBL: Erik (GoatedErik).
  testPanelUsers: (process.env.TEST_PANEL_USERS ?? ((process.env.LEAGUE_SHORT || 'FBL') === 'FBL' ? '26400141' : '')).split(',').map((s) => s.trim()).filter(Boolean),

  // Pick'ems, fantasy and Flickball Points (src/play/). Off = no tables, routes or commands. On, they stay closed until
  // staff open them with /play-setup.
  playGames: /^(1|true|yes)$/i.test(process.env.PLAY_GAMES || ''),
  // Advanced analytics (src/analytics/). Off = no table, routes or command. On for FBL unless ADVANCED_STATS=false; off elsewhere.
  advancedStats: /^(1|true|yes)$/i.test(process.env.ADVANCED_STATS || ((process.env.LEAGUE_SHORT || 'FBL') === 'FBL' ? 'true' : '')),

  resultsSeason: /^\d+$/.test((process.env.RESULTS_SEASON || '').trim()) ? Number(process.env.RESULTS_SEASON) : null,
};

export function requireGameKey() {
  if (!config.gameApiKey || config.gameApiKey.length < 24) {
    throw new Error(
      'GAME_API_KEY is missing or shorter than 24 characters. Run "node scripts/new-key.js" to make one and put it in .env.'
    );
  }
}
