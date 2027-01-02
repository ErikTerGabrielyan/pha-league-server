// Choices staff make from Discord, kept in the bot_settings table so they need no new environment variables:
// where the bot posts recaps and draft pick cards, where the dev log goes, and who can be drafted.
import { config } from './config.js';

export const POST_KINDS = {
  recaps: { label: 'Score graphics and recaps', files: true, fallback: () => config.mediaChannelId },
  picks: { label: 'Draft pick cards', files: true, fallback: () => config.mediaDraftChannelId || config.mediaChannelId },
  devlog: { label: 'Dev log', files: false, fallback: () => '' },
  restores: { label: 'Restored games', files: false, fallback: () => '' },
};
export const DRAFT_POOLS = { any: 'any free agent', linked: 'only players who linked their Discord', signups: 'only players who signed up for the season' };

export function createSettings(db) {
  async function get(key) {
    const row = await db('bot_settings').where({ key }).first();
    return row ? JSON.parse(row.value) : null;
  }
  async function set(key, value) {
    await db('bot_settings').insert({ key, value: JSON.stringify(value), updated_at: Date.now() }).onConflict('key').merge();
  }

  /** Channel ID for a kind of post, or '' when it is off. Turned off in Discord wins over the environment variable. */
  async function channel(kind) {
    const saved = await get(`channel:${kind}`);
    return saved === null ? POST_KINDS[kind].fallback() : saved;
  }
  const setChannel = (kind, id) => set(`channel:${kind}`, id || '');

  /** True when this pick's card goes to #transactions, so the plain "Pick 3: ..." post there would say it twice. */
  async function cardReplacesPost(ev) {
    const id = await channel('picks');
    return Boolean(id && id === config.transactionsChannelId && cardWanted(ev));
  }

  async function draftPool() {
    const who = await get('draft_pool');
    return DRAFT_POOLS[who] ? who : 'any';
  }
  async function setDraftPool(who) {
    if (!DRAFT_POOLS[who]) throw new Error(`Unknown draft pool "${who}"`);
    await set('draft_pool', who);
  }

  /** The media bot's switch. The channel is remembered while it's off. */
  const mediaBot = async () => ({ on: false, channel: '', ...(await get('media_bot')) });
  const setMediaBot = async (patch) => set('media_bot', { ...(await mediaBot()), ...patch });

  /** The beat writers (src/writers.js). after: the last move Penn has looked at. */
  const writers = async () => {
    const w = (await get('writers')) ?? {};
    return { channel: '', staff: '', leaveOut: [], after: 0, ...w, on: { topper: false, penn: false, mike: false, ...w.on } };
  };
  const setWriters = async (patch) => set('writers', { ...(await writers()), ...patch });

  /** Owners picking their team's logo (src/team-logos.js). channel: where staff answer. */
  const teamLogos = async () => ({ open: false, channel: '', ...(await get('team_logos')) });
  const setTeamLogos = async (patch) => set('team_logos', { ...(await teamLogos()), ...patch });

  /** Game reminders. hours before the game, lastCall minutes before it (0 = none), players a team needs. */
  const reminders = async () => ({ on: false, channel: '', hours: 6, lastCall: 30, players: 4, ...(await get('reminders')) });
  const setReminders = async (patch) => set('reminders', { ...(await reminders()), ...patch });

  /** #game-times: changed times, each day's games, a post minutes before a game and one at tip-off. Off until staff pick a channel. */
  const gameTimes = async () => ({ channel: '', minutes: 15, tipoff: true, ping: true, ...(await get('game_times')) });
  const setGameTimes = async (patch) => set('game_times', { ...(await gameTimes()), ...patch });

  /** Image bars on #transactions posts. groups: { [kind of move]: [backgrounds] }, only for the kinds staff changed. */
  const moveBars = async () => {
    const { on = false, signups = true, groups = {} } = (await get('move_bars')) ?? {};
    return { on, signups, groups };
  };
  const setMoveBars = async (patch) => set('move_bars', { ...(await moveBars()), ...patch });

  /** Our own verification (src/bot/verification.js). role and remove are role IDs. */
  const verification = async () => ({ on: false, role: '', remove: '', nicknames: true, ...(await get('verification')) });
  const setVerification = async (patch) => set('verification', { ...(await verification()), ...patch });

  return { verification, setVerification, teamLogos, setTeamLogos, writers, setWriters, moveBars, setMoveBars, gameTimes, setGameTimes, reminders, setReminders, mediaBot, setMediaBot, get, set, channel, setChannel, cardReplacesPost, draftPool, setDraftPool };
}

/** MEDIA_DRAFT_ROUNDS can limit cards to the first rounds. */
export function cardWanted(ev) {
  return !config.mediaDraftRounds || Number(ev.round) <= config.mediaDraftRounds;
}
