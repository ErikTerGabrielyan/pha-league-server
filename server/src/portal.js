// The Transfer Portal: free agents post that they're looking for a team, teams post that they're looking for players.
// One set of posts for the hub's tab and for #looking-for-team and #looking-for-players in Discord, with the same
// limits wherever they're made. What a post shows (stats, record, key players) is saved with it, so the picture in
// Discord and the card in the hub always say the same.
//
// Every change fires a 'portal' event on the office: posted, closed, interest. The bot listens (bot/portal-commands.js).
import { totalPer } from './per.js';
import { LeagueError, teamRecords } from './league.js';
import { fmtTime } from './office.js';
import { BACKUPS, POSITIONS } from './signups.js';
import { addUp } from './stats.js';
import { trophyCase } from './trophies.js';

const DAY = 24 * 3600_000;
export const EVERY = { lft: 7 * DAY, lfp: DAY }; // how often one person can post
export const OPEN_FOR = { lft: 14 * DAY, lfp: 7 * DAY }; // how long a post stays up
// A mistake doesn't cost a post: change it while it's up, or take it down soon after and post again.
export const EDITS_MAX = 5; // changes to one post
export const BACK_MS = 10 * 60_000; // taken down this soon, a post doesn't count
export const BACK_MAX = 2; // that many times a week for a player, a day for an owner or coach
export const NOTE_MAX = 120;
export const SHOWS = { season: 'This season', career: 'Career', best: 'Best season', awards: 'Awards and titles' };
/** Backgrounds for the picture, one picked at random per post. Drawn ones are in media/templates/portal.html. */
export const LOOKS = {
  lft: ['lights', 'rays', 'confetti', 'chevrons', 'streaks', 'pic:goal', 'pic:corner', 'pic:hall'],
  lfp: ['stripes', 'playbook', 'slash', 'streaks', 'chevrons', 'pic:walkway', 'pic:goalmouth', 'pic:stadium'],
  block: ['slash', 'streaks', 'chevrons', 'rays', 'stripes'], // the trade block (trade-block.js), in the team's colors
};
export const anyLook = (kind, not = null) => {
  const list = LOOKS[kind].filter((l) => l !== not);
  return list[Math.floor(Math.random() * list.length)];
};

const key = (s) => String(s ?? '').trim().toLowerCase();
const LINK = /https?:|www\.|discord\s*\.|\b[a-z0-9-]+\.(com|net|org|gg|io|me|tv|xyz|link|ly|co)\b/i;

/** The message on a post: one line, no links, and no emoji because the picture's font has none. */
export function cleanNote(text) {
  const t = String(text ?? '').normalize('NFC').replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\u20e3]/gu, '').replace(/[\p{C}\s]+/gu, ' ').trim();
  if (LINK.test(t)) throw new LeagueError('bad_request', "Links can't go in the message.");
  if ([...t].length > NOTE_MAX) throw new LeagueError('bad_request', `Keep the message to ${NOTE_MAX} characters.`);
  return t;
}

