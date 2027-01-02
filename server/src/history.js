// Players who switched Roblox accounts ask to have their old account's history count for the new one.
// Staff decide in Discord (/history). Approved links are applied when the league feed is built (merge-accounts.js).
import { LeagueError } from './league.js';
import { listedAs, nameResolver } from './merge-accounts.js';
import { buildProfiles } from './profiles.js';

const key = (s) => String(s ?? '').trim().toLowerCase();

export function createHistory({ db, league, now = () => Date.now() }) {
  const latest = (id) => db('history_claims').where({ roblox_user_id: String(id) }).whereIn('status', ['pending', 'declined']).orderBy('id', 'desc').first();

  /** What the hub shows one player: old names already counted, and their open or declined request. */
  async function view(id, name = '') {
    const row = await db('league_archive').where({ key: 'league' }).first();
    const archive = row ? JSON.parse(row.json) : {};
    const small = { aka: archive.aka ?? {}, avatars: archive.avatars ?? {} };
    const link = id ? await db('account_links').where({ roblox_user_id: String(id) }).first() : null;
    const spot = id ? await db('roster').where({ roblox_user_id: String(id) }).orderBy('id', 'desc').first() : null;
    const claim = id ? await latest(id) : null;
    const feed = league.withLinks ? await league.withLinks(small) : small;
    const known = listedAs(feed, id, claim?.player_name ?? link?.roblox_username ?? spot?.player_name ?? name);
    return {
      aka: feed.aka?.[known] ?? [],
      request: claim ? { oldName: claim.typed_name, status: claim.status, at: Number(claim.created_at) } : null,
    };
  }

  /**
   * keep: leave the player's other requests alone (the signup form can name several old accounts).
   * feeds: the two league feeds, if the caller already has them.
   */
  async function claim({ user, name, oldName } = {}, { keep = false, feeds = null } = {}) {
    const id = String(user ?? '');
    const player = String(name ?? '').trim();
    const typed = String(oldName ?? '').trim().replace(/^@/, '');
    if (!/^\d{1,20}$/.test(id)) throw new LeagueError('bad_request', 'Missing user.');
    for (const n of [player, typed]) if (!/^[A-Za-z0-9_]{3,20}$/.test(n)) throw new LeagueError('bad_player', 'Type the old Roblox username, 3 to 20 letters, numbers or underscores.');
    if (key(typed) === key(player)) throw new LeagueError('bad_request', 'Type your old username, not this one.');

    const feed = feeds?.joined ?? (await league.publicLeague());
    const mine = listedAs(feed, id, player);
    // The old account naming the new one back is proof, not a second request.
    const back = (await db('history_claims').where({ status: 'pending' })).find((c) => [c.player_name, listedAs(feed, c.roblox_user_id, c.player_name)].some((n) => key(n) === key(typed)) && c.roblox_user_id !== id && key(c.old_name) === key(mine));
    if (back) {
      await db('history_claims').where({ id: back.id }).update({ confirmed: true });
      return `Thanks. You confirmed that this account's history belongs to ${back.player_name}. League staff will check it.`;
    }

    const now_ = nameResolver(feed.aka)(typed);
    if (key(now_) === key(mine)) throw new LeagueError('duplicate', `${typed} already counts for you.`);
    const plain = feeds?.plain ?? (await league.publicLeague({ links: false }));
    const old = nameResolver(plain.aka)(typed);
    const taken = (await approved()).find((l) => key(nameResolver(plain.aka)(l.old_name)) === key(old));
    if (taken) throw new LeagueError('duplicate', `${typed}'s history already counts for ${taken.player_name}. Ask league staff if that's wrong.`);
    const p = buildProfiles(plain).find({ name: old });
    if (!p || !(p.rows.length || p.awards.length || p.titles.length || p.allStar || p.hof)) throw new LeagueError('no_player', `There's no league history for ${typed}. Check the spelling.`);

    await db.transaction(async (trx) => {
      const mineNow = await trx('history_claims').where({ roblox_user_id: id }).whereIn('status', ['pending', 'declined']);
      const listed = keep ? [] : (await trx('signups').where({ roblox_user_id: id })).flatMap((r) => JSON.parse(r.old_names ?? '[]')).map(key);
      const replaced = mineNow.filter((c) => key(c.old_name) === key(p.name) || (!keep && !listed.includes(key(c.typed_name))));
      await trx('history_claims').whereIn('id', replaced.map((c) => c.id)).del();
      await trx('history_claims').insert({ roblox_user_id: id, player_name: player, old_name: p.name, typed_name: typed, old_id: p.id, status: 'pending', confirmed: false, created_at: now() });
    });
    return `Sent. League staff will check that ${typed} was you.`;
  }

  /** Old names from the signup form. Ones with league history become requests for staff; the rest are only listed. */
  async function fromSignup({ user, name, oldNames, dropped = [] }) {
    const id = String(user);
    const had = await db('history_claims').where({ roblox_user_id: id });
    const gone = had.filter((c) => c.status === 'pending' && dropped.some((n) => key(n) === key(c.typed_name)));
    if (gone.length) await db('history_claims').whereIn('id', gone.map((c) => c.id)).del();
    // Asked before (and maybe turned down): changing something else on the form doesn't ask again.
    const fresh = oldNames.filter((n) => !had.some((c) => !gone.includes(c) && c.status !== 'undone' && [c.typed_name, c.old_name].some((x) => key(x) === key(n))));
    if (!fresh.length) return [];
    const feeds = { joined: await league.publicLeague(), plain: await league.publicLeague({ links: false }) };
    const sent = [];
    for (const oldName of fresh) {
      try {
        await claim({ user: id, name, oldName }, { keep: true, feeds });
        sent.push(oldName);
      } catch (err) {
        if (!(err instanceof LeagueError)) throw err; // no history under that name, or it already counts for someone
      }
    }
    return sent;
  }

  async function withdraw(id) {
    const n = await db('history_claims').where({ roblox_user_id: String(id) }).whereIn('status', ['pending', 'declined']).del();
    return n ? 'Request taken back.' : 'You have no open request.';
  }

  const approved = () => db('history_claims').where({ status: 'approved' }).orderBy('decided_at').orderBy('id');

  /** Open requests with what staff need to judge them. */
  async function pending() {
    const claims = await db('history_claims').where({ status: 'pending' }).orderBy('id');
    if (!claims.length) return [];
    const profiles = buildProfiles(await league.publicLeague({ links: false }));
    const links = Object.fromEntries((await db('account_links')).map((l) => [String(l.roblox_user_id), String(l.discord_user_id)]));
    const { number: season } = await league.currentSeason();
    const roster = await db('roster').where({ season }).whereNull('left_at');
    const teams = await db('teams').where({ active: true }).whereNotNull('owner_roblox_id');
    return claims.map((c) => {
      const p = profiles.find({ name: c.old_name });
      const spot = roster.find((r) => (c.old_id && String(r.roblox_user_id) === c.old_id) || key(r.player_name) === key(c.old_name));
      return {
        ...c,
        seasons: p?.career.seasons ?? 0,
        points: p?.career.pts ?? 0,
        saves: p?.career.sv ?? 0,
        awards: p?.awards.length ?? 0,
        bothSaid: !!c.confirmed,
        sameDiscord: !!(c.old_id && links[c.old_id] && links[c.old_id] === links[c.roblox_user_id]),
        onTeam: spot?.team ?? null,
        owns: teams.find((t) => c.old_id && String(t.owner_roblox_id) === c.old_id)?.name ?? null,
        rivals: claims.filter((x) => x.id !== c.id && key(x.old_name) === key(c.old_name)).map((x) => x.player_name),
      };
    });
  }

  async function decide(player, status, by, oldName = null) {
    const all = await db('history_claims').where({ status: 'pending' }).whereRaw('lower(player_name) = ?', [key(player)]).orderBy('id');
    const fits = oldName ? all.filter((c) => [c.old_name, c.typed_name].some((n) => key(n) === key(oldName))) : all;
    if (fits.length > 1) throw new LeagueError('bad_request', `${player} named more than one old account: ${fits.map((c) => c.old_name).join(', ')}. Say which one with old-name.`);
    const row = fits[0];
    if (!row && all.length) throw new LeagueError('no_player', `${player} has no open request for ${oldName}.`);
    if (!row) throw new LeagueError('no_player', `${player} has no open request.`);
    if (status === 'approved') {
      const clash = (await approved()).find((l) => key(l.old_name) === key(row.old_name));
      if (clash) throw new LeagueError('duplicate', `${row.old_name}'s history already counts for ${clash.player_name}. Undo that first.`);
    }
    await finish(row, status, by);
    return row;
  }

  /** Take an approved link away. The old account's history stands on its own again. */
  async function undo(oldName, by) {
    const row = (await approved()).find((l) => [l.old_name, l.typed_name].some((n) => key(n) === key(oldName)));
    if (!row) throw new LeagueError('no_player', `No approved request for ${oldName}.`);
    await finish(row, 'undone', by);
    return row;
  }

  async function finish(row, status, by) {
    await db.transaction(async (trx) => {
      await trx('history_claims').where({ id: row.id }).update({ status, decided_by: by, decided_at: now() });
      await trx('audit_log').insert({ action: `history_${status}`, actor: by, details: JSON.stringify({ player: row.player_name, id: row.roblox_user_id, old: row.old_name }), created_at: now() });
    });
  }

  return { view, claim, fromSignup, withdraw, pending, approved, approve: (p, by, old) => decide(p, 'approved', by, old), decline: (p, by, old) => decide(p, 'declined', by, old), undo };
}
