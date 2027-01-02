// Game reminders: pings both teams some hours before each season game with "I'm in" / "Can't make it" buttons, then a
// last call for whoever hasn't answered. Off until staff run /reminders on, and quiet in a test season.
// reminder_posts remembers what was sent, so a restart never pings twice.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { LeagueError, notPlayedYet } from './league.js';
import { leagueClock } from './media-desk.js';
import { theme } from './bot/theme.js';

const MIN = 60_000, HOUR = 60 * MIN;
const LATE_MS = 30 * MIN; // check-in stays open this long after the start
const MAX_TRIES = 3;
const MAX_PINGS = 40;
const TIPOFF_LATE_MS = 10 * MIN; // a tip-off post later than this (the server was down) isn't sent
const TODAY_HOUR = 10; // league time
const ts = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;

let timesOn = null;
/** For /health: whether staff have picked a game times channel, as of the last look. Null before the first. */
export const gameTimesOn = () => timesOn;

export function createReminders({ db, league, linking, settings, media = null, featured = null, logger = console, now = () => Date.now() }) {
  let client = null;
  let timer = null;

  async function season() {
    const { number } = await league.currentSeason();
    const row = await db('seasons').where({ number }).first();
    return { number, name: row?.name ?? `Season ${number}`, test: !!row?.is_test };
  }
  const teamsByCode = async () => Object.fromEntries((await league.listTeams(undefined, { all: true })).map((t) => [t.code, t]));
  const key = (g, kind) => ({ game_id: g.id, starts_at: Number(g.starts_at), kind });

  // ---------------------------------------------------------------- who is coming
  /** Both teams' players and answers: { PHI: { in, out, waiting } }, each [{ name, robloxUserId, discordUserId }]. */
  async function roll(g, at = Number(g.starts_at)) {
    const answers = new Map((await db('checkins').where({ game_id: g.id, starts_at: at })).map((c) => [c.roblox_user_id, c]));
    const out = {};
    for (const team of [g.away, g.home]) {
      const side = { in: [], out: [], waiting: [] };
      for (const p of await league.activeRoster(Number(g.season), team)) {
        const link = (p.robloxUserId && (await linking.getLinkByRoblox(p.robloxUserId))) || (await linking.getLinkByUsername(p.name));
        const id = p.robloxUserId ?? link?.robloxUserId ?? null;
        const said = id && answers.get(String(id));
        side[said ? said.answer : 'waiting'].push({ name: p.name, robloxUserId: id, discordUserId: link?.discordUserId ?? null });
      }
      out[team] = side;
    }
    return out;
  }

  const names = (list) => list.map((p) => escapeMarkdown(p.name)).join(', ');
  function sideText(side, need) {
    const lines = [`✅ **${side.in.length} in**${side.in.length ? `: ${names(side.in)}` : ''}`];
    if (side.out.length) lines.push(`❌ Can't make it: ${names(side.out)}`);
    if (side.waiting.length) lines.push(`⏳ No answer: ${names(side.waiting)}`);
    if (side.in.length < need) lines.push(`Needs ${need - side.in.length} more to play`);
    return lines.join('\n').slice(0, 1024);
  }

  function embedFor(g, teams, sides, need, at = Number(g.starts_at)) {
    const name = (c) => teams[c]?.name ?? c;
    return new EmbedBuilder()
      .setColor(theme.accent)
      .setAuthor({ name: `${theme.brand}  ·  GAME CHECK-IN` })
      .setTitle(`${name(g.away)} @ ${name(g.home)}`)
      .setDescription(`${ts(at, 'F')} (${ts(at, 'R')})${g.venue ? `\n${g.venue}` : ''}`)
      .addFields([g.away, g.home].map((c) => ({ name: name(c), value: sideText(sides[c], need), inline: true })))
      .setFooter({ text: theme.footer });
  }
  const buttons = (g) =>
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`checkin:${g.id}:${Number(g.starts_at)}:in`).setLabel("I'm in").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`checkin:${g.id}:${Number(g.starts_at)}:out`).setLabel("Can't make it").setStyle(ButtonStyle.Secondary)
    );

  /** Pings a team by its role. If the role is missing or the bot may not ping it, pings its linked players instead. */
  function pingFor(code, side, teams, channel) {
    const guild = channel.guild;
    const role = guild?.roles?.cache?.find((r) => r.name === teams[code]?.name);
    const may = role && (role.mentionable || channel.permissionsFor?.(guild.members.me)?.has(PermissionFlagsBits.MentionEveryone));
    if (may) return { text: `<@&${role.id}>`, roles: [role.id], users: [] };
    const users = [...new Set([...side.in, ...side.out, ...side.waiting].map((p) => p.discordUserId).filter(Boolean))].slice(0, MAX_PINGS);
    return { text: users.length ? users.map((u) => `<@${u}>`).join(' ') : `**${teams[code]?.name ?? code}**`, roles: [], users };
  }

  async function checkinMessage(g, channel, { need }) {
    const teams = await teamsByCode();
    const sides = await roll(g);
    const [a, h] = [g.away, g.home].map((c) => pingFor(c, sides[c], teams, channel));
    return {
      content: `${a.text} vs ${h.text}\nYou play ${ts(Number(g.starts_at), 'R')}. Can you make it?`.slice(0, 2000),
      embeds: [embedFor(g, teams, sides, need)],
      components: [buttons(g)],
      allowedMentions: { parse: [], roles: [...new Set([...a.roles, ...h.roles])], users: [...new Set([...a.users, ...h.users])] },
    };
  }

  /** Pings only linked players who haven't answered. Null when everyone has and both teams can play. */
  async function lastCallMessage(g, { need, replyTo }) {
    const teams = await teamsByCode();
    const sides = await roll(g);
    const waiting = [...new Set([g.away, g.home].flatMap((c) => sides[c].waiting.map((p) => p.discordUserId)).filter(Boolean))].slice(0, MAX_PINGS);
    const short = [g.away, g.home].filter((c) => sides[c].in.length < need);
    if (!waiting.length && !short.length) return null;
    return {
      content: [
        `**Last call**: ${teams[g.away]?.name ?? g.away} @ ${teams[g.home]?.name ?? g.home} starts ${ts(Number(g.starts_at), 'R')}.`,
        ...short.map((c) => `${teams[c]?.name ?? c} have ${sides[c].in.length} in and need ${need - sides[c].in.length} more.`),
        ...(waiting.length ? [`No answer yet: ${waiting.map((u) => `<@${u}>`).join(' ')}`] : []),
      ].join('\n').slice(0, 2000),
      components: [buttons(g)],
      ...(replyTo ? { reply: { messageReference: replyTo, failIfNotExists: false } } : {}),
      allowedMentions: { parse: [], users: waiting, repliedUser: false },
    };
  }

  // ---------------------------------------------------------------- sending
  const getPost = (g, kind) => db('reminder_posts').where(key(g, kind)).first();

  /** Claims the post before sending it. False when it was already sent, or another copy of the bot has it. */
  async function claim(g, kind, channelId) {
    const was = await getPost(g, kind);
    if (!was) {
      const r = await db('reminder_posts').insert({ ...key(g, kind), status: 'posting', channel_id: channelId, attempts: 1, updated_at: now() }).onConflict(['game_id', 'starts_at', 'kind']).ignore().returning('game_id');
      return r.length > 0;
    }
    if (was.status !== 'failed' || Number(was.attempts) >= MAX_TRIES) return false;
    return (await db('reminder_posts').where({ ...key(g, kind), status: 'failed', attempts: was.attempts }).update({ status: 'posting', channel_id: channelId, attempts: Number(was.attempts) + 1, updated_at: now() })) > 0;
  }

  async function post(g, kind, channelId, build) {
    if (!(await claim(g, kind, channelId))) return;
    const mark = (patch) => db('reminder_posts').where(key(g, kind)).update({ ...patch, updated_at: now() });
    try {
      const channel = await client.channels.fetch(channelId);
      const message = await build(channel);
      if (!message) return void (await mark({ status: 'skipped', note: 'everyone had answered' }));
      const sent = await channel.send(message);
      await mark({ status: 'posted', message_id: sent?.id ?? null, note: null });
      logger.log(`[reminders] ${kind} ${g.id}`);
    } catch (err) {
      await mark({ status: 'failed', note: String(err.message).slice(0, 300) });
      logger.warn(`[reminders] ${kind} ${g.id}: ${err.message}`);
    }
  }

  /** Runs every minute. One kind of post failing never holds up the other. */
  async function tick() {
    for (const job of [checkins, gameTimes]) await job().catch((err) => logger.warn(`[reminders] ${err.message}`));
  }

  // ---------------------------------------------------------------- #game-times
  /**
   * The graphic for a game that starts soon, with a ping for the two teams unless staff turned pings off. started: the one
   * at tip-off, which never pings, because the teams just had one.
   */
  async function tipoffMessage(g, channel, { ping, started = false }) {
    const teams = await teamsByCode();
    const name = (c) => teams[c]?.name ?? c;
    const sides = await roll(g);
    const pings = ping && !started ? [g.away, g.home].map((c) => pingFor(c, sides[c], teams, channel)) : [];
    let file = null;
    try {
      if (media) file = await media.renderMatchup({ ...(await media.storylines.matchup(g, { until: now() })), started, featured: !!(await featured?.is(g.id)) }, 'tipoff');
    } catch (err) {
      logger.warn(`[reminders] no tip-off graphic: ${err.message}`);
    }
    return {
      content: [`**${started ? 'TIP-OFF' : 'STARTING SOON'}** · ${name(g.away)} @ ${name(g.home)}${started ? '' : ` · ${ts(Number(g.starts_at), 'R')}`}`, ...(pings.length ? [pings.map((p) => p.text).join(' ')] : [])].join('\n').slice(0, 2000),
      ...(file ? { files: [{ attachment: file, name: 'tipoff.png' }] } : {}),
      allowedMentions: { parse: [], roles: [...new Set(pings.flatMap((p) => p.roles))], users: [...new Set(pings.flatMap((p) => p.users))] },
    };
  }

  async function gameTimes() {
    const cfg = await settings.gameTimes();
    timesOn = !!cfg.channel;
    if (!client || !cfg.channel) return;
    const s = await season();
    if (s.test) return;
    if (cfg.tipoff) {
      const on = await db('games').where({ season: s.number }).whereIn('status', ['scheduled', 'live']).where('starts_at', '>', now() - TIPOFF_LATE_MS).where('starts_at', '<=', now()).where(notPlayedYet(db)).orderBy('starts_at');
      for (const g of on) {
        // The arena marks a game live and restamps its start. Only one from the schedule counts, and only once.
        const had = g.status === 'live' ? (await db('reminder_posts').where({ game_id: g.id })).map((r) => [r.kind, Number(r.starts_at)]) : null;
        if (had && (!had.some(([kind]) => kind === 'tipoff') || had.some(([kind, at]) => kind === 'start' && at !== Number(g.starts_at)))) continue;
        await post(g, 'start', cfg.channel, (ch) => tipoffMessage(g, ch, { ...cfg, started: true }));
      }
    }
    const ahead = await db('games').where({ season: s.number, status: 'scheduled' }).where('starts_at', '>', now()).where('starts_at', '<', now() + 25 * HOUR).where(notPlayedYet(db)).orderBy('starts_at');
    for (const g of ahead) {
      if (cfg.minutes && Number(g.starts_at) - now() <= cfg.minutes * MIN) await post(g, 'tipoff', cfg.channel, (ch) => tipoffMessage(g, ch, cfg));
    }
    // The day's games, once, with the times as they stand that morning.
    const today = leagueClock(now());
    const list = ahead.filter((g) => leagueClock(Number(g.starts_at)).day === today.day);
    if (today.hour < TODAY_HOUR || !list.length) return;
    const teams = await teamsByCode();
    const name = (c) => teams[c]?.name ?? c;
    await post({ id: `day:${today.day}`, starts_at: 0 }, 'today', cfg.channel, () => ({
      embeds: [new EmbedBuilder().setColor(theme.accent).setAuthor({ name: `${theme.brand}  ·  GAMES TODAY` }).setDescription(list.slice(0, 40).map((g) => `${ts(Number(g.starts_at), 't')} · **${name(g.away)} @ ${name(g.home)}**`).join('\n').slice(0, 4000)).setFooter({ text: theme.footer })],
      allowedMentions: { parse: [] },
    }));
  }

  /** The next game's post, without the ping. started: the one at tip-off. */
  async function tipoffPreview(channel, started = false) {
    const s = await season();
    const g = await db('games').where({ season: s.number, status: 'scheduled' }).where('starts_at', '>', now()).where(notPlayedYet(db)).orderBy('starts_at').first();
    return g ? { ...(await tipoffMessage(g, channel, { ...(await settings.gameTimes()), started })), allowedMentions: { parse: [] } } : null;
  }

  async function checkins() {
    const cfg = await settings.reminders();
    if (!client || !cfg.on || !cfg.channel) return;
    const s = await season();
    if (s.test) return;
    const active = new Set((await league.listTeams()).map((t) => t.code));
    const games = await db('games').where({ season: s.number, status: 'scheduled' }).where('starts_at', '>', now()).where('starts_at', '<=', now() + cfg.hours * HOUR).where(notPlayedYet(db)).orderBy('starts_at');
    for (const g of games) {
      if (!active.has(g.home) || !active.has(g.away)) continue;
      const lastCallAt = Number(g.starts_at) - cfg.lastCall * MIN;
      const first = await getPost(g, 'checkin');
      if (!first || first.status === 'failed') {
        await post(g, 'checkin', cfg.channel, (ch) => checkinMessage(g, ch, { need: cfg.players }));
        continue;
      }
      // A game added at the last minute had its check-in just now, so it needs no last call.
      if (!cfg.lastCall || now() < lastCallAt || first.status !== 'posted' || Number(first.updated_at) > lastCallAt - 10 * MIN) continue;
      const replyTo = first.channel_id === cfg.channel ? first.message_id : null;
      await post(g, 'last_call', cfg.channel, () => lastCallMessage(g, { need: cfg.players, replyTo }));
    }
  }

  // ---------------------------------------------------------------- answering
  /** A player pressed a button. Returns { team, answer }, or throws a LeagueError that says why not. */
  async function answer({ gameId, at, discordUserId, answer: said }) {
    const g = await db('games').where({ id: gameId }).first();
    if (!g) throw new LeagueError('no_game', 'That game was cancelled.');
    if (g.status === 'postponed') throw new LeagueError('game_moved', "That game was postponed. You'll get a new check-in once it has a new time.");
    if (g.status !== 'scheduled' || now() > Number(g.starts_at) + LATE_MS) throw new LeagueError('game_started', 'Check-in for that game is closed.');
    if (Number(g.starts_at) !== Number(at)) throw new LeagueError('game_moved', `That game moved to ${ts(Number(g.starts_at), 'F')}. You'll get a new check-in for it.`);
    const links = await linking.getLinksByDiscord(discordUserId);
    if (!links.length) throw new LeagueError('not_linked', 'Link your Roblox account first: join the game, get your code, then use /link in Discord.');
    const wanted = new Set(links.flatMap((l) => [String(l.robloxUserId), l.robloxUsername.toLowerCase()]));
    for (const team of [g.away, g.home]) {
      for (const p of await league.activeRoster(Number(g.season), team)) {
        if (!(p.robloxUserId ? wanted.has(String(p.robloxUserId)) : wanted.has(p.name.toLowerCase()))) continue;
        const id = p.robloxUserId ?? links.find((l) => l.robloxUsername.toLowerCase() === p.name.toLowerCase()).robloxUserId;
        const row = { player_name: p.name, team, answer: said === 'in' ? 'in' : 'out', updated_at: now() };
        await db('checkins').insert({ game_id: g.id, starts_at: Number(g.starts_at), roblox_user_id: String(id), ...row }).onConflict(['game_id', 'starts_at', 'roblox_user_id']).merge(row);
        await refresh(g);
        return { team, answer: row.answer };
      }
    }
    throw new LeagueError('not_on_team', "You're not on either team's roster.");
  }

  /** Redraw the check-in message with the latest answers. */
  async function refresh(g) {
    try {
      const row = await getPost(g, 'checkin');
      if (!row?.message_id) return;
      const { players } = await settings.reminders();
      const message = await (await client.channels.fetch(row.channel_id)).messages.fetch(row.message_id);
      await message.edit({ embeds: [embedFor(g, await teamsByCode(), await roll(g), players)], allowedMentions: { parse: [] } });
    } catch (err) {
      logger.warn(`[reminders] could not update ${g.id}: ${err.message}`);
    }
  }

  /** A game moved or was cancelled: say so on messages already sent and close their buttons. Nobody is pinged. */
  async function onSchedule(ev) {
    const gone = ev.action === 'moved' && ev.from !== ev.game.startsAt ? [ev.game] : ['cancelled', 'postponed'].includes(ev.action) ? [ev.game] : ev.action === 'cleared' ? ev.games : [];
    for (const g of gone) {
      const rows = (await db('reminder_posts').where({ game_id: g.id })).filter((r) => ev.action !== 'moved' || Number(r.starts_at) !== g.startsAt);
      for (const r of rows) {
        if (r.message_id) {
          const content = ev.action === 'moved' ? `This game moved to ${ts(g.startsAt, 'F')}.` : ev.action === 'postponed' ? 'This game was postponed. A new check-in comes once it has a new time.' : 'This game was cancelled.';
          try {
            const message = await (await client.channels.fetch(r.channel_id)).messages.fetch(r.message_id);
            await message.edit({ content, components: [], allowedMentions: { parse: [] } });
          } catch (err) {
            logger.warn(`[reminders] could not close ${g.id}: ${err.message}`);
          }
        }
        // Forgotten, so a game moved back to its old time is announced again.
        await db('reminder_posts').where({ game_id: r.game_id, starts_at: r.starts_at, kind: r.kind }).del();
      }
    }
  }

  // ---------------------------------------------------------------- for staff
  /** Who checked in for a game, and once it's played, who said yes but isn't in the box score. */
  async function report(gameId) {
    const g = await db('games').where({ id: gameId }).first();
    if (!g) throw new LeagueError('no_game', "I can't find that game.");
    const result = g.status === 'final' ? g : await db('games').where({ schedule_id: g.id, status: 'final' }).first();
    // The arena can restamp a game it starts itself, so a played game uses the time its check-in was for.
    const last = await db('checkins').where({ game_id: g.id }).orderBy('starts_at', 'desc').first();
    const at = g.status === 'scheduled' || !last ? Number(g.starts_at) : Number(last.starts_at);
    const sides = await roll(g, at);
    const { players } = await settings.reminders();
    const embed = embedFor(g, await teamsByCode(), sides, result ? 0 : players, at);
    if (result) {
      const lines = await db('stat_lines').where({ game_id: result.id });
      const played = new Set(lines.flatMap((l) => [l.roblox_user_id, l.player_name.toLowerCase()]).filter(Boolean).map(String));
      const missing = (await db('checkins').where({ game_id: g.id, starts_at: at, answer: 'in' })).filter((c) => !played.has(c.roblox_user_id) && !played.has(c.player_name.toLowerCase()));
      embed.addFields({ name: "Said they'd play but didn't", value: !lines.length ? 'This game has no box score to check.' : missing.length ? missing.map((c) => `${escapeMarkdown(c.player_name)} (${c.team})`).join(', ').slice(0, 1024) : 'Nobody' });
    }
    return embed;
  }

  async function status() {
    return { ...(await settings.reminders()), season: await season(), last: await db('reminder_posts').orderBy('updated_at', 'desc').limit(5) };
  }

  /** What the next game's reminder would look like. Nothing is sent and nobody is pinged. */
  async function preview(channel) {
    const s = await season();
    const g = await db('games').where({ season: s.number, status: 'scheduled' }).where('starts_at', '>', now()).where(notPlayedYet(db)).orderBy('starts_at').first();
    if (!g) return null;
    const { players } = await settings.reminders();
    const m = await checkinMessage(g, channel, { need: players });
    return { content: m.content, embeds: m.embeds, allowedMentions: { parse: [] } };
  }

  function start(c, { office = null, everyMs = MIN } = {}) {
    client = c;
    office?.events.on('schedule', (ev) => onSchedule(ev).catch((err) => logger.warn(`[reminders] ${err.message}`)));
    let busy = false;
    clearInterval(timer);
    timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      await tick().catch((err) => logger.warn(`[reminders] ${err.message}`));
      busy = false;
    }, everyMs);
    timer.unref();
    settings.gameTimes().then((cfg) => (timesOn = !!cfg.channel), () => {});
  }

  return { tipoffPreview, tick, start, stop: () => clearInterval(timer), answer, report, status, preview, onSchedule };
}