const nth = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
const num = (v) => (v === null || v === undefined ? '-' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }));
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What a player chose to show, from their stats page (stats.js). page is null for someone without any. */
export function statCard(page, { show, goalie, currentSeason }) {
  const NEW = { title: 'New to the league', side: '', cells: [], lines: ['Looking for a first season in the league'], honors: '', trophies: [] };
  if (!page) return NEW;
  const count = new Map();
  for (const a of page.awards) count.set(a.award, [...(count.get(a.award) ?? []), a.season]);
  const honors = [
    page.hof && 'Hall of Fame',
    page.titles.length && (page.titles.length > 1 ? `${page.titles.length}x champion` : `Champion (${page.titles[0].season})`),
    ...[...count].map(([name, seasons]) => (seasons.length > 1 ? `${seasons.length}x ${name}` : `${name} (${seasons[0]})`)),
    page.allStar > 0 && `${page.allStar}x All-Star`,
  ].filter(Boolean);
  const line = honors.slice(0, 3).join('  /  ');
  // The picture shows these. The words stand in on posts saved before there were trophies.
  const trophies = trophyCase({ ...page, titles: page.titles.map((t) => t.season), allStars: page.allStarSeasons });
  if (show === 'awards' && honors.length) {
    const rows = [];
    for (let i = 0; i < honors.length && rows.length < 3; i += 2) rows.push(honors.slice(i, i + 2).join('  /  '));
    return { title: SHOWS.awards, side: plural(page.seasons, 'season'), cells: [], lines: rows, honors: '', trophies };
  }

  const cells = (o, kept) => [
    ...(kept
      ? [[num(o.gp), 'Games'], [num(o.sv), 'Saves'], [o.svp === null || o.svp === undefined ? '-' : `${Math.round(o.svp)}%`, 'Save %'], [num(o.w), 'Wins'], [num(o.ast), 'Assists']]
      : [[num(o.gp), 'Games'], [num(o.pts), 'Points'], [num(o.ast), 'Assists'], [num(o.tka), 'Takeaways'], [num(o.int), 'Interceptions']]),
    ...(o.per === null || o.per === undefined ? [] : [[o.per.toFixed(1), 'PER']]), // src/per.js; left off when not tracked
  ];
  // A player can be traded in a season: their lines for it count as one.
  const bySeason = (part, kept) => {
    const keys = kept ? ['gp', 'sv', 'ga', 'w', 'ast'] : ['gp', 'pts', 'ast', 'tka', 'int'];
    const all = new Map();
    for (const r of part.seasons) all.set(r.n, [...(all.get(r.n) ?? []), r]);
    return [...all].map(([n, rows]) => {
      const o = addUp(rows, keys);
      o.per = kept ? totalPer([], rows).gk : totalPer(rows, []).f;
      const faced = (o.sv ?? 0) + (o.ga ?? 0);
      return { n, label: rows[0].season, test: rows[0].test, ...o, svp: kept && faced ? (o.sv / faced) * 100 : null };
    });
  };
  const worth = (o, kept) => (kept ? (o.sv ?? 0) : (o.pts ?? 0) + (o.ast ?? 0) + 0.5 * ((o.tka ?? 0) + (o.int ?? 0)));
  // The side they play comes first. Somebody changing position shows what they have on the other one.
  const sides = [goalie, !goalie].map((kept) => ({ kept, part: kept ? page.goal : page.field })).filter((s) => s.part.seasons.length);
  const order = show === 'season' ? ['season', 'career'] : show === 'best' ? ['best', 'career', 'season'] : ['career', 'season'];
  for (const what of order) {
    for (const { kept, part } of sides) {
      const list = bySeason(part, kept);
      if (what === 'career' && part.career) return { title: 'Career', side: plural(list.filter((s) => !s.test).length, 'season'), cells: cells(part.career, kept), lines: [], honors: line, trophies };
      if (what === 'season') {
        const now = list.find((s) => s.n === currentSeason && s.gp > 0);
        if (now) return { title: 'This season', side: now.label, cells: cells(now, kept), lines: [], honors: line, trophies };
      }
      if (what === 'best') {
        const best = list.filter((s) => !s.test).sort((a, b) => worth(b, kept) - worth(a, kept))[0];
        if (best && worth(best, kept) > 0) return { title: 'Best season', side: best.label, cells: cells(best, kept), lines: [], honors: line, trophies };
      }
    }
  }
  return honors.length ? statCard(page, { show: 'awards', goalie, currentSeason }) : NEW;
}

