// The two game-facing routes the PHA hub / Front Office place calls:
//   GET  /v1/hub?user=<robloxUserId>[&staff=1]     everything one screen needs
//   POST /v1/hub/action  {user, action, ...}        one move; replies {ok, message} or {error, message}
// "user" is the Roblox ID the Roblox *server* sees (never a value a client sent). "staff" is set by the place
// when the player holds a staff rank in the group. Full contract: docs/HUB-API.md.
import { LeagueError, teamRecords } from './league.js';
import { fmtTime } from './office.js';
import { createSignups } from './signups.js';
import { createHistory } from './history.js';
import { createVenues } from './venues.js';
import { createBoard } from './board.js';
import { createArenaGames } from './arena-games.js';
import { createSettings } from './settings.js';
import { createStarVotes } from './star-votes.js';
import { createStats } from './stats.js';
import { createPortal } from './portal.js';
import { createTradeBlock } from './trade-block.js';
import { createDraftTimes } from './draft-times.js';
import { createSeasonSchedule } from './season-schedule.js';
import { claimText } from './free-agency.js';

export function createHub({ db, league, office, linking, signups = createSignups({ db }), history = createHistory({ db, league }), venues = createVenues({ db, league }), arenaGames = createArenaGames({ db, league, office, settings: createSettings(db) }), stats = createStats({ league }), stars = createStarVotes({ db, league, linking, signups, settings: createSettings(db), stats }), portal = createPortal({ db, league, office, linking, stars, stats }), block = createTradeBlock({ db, league, office, stars, stats }), featured = null, draftTimes = createDraftTimes({ db, league, office, linking, signups, settings: createSettings(db), stars }) }) {
  const weeks = createSeasonSchedule({ db, league, office, settings: createSettings(db) });

  const board = createBoard({ db, league, venues, signups, weeks });

  function offerText(o, teamName) {
    const from = teamName(o.fromTeam);
    if (o.kind === 'sign') return `${from} offer ${o.name} a contract${o.role && o.role !== 'P' ? ` as ${o.role === 'HC' ? 'head coach' : 'assistant coach'}` : ''}${o.stars === null || o.stars === undefined ? '' : ` (${o.stars}★)`}`;
    if (o.kind === 'trade') {
      const give = (o.giveNames ?? []).filter(Boolean).join(', ') || 'nothing';
      const get = (o.getNames ?? []).filter(Boolean).join(', ') || 'nothing';
      return `${from} propose a trade with ${teamName(o.toTeam)}: ${give} for ${get}`;
    }
    if (o.kind === 'game') return `${from} ${o.instead ? 'offer' : 'want to play'} ${teamName(o.toTeam)}${o.instead ? ' another time for their game:' : ' on'} ${fmtTime(o.at)}${o.venue ? ` at ${o.venue}` : ''}`;
    if (o.kind === 'brand') {
      const what = [o.name && `the name ${o.name}`, (o.primary || o.secondary) && `the colors ${[o.primary, o.secondary].filter(Boolean).join(' and ')}`, o.logo && `the logo ${o.logo}`, o.picture && 'a new logo (staff can see and answer it in Discord)'].filter(Boolean);
      return `${from} ask league staff for ${what.join(', ')}`;
    }
    if (o.kind === 'move' && o.postpone) return `${from} ask ${teamName(o.toTeam)} to postpone their game${o.was ? ` on ${fmtTime(o.was)}` : ''}`;
    if (o.kind === 'move') return `${from} ${o.instead ? `offer ${teamName(o.toTeam)} another time for their game:` : `ask ${teamName(o.toTeam)} to ${o.was ? 'move' : 'play'} their game ${o.was ? 'to' : 'on'}`} ${fmtTime(o.at)}`;
    return `${from} offer`;
  }

  function txText(t, teamName) {
    switch (t.type) {
      case 'SIGN':
        return `${teamName(t.to)} signed ${t.player}`;
      case 'DRAFT':
        return `${teamName(t.to)} drafted ${t.player}`;
      case 'HIRE':
        return `${teamName(t.to)} hired ${t.player} as ${t.role === 'HC' ? 'head coach' : 'assistant coach'}`;
      case 'RELEASE':
        return `${teamName(t.from)} released ${t.player}`;
      case 'FIRE':
        return `${teamName(t.from)} parted ways with coach ${t.player}`;
      case 'TRADE':
        return `${t.player} traded from ${teamName(t.from)} to ${teamName(t.to)}`;
      default:
        return `${t.type} ${t.player}`;
    }
  }

  /** The Game of the Week. Never worth failing the whole screen over. */
  const featuredView = async () => (featured ? featured.view().catch((err) => void console.warn(`[hub] game of the week: ${err.message}`)) : null) ?? null;

  async function view(user, { staff = false } = {}) {
    const rid = String(user ?? '');
    const actor = { robloxUserId: rid, staff };
    const seasonRow = await db('seasons').where({ is_current: true }).first();
    const { number: season, cap } = await league.currentSeason();
    const { teams } = await office.teamsWithRosters();
    const names = Object.fromEntries(teams.map((t) => [t.code, t.name]));
    const teamName = (c) => names[c] ?? c;
    const records = await teamRecords(db, season);

    const link = rid && linking ? await linking.getLinkByRoblox(rid) : null;
    const owned = teams.find((t) => t.ownerRobloxId === rid);
    const spot = rid ? await db('roster').where({ season, roblox_user_id: rid }).whereNull('left_at').first() : null;
    let role = null;
    let teamId = null;
    if (owned) [role, teamId] = ['owner', owned.code];
    else if (spot && ['HC', 'AHC'].includes(spot.role)) [role, teamId] = ['coach', spot.team];
    else if (spot) [role, teamId] = ['player', spot.team];
    else if (staff) role = 'staff';

    const ownerIds = teams.map((t) => t.ownerRobloxId).filter(Boolean);
    const ownerNames = Object.fromEntries(await Promise.all(ownerIds.map(async (id) => [id, await office.nameOf(id)])));

    const starsOf = await league.lastStarsOf(season);
    const freeAgents = (await office.freeAgents({ viewer: rid })).map((fa) => ({ id: fa.robloxUserId, name: fa.name, stars: starsOf(fa.name) }));

    // Only this season's games, so a new season doesn't open with the last one's results.
    const games = [...(await office.upcoming({ season, limit: 30 })), ...(await office.recentResults({ season, limit: 10 }))];
    const moves = await db('offers').where({ kind: 'move', status: 'pending' });
    const moveFor = Object.fromEntries(
      moves.map((m) => {
        const p = JSON.parse(m.payload || '{}');
        // A request to postpone has no new time. It carries the old one, because older hubs show a time here.
        return [m.game_id, { id: String(m.id), at: p.at ?? p.was ?? null, byTeamId: m.from_team, postpone: !!p.postpone, instead: p.instead ?? null }];
      })
    );

    const offers = (await office.offersFor(actor)).map((o) => ({
      id: o.id,
      kind: o.kind,
      // Who would be released is only for the team that made the offer.
      text: offerText(o, teamName) + (o.releaseNames && (o.canWithdraw || staff) && o.toPlayer !== rid ? `. Releases ${o.releaseNames.join(' and ')} if they sign` : '') + (o.held ? '. On hold: no room under the star cap right now' : ''),
      held: o.held,
      fromTeamId: o.fromTeam,
      toTeamId: o.toTeam,
      toPlayerId: o.toPlayer,
      gameId: o.gameId,
      at: ['move', 'game'].includes(o.kind) ? o.at ?? null : undefined,
      canCounter: o.canAnswer && ['move', 'game'].includes(o.kind),
      canAnswer: o.canAnswer && !o.picture, // a picked logo is answered in Discord, where staff can see it
      canWithdraw: o.canWithdraw,
      expiresAt: o.expiresAt,
    }));

    const transactions = (await office.recentTransactions(15)).map((t) => ({ at: t.at, text: txText(t, teamName) }));

    const gameRow = (g) => ({ id: g.id, at: g.startsAt, week: g.week, homeId: g.home, awayId: g.away, status: g.status, homeScore: g.homeScore, awayScore: g.awayScore, venue: g.venue, primetime: g.primetime, jerseys: g.jerseys, move: moveFor[g.id] ?? null });
    const schedule = games.map(gameRow);
    // Games without a time are on their own: an older hub would show them as played.
    const postponed = (await office.upcoming({ season, limit: 100, includeLive: false, also: ['postponed'] })).filter((g) => g.status === 'postponed').map(gameRow);
    const nextWeek = (await weeks.hidden()).find((w) => w.at);

    return {
      season: { number: season, name: seasonRow?.name ?? `Season ${season}`, cap },
      me: { id: rid, linked: !!link, discordUsername: link?.discordUsername ?? null, role, teamId, staff: !!staff, rating: rid ? await stars.ratingOf(rid, link?.robloxUsername ?? '') : null },
      teams: teams.map((t) => ({
        id: t.code,
        name: t.name,
        short: t.nick ?? t.code,
        color: t.primary ?? null,
        color2: t.secondary ?? null,
        logo: t.logo ?? null,
        ownerId: t.ownerRobloxId,
        ownerName: t.ownerRobloxId ? ownerNames[t.ownerRobloxId] ?? null : null,
        wins: records[t.code]?.wins ?? 0,
        losses: records[t.code]?.losses ?? 0,
        capUsed: t.capUsed,
        players: t.roster.map((p) => ({ id: p.robloxUserId, name: p.name, role: p.role, stars: p.stars })),
      })),
      freeAgents,
      schedule,
      postponed,
      featured: await featuredView(),
      nextRelease: nextWeek ? { week: nextWeek.week, at: nextWeek.at } : null,
      offers,
      transactions,
      signup: await signups.view(rid),
      ratings: await stars.view(rid), // the board's star vote, null for anyone who may not vote
      draftTimes: await draftTimes.view(rid), // when owners can draft. null for everybody but owners and the board
      history: await history.view(rid),
      venues: rid ? await venues.view(rid, { staff, schedule }) : null,
      freeAgency: await office.freeAgency.view(rid ? await office.teamsManagedBy({ robloxUserId: rid }) : []),
      portal: await portal.view(rid),
      tradeBlock: await block.view(),
      signRelease: true, // offer_sign takes releaseIds
      stats: true, // this server answers /v1/stats, so the hub can show its Stats tab
    };
  }

  async function act(body = {}) {
    const user = String(body.user ?? '');
    if (!/^\d{1,20}$/.test(user)) throw new LeagueError('bad_request', 'Missing user.');
    const actor = { robloxUserId: user, staff: !!body.staff };
    const myTeam = async () => {
      const mine = await office.teamsManagedBy(actor);
      if (!mine.length) throw new LeagueError('forbidden', "You don't run a team.");
      return mine[0];
    };
    const names = ((all) => (code) => all.find((t) => t.code === code)?.name ?? code)(await league.listTeams());
    switch (body.action) {
      case 'offer_sign': {
        const team = body.fromTeamId ?? (await myTeam());
        const o = await office.offerSign({ team, robloxUserId: body.playerId, stars: actor.staff ? body.stars : undefined, role: body.role, release: body.releaseIds, actor });
        return `Offer sent to ${o.name}. They have 3 days to answer.${o.releaseNames ? ` ${o.releaseNames.join(' and ')} will only be released if they sign.` : ''}`;
      }
      case 'release': {
        const r = await office.releasePlayer({ robloxUserId: body.playerId, actor });
        return `${r.transaction.player} was released.`;
      }
      case 'offer_trade': {
        const mine = await office.teamsManagedBy(actor);
        const from = body.fromTeamId ?? mine[0];
        if (!from) throw new LeagueError('forbidden', "You don't run a team.");
        await office.offerTrade({ team: from, toTeam: body.teamId, give: body.giveIds ?? [], get: body.getIds ?? [], actor });
        return 'Trade offer sent.';
      }
      case 'offer_game': {
        const o = await office.offerGame({ team: body.fromTeamId ?? (await myTeam()), toTeam: body.teamId, at: body.at, venue: body.venue, actor });
        return `Schedule request sent to ${names(o.toTeam)} for ${fmtTime(o.at)}.`;
      }
      case 'team_edit': {
        await office.offerBrand({ team: body.fromTeamId ?? (await myTeam()), name: body.name, primary: body.color, secondary: body.color2, logo: body.logo, actor });
        return 'Sent to league staff. It changes once they approve it.';
      }
      case 'offer_move': {
        const o = await office.offerMove({ gameId: body.gameId, at: body.at, postpone: body.postpone === true, team: body.fromTeamId, actor });
        return o.postpone ? `Asked ${names(o.toTeam)} to postpone the game.` : `Offered ${names(o.toTeam)} ${fmtTime(o.at)}.`;
      }
      case 'counter': {
        const o = await office.counterOffer({ id: body.offerId, at: body.at, postpone: body.postpone === true, actor });
        return o.postpone ? `Asked ${names(o.toTeam)} to postpone the game instead.` : `Offered ${names(o.toTeam)} ${fmtTime(o.at)} instead.`;
      }
      case 'answer': {
        if (body.accept && (await office.offersFor(actor)).some((o) => o.id === String(body.offerId) && o.picture)) throw new LeagueError('bad_request', 'Answer this one in Discord, where you can see the logo.');
        const { message } = await office.answerOffer({ id: body.offerId, accept: !!body.accept, actor });
        return message;
      }
      case 'withdraw': {
        await office.withdrawOffer({ id: body.offerId, actor });
        return 'Offer withdrawn.';
      }
      case 'signup': {
        const r = await signups.add({ user, name: body.name, position: body.position, experience: body.experience, note: body.note, oldNames: body.oldNames, backup: body.backup });
        const sent = await history.fromSignup({ user, name: body.name, oldNames: r.oldNames, dropped: r.dropped }).catch((err) => {
          console.warn(`[signups] old names of ${user}: ${err.message}`); // the signup itself is saved
          return [];
        });
        if (!r.changed) office.announce('transaction', { kind: 'signup', robloxUserId: String(user), player: String(body.name).trim(), season: r.season });
        return `${r.changed ? 'Your signup is updated.' : `You're signed up for ${r.season}.`}${sent.length ? ` League staff will check that ${sent.join(' and ')} ${sent.length > 1 ? 'were' : 'was'} you.` : ''}${await office.freeAgency.lateNote(user, { fresh: !r.changed })}`;
      }
      case 'waiver_claim': {
        const r = await office.freeAgency.claim({ team: body.fromTeamId ?? (await myTeam()), player: body.playerId, choice: body.choice ?? null, release: body.releaseId ?? null, actor });
        return claimText(r);
      }
      case 'waiver_unclaim':
        return `Your claim on ${(await office.freeAgency.unclaim({ team: body.fromTeamId ?? (await myTeam()), player: body.playerId, actor })).name} is taken back.`;
      case 'owner_apply': {
        const r = await signups.apply({ user, name: body.name, picks: body.picks, owned: body.owned, where: body.where, why: body.why, roster: body.roster });
        return r.changed ? 'Your owner application is updated.' : `Sent. League staff will read your application for ${r.season}.`;
      }
      case 'rate':
        return stars.rate({ user, playerId: body.playerId, stars: body.stars });
      case 'draft_times':
        return draftTimes.save({ user, from: body.from, free: body.free });
      case 'owner_withdraw':
        return (await signups.unapply(user)).removed ? 'Your owner application is taken back.' : "You haven't applied to own a team.";
      case 'claim_history':
        return history.claim({ user, name: body.name, oldName: body.oldName });
      case 'claim_withdraw':
        return history.withdraw(user);
      case 'signup_withdraw': {
        const r = await signups.remove(user);
        return r.removed ? `You're no longer signed up for ${r.season}.` : "You weren't signed up.";
      }
      case 'lft_post':
      case 'lfp_post': {
        const kind = body.action.slice(0, 3);
        await portal.post(await portal.prepare(kind, { user, team: body.fromTeamId, position: body.position, backup: body.backup, show: body.show, positions: body.positions, note: body.note }));
        return kind === 'lft' ? "You're in the Transfer Portal. Teams can offer you a contract from your post." : 'Your team is in the Transfer Portal. Free agents can tell you they want to join.';
      }
      case 'lft_edit':
      case 'lfp_edit':
        await portal.change(await portal.prepare(body.action.slice(0, 3), { user, team: body.fromTeamId, position: body.position, backup: body.backup, show: body.show, positions: body.positions, note: body.note, edit: true }));
        return 'Your post is changed.';
      case 'portal_close':
        return (await portal.takeDown({ id: body.postId, user, staff: actor.staff })).givenBack ? "The post is down. It didn't count, so you can post again." : 'The post is down.';
      case 'interest':
        return `The ${(await portal.interest({ id: body.postId, user })).post.teamName} now know you're interested.`;
      case 'interest_withdraw':
        return `The ${(await portal.interest({ id: body.postId, user, off: true })).post.teamName} no longer have you on their list.`;
      case 'block_add':
        return `${(await block.add({ user, staff: actor.staff, playerId: body.playerId, note: body.note })).name} is on the trade block.`;
      case 'block_remove':
        return `${(await block.remove({ user, staff: actor.staff, playerId: body.playerId })).name} is off the trade block.`;
      case 'facility_status':
        return venues.setStatus({ user, staff: actor.staff, team: body.teamId, status: body.status });
      case 'facility_invite':
        return venues.invite({ user, staff: actor.staff, team: body.teamId, guest: body.guestId, name: body.name });
      case 'facility_challenge':
        return venues.challenge({ user, staff: actor.staff, team: body.teamId, other: body.otherTeamId });
      case 'facility_answer':
        return venues.answer({ user, staff: actor.staff, team: body.teamId, other: body.otherTeamId, accept: body.accept === true });
      case 'facility_uninvite':
        return venues.uninvite({ user, staff: actor.staff, team: body.teamId, guest: body.guestId });
      default:
        throw new LeagueError('bad_request', `Unknown action "${body.action}".`);
    }
  }

  return { view, act, board, venues, arenaGames, stats, stars, portal, block, draftTimes };
}
