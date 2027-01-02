// The trade block: players a team's owner or coaches are open to trading. One list for the hub's Trades page and for
// #trade-block in Discord, changed from either. A player stays on it until they're taken off or leave the team.
//
// Every change fires a 'block' event on the office: added, removed. The bot listens (bot/trade-block-commands.js).
import { LeagueError } from './league.js';
import { anyLook, cleanNote, statCard } from './portal.js';

const DAY = 24 * 3600_000;
const FIELD = { Field: 'Fielder', Both: 'Field and goal', Goalkeeper: 'Goalkeeper' };

export function createTradeBlock({ db, league, office, stars, stats, now = () => Date.now() }) {
  let last = Promise.resolve();
  /** One at a time, so pressing twice can't put somebody on it twice. */
  const inTurn = (fn) => {
    const job = last.then(fn);
    last = job.catch(() => {});
    return job;
  };
  const out = (r) => r && { id: Number(r.id), season: Number(r.season), team: r.team, playerId: r.roblox_user_id, name: r.player_name, note: r.note, background: r.background, at: Number(r.created_at), removed: r.removed_at ? r.removed_why : null, channelId: r.channel_id ?? null, messageId: r.message_id ?? null, ...JSON.parse(r.card) };
  const byId = async (id) => (/^\d{1,9}$/.test(String(id ?? '')) ? out(await db('trade_block').where({ id: Number(id) }).first()) ?? null : null);

  async function close(p, why) {
    const done = await db('trade_block').where({ id: p.id }).whereNull('removed_at').update({ removed_at: now(), removed_why: String(why).slice(0, 60) });
    if (done) office.announce('block', { action: 'removed', player: { ...p, removed: why } });
    return !!done;
  }

  /** Everybody on the block, newest first. Players who have left the team that listed them are taken off here. */
  async function list() {
    const rows = await db('trade_block').whereNull('removed_at').orderBy('created_at', 'desc').orderBy('id', 'desc');
    if (!rows.length) return [];
    const { number: season } = await league.currentSeason();
    const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
    const spots = new Map((await db('roster').where({ season }).whereNull('left_at').whereNotNull('roblox_user_id')).map((r) => [String(r.roblox_user_id), r]));
    const up = [];
    for (const p of rows.map(out)) {
      const spot = spots.get(p.playerId);
      const why = p.season !== season ? 'The season is over'
        : !spot || !teams[p.team] ? 'No longer on the team'
        : spot.team !== p.team ? `Now with the ${teams[spot.team]?.name ?? spot.team}`
        : spot.role === 'OWN' ? 'Owns the team now' : null;
      if (why) await close(p, why);
      else up.push(p);
    }
    return up;
  }
  office.events.on('transaction', () => void list().catch((err) => console.warn(`[trade block] ${err.message}`)));

  async function spotOf(playerId) {
    const { number: season } = await league.currentSeason();
    return { season, spot: await db('roster').where({ season, roblox_user_id: String(playerId ?? '') }).whereNull('left_at').first() };
  }
  async function assertRuns({ user, staff = false }, team) {
    if (!staff && !(await office.teamsManagedBy({ robloxUserId: String(user ?? '') })).includes(team)) throw new LeagueError('forbidden', "Only that team's owner, head coach or assistant coach can change its trade block.");
  }

  /** What the picture and the words in Discord show about a player. */
  async function cardOf({ season, spot }) {
    const id = String(spot.roblox_user_id);
    const page = await stats.player({ id, name: spot.player_name }).catch((err) => {
      if (err instanceof LeagueError) return null;
      throw err;
    });
    const signed = await db('signups').where({ roblox_user_id: id }).orderBy('created_at', 'desc').first();
    const position = signed && signed.position !== 'Anywhere' ? signed.position : FIELD[page?.plays] ?? null;
    const shown = statCard(page, { show: 'season', goalie: position === 'Goalkeeper', currentSeason: season });
    if (!shown.cells.length && !shown.honors && shown.title.startsWith('New')) shown.lines = ['No league games played yet']; // they have a team already
    return { teamName: (await league.getTeam(spot.team)).name, position, stars: spot.stars ?? (await stars.ratingOf(id, spot.player_name))?.stars ?? null, stats: shown };
  }

  const add = ({ user, staff, playerId, note }) => inTurn(async () => {
    const text = cleanNote(note);
    const { season, spot } = await spotOf(playerId);
    if (!spot) throw new LeagueError('not_on_team', "That player isn't on a team.");
    await assertRuns({ user, staff }, spot.team);
    if (spot.role === 'OWN') throw new LeagueError('bad_player', `${spot.player_name} owns the team, so they can't be traded.`);
    if ((await list()).some((p) => p.playerId === String(playerId))) throw new LeagueError('duplicate', `${spot.player_name} is already on the trade block.`);
    const row = { note: text, card: JSON.stringify(await cardOf({ season, spot })) };
    // On and off again within a day changes the post that is already in Discord, so it can't fill the channel.
    const before = await db('trade_block').where({ season, team: spot.team, roblox_user_id: String(playerId) }).where('created_at', '>', now() - DAY).orderBy('created_at', 'desc').first();
    let id = before?.id;
    if (before) await db('trade_block').where({ id }).update({ ...row, removed_at: null, removed_why: null });
    else {
      const [made] = await db('trade_block').insert({ ...row, season, team: spot.team, roblox_user_id: String(playerId), player_name: spot.player_name, added_by: String(user ?? 'staff'), background: anyLook('block'), created_at: now() }).returning('id');
      id = typeof made === 'object' ? made.id : made;
    }
    const player = await byId(id);
    office.announce('block', { action: 'added', player });
    return player;
  });

  const remove = ({ user, staff, playerId }) => inTurn(async () => {
    const p = (await list()).find((x) => x.playerId === String(playerId));
    if (!p) throw new LeagueError('no_offer', "That player isn't on the trade block.");
    await assertRuns({ user, staff }, p.team);
    await close(p, 'Off the trade block');
    return p;
  });

  const posted = (id, { channelId, messageId }) => db('trade_block').where({ id }).update({ channel_id: channelId, message_id: messageId });
  /** For the hub, which has names and stars with the rosters. */
  const view = async () => (await list()).map((p) => ({ playerId: p.playerId, teamId: p.team, at: p.at, note: p.note }));

  return { add, remove, list, byId, posted, view };
}