export function createPortal({ db, league, office, linking, stars, stats, now = () => Date.now() }) {
  let last = Promise.resolve();
  /** One at a time, so pressing twice can't get past a limit. */
  const inTurn = (fn) => {
    const job = last.then(fn);
    last = job.catch(() => {});
    return job;
  };

  const out = (r) => {
    const card = JSON.parse(r.card);
    return { id: Number(r.id), kind: r.kind, at: Number(r.created_at), until: Number(r.created_at) + OPEN_FOR[r.kind], author: r.roblox_user_id, team: r.team ?? null, note: r.note, background: r.background, closed: r.closed_at ? r.closed_why : null, edits: Number(r.edits), givenBack: !!r.given_back, channelId: r.channel_id ?? null, messageId: r.message_id ?? null, ...card };
  };
  const byId = async (id) => {
    const r = /^\d{1,9}$/.test(String(id ?? '')) ? await db('portal_posts').where({ id: Number(id) }).first() : null;
    return r ? out(r) : null;
  };
  const spotOf = (season, rid) => db('roster').where({ season, roblox_user_id: rid }).whereNull('left_at').first();

  async function close(post, why, { givenBack = false } = {}) {
    const done = await db('portal_posts').where({ id: post.id }).whereNull('closed_at').update({ closed_at: now(), closed_why: String(why).slice(0, 60), given_back: givenBack });
    if (done) office.announce('portal', { action: 'closed', post: { ...post, closed: why, givenBack } });
    return !!done;
  }

  /** Posts still up, newest first. Ones that have run out, or whose player has found a team, are taken down here. */
  async function open() {
    const rows = await db('portal_posts').whereNull('closed_at').orderBy('created_at', 'desc').orderBy('id', 'desc');
    if (!rows.length) return [];
    const { number: season } = await league.currentSeason();
    const teams = Object.fromEntries((await league.listTeams()).map((t) => [t.code, t]));
    const signed = new Map((await db('roster').where({ season }).whereNull('left_at').whereNotNull('roblox_user_id')).map((r) => [String(r.roblox_user_id), r.team]));
    const up = [];
    for (const r of rows) {
      const p = out(r);
      const why = Number(r.season) !== season ? 'The season is over'
        : p.kind === 'lft' && signed.has(p.author) ? `Joined the ${teams[signed.get(p.author)]?.name ?? signed.get(p.author)}`
        : p.kind === 'lfp' && !teams[p.team] ? 'Team no longer active'
        : p.until <= now() ? 'This post has ended' : null;
      if (why) await close(p, why);
      else up.push(p);
    }
    return up;
  }
  // A signing takes the player's post down right away, wherever it was made.
  office.events.on('transaction', () => void open().catch((err) => console.warn(`[portal] ${err.message}`)));

  // ---------------------------------------------------------------- who may post, and when
  const soon = (kind, at) => Object.assign(new LeagueError('too_soon', `You can post once ${kind === 'lft' ? 'a week' : 'a day'}. Your next one can go up ${fmtTime(at)}.`), { nextAt: at });
  const byPerson = (kind, { author, discordUserId }) => db('portal_posts').where({ kind }).where((q) => q.where({ roblox_user_id: author }).orWhere({ discord_user_id: discordUserId }));
  async function lastBy(kind, link) {
    const r = await byPerson(kind, { author: link.robloxUserId, discordUserId: link.discordUserId }).where({ given_back: false }).orderBy('created_at', 'desc').first();
    return Number(r?.created_at ?? 0);
  }
  async function mainLink(rid) {
    const link = rid && linking ? await linking.getLinkByRoblox(String(rid)) : null;
    if (!link) throw new LeagueError('not_linked', 'Link your Discord first: get a code in the game and use /link with it in Discord.');
    if (link.linkType === 'alt') throw new LeagueError('alt_account', "That's an alt account. Use your main account.");
    return link;
  }
  /** Throws unless this player is a linked free agent who runs no team. */
  async function assertFree(rid) {
    const link = await mainLink(rid);
    const { number: season } = await league.currentSeason();
    const spot = await spotOf(season, link.robloxUserId);
    if (spot) throw new LeagueError('on_team', `This is for free agents, and you're on ${spot.team}.`);
    if ((await office.teamsManagedBy({ robloxUserId: link.robloxUserId })).length) throw new LeagueError('on_team', 'This is for free agents, and you run a team.');
    await office.freeAgency?.assertNotLate(link.robloxUserId);
    return link;
  }
  /** Who may have a post of this kind at all, whenever their last one was. */
  async function eligible(kind, rid, team = null) {
    if (kind === 'lft') return { link: await assertFree(rid) };
    const link = await mainLink(rid);
    const mine = await office.teamsManagedBy({ robloxUserId: link.robloxUserId });
    if (!mine.length) throw new LeagueError('forbidden', "Only a team's owner, head coach or assistant coach can post for it.");
    if (team && !mine.includes(team)) throw new LeagueError('forbidden', "You don't run that team.");
    return { link, team: team ?? mine[0] };
  }
  async function may(kind, rid, team = null) {
    const who = await eligible(kind, rid, team);
    const next = (await lastBy(kind, who.link)) + EVERY[kind];
    if (next > now()) throw soon(kind, next);
    return who;
  }
  /** This person's own post that's up, for changing. */
  async function editable(kind, rid, team = null) {
    const p = (await open()).find((x) => x.kind === kind && x.author === String(rid) && (!team || x.team === team));
    if (!p) throw new LeagueError('no_offer', "You don't have a post up to change.");
    if (p.edits >= EDITS_MAX) throw new LeagueError('too_many', `You've changed this post ${EDITS_MAX} times, which is the most.`);
    return p;
  }
  const backLeft = async (p) => {
    const r = await db('portal_posts').where({ id: p.id }).first();
    const used = (await byPerson(p.kind, { author: r.roblox_user_id, discordUserId: r.discord_user_id }).where({ given_back: true }).where('created_at', '>', now() - EVERY[p.kind])).length;
    return Math.max(0, BACK_MAX - used);
  };
  /** Until when taking this post down gives the post back, or null. */
  const backUntil = async (p) => (now() < p.at + BACK_MS && (await backLeft(p)) ? p.at + BACK_MS : null);

  // ---------------------------------------------------------------- what a post shows
  const pageOf = async (who) => {
    try {
      return await stats.player(who);
    } catch (err) {
      if (err instanceof LeagueError) return null;
      throw err;
    }
  };

  async function playerCard({ robloxUserId: id, robloxUsername: name }, { position, backup, show }) {
    const { number } = await league.currentSeason();
    const page = await pageOf({ id, name });
    const goalie = position === 'Goalkeeper' || (position === 'Anywhere' && (page?.goal.career?.gp ?? 0) > (page?.field.career?.gp ?? 0));
    return { playerId: id, name, position, backup: backup ?? null, show, stars: (await stars.ratingOf(id, name))?.stars ?? null, stats: statCard(page, { show, goalie, currentSeason: number }) };
  }

  async function teamCard(code, positions) {
    const { season, teams } = await office.teamsWithRosters();
    const t = teams.find((x) => x.code === code);
    const rec = (await teamRecords(db, season))[code] ?? { wins: 0, losses: 0 };
    const pub = await league.publicLeague();
    const active = new Set(teams.map((x) => x.code));
    const table = (pub.seasons.find((s) => Number(s.n) === season)?.standings ?? []).filter((r) => active.has(r.team));
    const at = rec.wins + rec.losses ? table.findIndex((r) => r.team === code) + 1 : 0;
    const owner = t.ownerRobloxId;
    // Key players: the best rated, then whoever has done the most this season.
    const done = new Map();
    for (const l of await db('stat_lines').where({ team: code }).whereIn('game_id', db('games').where({ season, status: 'final' }).select('id'))) {
      done.set(key(l.player_name), (done.get(key(l.player_name)) ?? 0) + ['pts', 'ast', 'sv', 'tka', 'int'].reduce((sum, k) => sum + Number(l[k] ?? 0), 0));
    }
    const shine = (p) => done.get(key(p.name)) ?? 0;
    const people = t.roster.filter((p) => String(p.robloxUserId) !== String(owner)).sort((a, b) => (b.stars ?? -1) - (a.stars ?? -1) || shine(b) - shine(a) || (key(a.name) < key(b.name) ? -1 : 1)).slice(0, 3);
    return {
      teamName: t.name, positions, record: `${rec.wins}-${rec.losses}`, place: at ? nth(at) : null, placeOf: at ? `of ${active.size} teams` : null,
      owner: owner ? { id: String(owner), name: (await office.nameOf(owner)) ?? 'Owner' } : null,
      people: people.map((p) => ({ id: p.robloxUserId ?? null, name: p.name, stars: p.stars ?? null })),
    };
  }

  // ---------------------------------------------------------------- posting
  /** Checks everything and works out the post without putting it up. Discord shows it as a preview first. */
  async function prepare(kind, { user, team, position, backup, show = 'career', positions, note, background, edit = false } = {}) {
    const text = cleanNote(note);
    // edit: work out a change to the post they have up. It doesn't count as a new one.
    const old = edit ? await editable(kind, user, team) : null;
    const allowed = old ? eligible : may;
    background ??= old?.background;
    if (kind === 'lft') {
      const { link } = await allowed(kind, user);
      if (!POSITIONS.includes(position)) throw new LeagueError('bad_request', `Choose a position: ${POSITIONS.join(', ')}.`);
      backup = backup && backup !== position && position !== 'Anywhere' ? backup : null;
      if (backup && !BACKUPS.includes(backup)) throw new LeagueError('bad_request', `Choose a backup position: ${BACKUPS.join(', ')}.`);
      if (!SHOWS[show]) throw new LeagueError('bad_request', `Choose what to show: ${Object.values(SHOWS).join(', ')}.`);
      return { kind, edit: old?.id ?? null, link, author: link.robloxUserId, team: null, note: text, background: background ?? anyLook(kind), card: await playerCard(link, { position, backup, show }) };
    }
    const list = [...new Set(Array.isArray(positions) ? positions : [])];
    const who = await allowed(kind, user, old?.team ?? team);
    if (!list.length || list.some((p) => !BACKUPS.includes(p))) throw new LeagueError('bad_request', `Choose the positions you need: ${BACKUPS.join(', ')}.`);
    return { kind, edit: old?.id ?? null, link: who.link, author: who.link.robloxUserId, team: who.team, note: text, background: background ?? anyLook(kind), card: await teamCard(who.team, list) };
  }

  /**
   * Put a prepared post up. send(post) is how Discord's own commands put it in the channel: if that fails, the post never
   * counted and the one before it stays up.
   */
  const post = (draft, { send = null } = {}) => inTurn(async () => {
    await may(draft.kind, draft.author, draft.team); // it may have changed since the preview
    const { number: season } = await league.currentSeason();
    const before = (await open()).filter((p) => p.kind === draft.kind && (draft.kind === 'lft' ? p.author === draft.author : p.team === draft.team));
    const row = { season, kind: draft.kind, roblox_user_id: draft.author, discord_user_id: draft.link.discordUserId, team: draft.team, note: draft.note, background: draft.background, card: JSON.stringify(draft.card), created_at: now() };
    const [id] = await db('portal_posts').insert(row).returning('id');
    const made = await byId(typeof id === 'object' ? id.id : id);
    if (send) {
      try {
        await send(made);
      } catch (err) {
        if (!(await byId(made.id)).messageId) {
          await db('portal_posts').where({ id: made.id }).del();
          throw err;
        }
      }
    }
    for (const p of before) await close(p, 'There is a newer post');
    office.announce('portal', { action: 'posted', post: made, sent: !!send });
    return made;
  });

  /** Change the post that's up. send(post) changes the message in Discord first: if that fails, nothing changes. */
  const change = (draft, { send = null } = {}) => inTurn(async () => {
    await eligible(draft.kind, draft.author, draft.team);
    const p = await editable(draft.kind, draft.author, draft.team);
    if (p.id !== draft.edit) throw new LeagueError('no_offer', 'That post is no longer up.');
    const count = (await interestOf([p.id])).length;
    const next = { ...p, ...draft.card, note: draft.note, background: draft.background, edits: p.edits + 1 };
    if (send) await send(next, count);
    await db('portal_posts').where({ id: p.id }).update({ note: draft.note, background: draft.background, card: JSON.stringify(draft.card), edits: next.edits });
    office.announce('portal', { action: 'edited', post: next, count, sent: !!send });
    return next;
  });

  const posted = (id, { channelId, messageId }) => db('portal_posts').where({ id }).update({ channel_id: channelId, message_id: messageId });

  /** Take a post down: its author, anyone who runs the team, or staff. Soon after posting it doesn't count (BACK_MS). */
  async function takeDown({ id, user, staff = false }) {
    const p = await byId(id);
    if (!p || p.closed) throw new LeagueError('no_offer', 'That post is already down.');
    const own = p.author === String(user) || (!!p.team && !!user && (await office.teamsManagedBy({ robloxUserId: String(user) })).includes(p.team));
    if (!staff && !own) throw new LeagueError('forbidden', "That isn't your post.");
    const givenBack = own && (await backUntil(p)) !== null;
    await close(p, own ? 'Taken down' : 'Taken down by staff', { givenBack });
    return { ...p, givenBack };
  }

  // ---------------------------------------------------------------- interest in a team
  const interestOf = async (ids) => (ids.length ? db('portal_interest').whereIn('post_id', ids).whereNull('withdrawn_at').orderBy('created_at') : []);

  const interest = ({ id, user, off = false }) => inTurn(async () => {
    const p = (await open()).find((x) => String(x.id) === String(id) && x.kind === 'lfp');
    if (!p) throw new LeagueError('no_offer', 'That post is no longer up.');
    const link = off ? await mainLink(user) : await assertFree(user);
    const where = { post_id: p.id, roblox_user_id: link.robloxUserId };
    const had = await db('portal_interest').where(where).first();
    if (off) {
      if (!had || had.withdrawn_at) throw new LeagueError('no_offer', "You haven't told them you're interested.");
      await db('portal_interest').where(where).update({ withdrawn_at: now() });
    } else {
      if (had && !had.withdrawn_at) throw new LeagueError('duplicate', `The ${p.teamName} already know you're interested.`);
      if (had) await db('portal_interest').where(where).update({ withdrawn_at: null });
      else await db('portal_interest').insert({ ...where, player_name: link.robloxUsername, created_at: now() });
    }
    const count = (await interestOf([p.id])).length;
    // again: they took it back and changed their mind. The coaches were told the first time.
    office.announce('portal', { action: 'interest', post: p, player: { id: link.robloxUserId, name: link.robloxUsername, discordUserId: link.discordUserId }, off, again: !!had, count });
    return { post: p, count };
  });

  // ---------------------------------------------------------------- for the hub
  async function mayView(kind, rid, mine) {
    const own = mine.find((p) => p.kind === kind)?.id ?? null;
    const wrote = mine.find((p) => p.kind === kind && p.author === rid);
    const fix = { editsLeft: wrote ? Math.max(0, EDITS_MAX - wrote.edits) : 0, backUntil: wrote ? await backUntil(wrote) : null };
    try {
      await may(kind, rid);
      return { can: true, postId: own, ...fix };
    } catch (err) {
      if (!(err instanceof LeagueError)) throw err;
      return { can: false, why: err.message, nextAt: err.nextAt ?? null, postId: own, ...fix };
    }
  }

  async function view(user) {
    const rid = String(user ?? '');
    const up = await open();
    const runs = rid ? await office.teamsManagedBy({ robloxUserId: rid }) : [];
    const all = await interestOf(up.filter((p) => p.kind === 'lfp').map((p) => p.id));
    const mine = up.filter((p) => p.author === rid || runs.includes(p.team));
    const common = (p) => ({ id: p.id, at: p.at, until: p.until, mine: mine.includes(p), note: p.note });
    const lfp = [];
    for (const p of up.filter((x) => x.kind === 'lfp')) {
      const who = all.filter((i) => Number(i.post_id) === p.id);
      const { positions, record, place, placeOf, owner, people } = p;
      const row = { ...common(p), teamId: p.team, positions, record, place, placeOf, owner, people, count: who.length, interested: who.some((i) => i.roblox_user_id === rid) };
      // Who asked is between them and the team.
      if (runs.includes(p.team)) row.who = await Promise.all(who.map(async (i) => ({ id: i.roblox_user_id, name: i.player_name, stars: (await stars.ratingOf(i.roblox_user_id, i.player_name))?.stars ?? null, at: Number(i.created_at) })));
      lfp.push(row);
    }
    return {
      lft: up.filter((p) => p.kind === 'lft').map((p) => ({ ...common(p), playerId: p.playerId, name: p.name, position: p.position, backup: p.backup, stars: p.stars, stats: p.stats })),
      lfp,
      me: { lft: await mayView('lft', rid, mine), lfp: await mayView('lfp', rid, mine) },
    };
  }

  return { prepare, post, change, backUntil, posted, open, byId, takeDown, interest, view, may, assertFree };
}
