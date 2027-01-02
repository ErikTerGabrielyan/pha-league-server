// Core account-linking logic. Used by both the game API and the Discord bot.
import crypto from 'node:crypto';
import { config } from './config.js';

// 32 characters with no look-alikes (no O/0, no I/1). 32^6 ≈ 1.07 billion codes.
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class LinkError extends Error {
  /** @param {string} code machine-readable reason  @param {string} message player-facing text */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const n = (v) => (v === null || v === undefined ? v : Number(v));

export function normalizeCode(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[\s\-_.]/g, '');
}

function randomCode(length) {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return out;
}

function isRobloxId(v) {
  return typeof v === 'string' && /^[1-9][0-9]{0,19}$/.test(v);
}

function isRobloxUsername(v) {
  return typeof v === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(v);
}

async function audit(db, action, actor, details) {
  await db('audit_log').insert({
    action,
    actor,
    details: JSON.stringify(details),
    created_at: Date.now(),
  });
}

function linkRow(row) {
  if (!row) return null;
  return {
    robloxUserId: row.roblox_user_id,
    robloxUsername: row.roblox_username,
    discordUserId: row.discord_user_id,
    discordUsername: row.discord_username,
    linkType: row.link_type,
    linkedAt: n(row.linked_at),
  };
}

export function createLinking(db, opts = {}) {
  const now = opts.now ?? (() => Date.now());
  const ttlMs = (opts.codeTtlSeconds ?? config.codeTtlSeconds) * 1000;
  const codeLength = opts.codeLength ?? config.codeLength;
  const maxFailed = opts.maxFailedAttempts ?? config.maxFailedAttemptsPerWindow;
  const failWindowMs = (opts.failedAttemptWindowSeconds ?? config.failedAttemptWindowSeconds) * 1000;
  const maxAlts = opts.maxAlts ?? config.maxAltsPerDiscord;

  async function getLinkByRoblox(robloxUserId) {
    return linkRow(await db('account_links').where({ roblox_user_id: String(robloxUserId) }).first());
  }

  async function getLinkByUsername(robloxUsername) {
    const row = await db('account_links').whereRaw('lower(roblox_username) = ?', [String(robloxUsername ?? '').toLowerCase()]).first();
    return linkRow(row);
  }

  async function getLinksByDiscord(discordUserId) {
    const rows = await db('account_links')
      .where({ discord_user_id: String(discordUserId) })
      .orderByRaw("case when link_type = 'main' then 0 else 1 end");
    return rows.map(linkRow);
  }

  /** Statuses for many Roblox users at once (the game polls this for players waiting on a link). */
  async function getStatuses(robloxUserIds) {
    const ids = [...new Set(robloxUserIds.map(String))].filter(isRobloxId).slice(0, 100);
    if (ids.length === 0) return {};
    const rows = await db('account_links').whereIn('roblox_user_id', ids);
    const out = Object.fromEntries(ids.map((id) => [id, { linked: false }]));
    for (const r of rows) {
      out[r.roblox_user_id] = { linked: true, discordUsername: r.discord_username, linkType: r.link_type };
    }
    return out;
  }

  /**
   * Called by the Roblox game server. Returns the existing link, or a code to show the player.
   * Re-asking while a code is still valid returns the same code, so rejoining doesn't spam new ones.
   */
  async function issueCode({ robloxUserId, robloxUsername }) {
    robloxUserId = String(robloxUserId ?? '');
    if (!isRobloxId(robloxUserId)) throw new LinkError('bad_request', 'robloxUserId must be a Roblox user ID.');
    if (!isRobloxUsername(robloxUsername)) throw new LinkError('bad_request', 'robloxUsername is not a valid Roblox username.');

    const existing = await getLinkByRoblox(robloxUserId);
    if (existing) {
      // Keep the stored username fresh in case the player renamed.
      if (existing.robloxUsername !== robloxUsername) {
        await db('account_links').where({ roblox_user_id: robloxUserId }).update({ roblox_username: robloxUsername });
        existing.robloxUsername = robloxUsername;
      }
      return { status: 'linked', link: existing };
    }

    const t = now();
    const active = await db('link_codes')
      .where({ roblox_user_id: robloxUserId })
      .whereNull('used_at')
      .where('expires_at', '>', t + 60_000) // reuse only if more than a minute is left
      .orderBy('expires_at', 'desc')
      .first();
    if (active) {
      return { status: 'code', code: active.code, expiresAt: n(active.expires_at), ttlSeconds: Math.round((n(active.expires_at) - t) / 1000) };
    }

    // Tidy: drop this player's old unused codes and anything long expired.
    await db('link_codes').where({ roblox_user_id: robloxUserId }).whereNull('used_at').del();
    await db('link_codes').where('expires_at', '<', t - 24 * 3600_000).del();

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode(codeLength);
      try {
        await db('link_codes').insert({
          code,
          roblox_user_id: robloxUserId,
          roblox_username: robloxUsername,
          created_at: t,
          expires_at: t + ttlMs,
        });
        await audit(db, 'code_issued', 'game', { robloxUserId, robloxUsername });
        return { status: 'code', code, expiresAt: t + ttlMs, ttlSeconds: Math.round(ttlMs / 1000) };
      } catch (err) {
        // The database puts the whole statement in its error, so keep the code itself out of the logs.
        if (!/unique|duplicate|constraint/i.test(String(err.message))) throw new Error(String(err.message).replaceAll(code, '*'.repeat(codeLength)));
      }
    }
    throw new LinkError('server_error', 'Could not create a link code. Try again.');
  }

  async function recentFailures(discordUserId) {
    const row = await db('link_attempts')
      .where({ discord_user_id: discordUserId, success: false })
      .where('attempted_at', '>', now() - failWindowMs)
      .count({ c: '*' })
      .first();
    return Number(row?.c ?? 0);
  }

  async function recordAttempt(discordUserId, success) {
    await db('link_attempts').insert({ discord_user_id: discordUserId, success, attempted_at: now() });
  }

  // One try at a time per Discord user, so a burst of guesses sent together can't all pass the limit check at once.
  const queue = new Map();
  function inTurn(discordUserId, work) {
    const run = (queue.get(discordUserId) ?? Promise.resolve()).then(work);
    const tail = run.catch(() => {}).then(() => {
      if (queue.get(discordUserId) === tail) queue.delete(discordUserId);
    });
    queue.set(discordUserId, tail);
    return run;
  }

  /** The live code's row, or a player-facing error. Wrong codes count toward the limit. */
  async function findCode(discordUserId, code) {
    if (!/^[0-9]{5,25}$/.test(discordUserId)) throw new LinkError('bad_request', 'Invalid Discord user.');

    if ((await recentFailures(discordUserId)) >= maxFailed) {
      throw new LinkError('rate_limited', `Too many wrong codes. Wait ${Math.round(failWindowMs / 60000)} minutes and try again.`);
    }

    const clean = normalizeCode(code);
    const fail = async (reason, message) => {
      await recordAttempt(discordUserId, false);
      throw new LinkError(reason, message);
    };

    if (clean.length !== codeLength) {
      return fail('invalid_code', `Link codes are ${codeLength} characters. Check the code shown in game.`);
    }

    const row = await db('link_codes').where({ code: clean }).first();
    if (!row || row.used_at !== null && row.used_at !== undefined) {
      return fail('invalid_code', "That code doesn't exist or was already used. Get a fresh one in game.");
    }
    if (n(row.expires_at) <= now()) {
      return fail('expired_code', 'That code has expired. Get a fresh one in game.');
    }
    return row;
  }

  /** What this Roblox account would be to this Discord user: 'main' or 'alt', or an error when it can't be linked. */
  async function linkTypeFor(trx, row, discordUserId) {
    const already = await trx('account_links').where({ roblox_user_id: row.roblox_user_id }).first();
    if (already) {
      if (already.discord_user_id === discordUserId) return { already };
      throw new LinkError('roblox_taken', 'That Roblox account is already linked to a different Discord account. Ask staff to unlink it first.');
    }
    const mine = await trx('account_links').where({ discord_user_id: discordUserId });
    const main = mine.find((r) => r.link_type === 'main');
    if (!main) return { linkType: 'main', main };
    if (mine.filter((r) => r.link_type === 'alt').length >= maxAlts) {
      throw new LinkError(
        'discord_full',
        maxAlts === 0
          ? 'Your Discord is already linked to a Roblox account.'
          : `Your Discord already has a main and ${maxAlts === 1 ? 'an alt' : `${maxAlts} alts`} linked. Ask staff to unlink one first.`
      );
    }
    return { linkType: 'alt', main };
  }

  /** Called when someone runs /link CODE: whose code is it? Links nothing, so they can check the account first. */
  const checkCode = ({ discordUserId, code }) =>
    inTurn(String(discordUserId ?? ''), async () => {
      const row = await findCode(String(discordUserId ?? ''), code);
      const { already, linkType } = await linkTypeFor(db, row, String(discordUserId));
      return { code: row.code, robloxUserId: row.roblox_user_id, robloxUsername: row.roblox_username, linkType: linkType ?? already.link_type };
    });

  /** Called once they say the account is theirs. Everything is checked again. */
  const redeemCode = (args) => inTurn(String(args.discordUserId ?? ''), () => redeem(args));

  async function redeem({ discordUserId, discordUsername, code }) {
    discordUserId = String(discordUserId ?? '');
    const row = await findCode(discordUserId, code);
    const clean = row.code;

    const result = await db.transaction(async (trx) => {
      // Claim the code atomically so two people can't use it at the same moment.
      const claimed = await trx('link_codes')
        .where({ code: clean })
        .whereNull('used_at')
        .update({ used_at: now(), used_by_discord_id: discordUserId });
      if (claimed !== 1) throw new LinkError('invalid_code', 'That code was just used. Get a fresh one in game.');

      const { already, linkType, main } = await linkTypeFor(trx, row, discordUserId);
      if (already) return { alreadyLinked: true, link: linkRow(already) };
      await trx('link_codes').where({ roblox_user_id: row.roblox_user_id }).whereNull('used_at').del(); // no spare codes left behind

      const link = {
        roblox_user_id: row.roblox_user_id,
        roblox_username: row.roblox_username,
        discord_user_id: discordUserId,
        discord_username: discordUsername ? String(discordUsername).slice(0, 64) : null,
        link_type: linkType,
        linked_at: now(),
      };
      await trx('account_links').insert(link);

      // Register the player in the league table too (alts point at the main for stat credit).
      const existingPlayer = await trx('players').where({ roblox_user_id: row.roblox_user_id }).first();
      if (!existingPlayer) {
        await trx('players').insert({
          roblox_user_id: row.roblox_user_id,
          roblox_username: row.roblox_username,
          main_roblox_user_id: linkType === 'alt' ? main.roblox_user_id : null,
          registered_at: now(),
        });
      } else if (linkType === 'alt') {
        await trx('players').where({ roblox_user_id: row.roblox_user_id }).update({ main_roblox_user_id: main.roblox_user_id });
      }

      await trx('audit_log').insert({
        action: 'linked',
        actor: `discord:${discordUserId}`,
        details: JSON.stringify({ robloxUserId: row.roblox_user_id, robloxUsername: row.roblox_username, linkType }),
        created_at: now(),
      });
      return { alreadyLinked: false, link: linkRow(link) };
    }).catch(async (err) => {
      if (err instanceof LinkError) await recordAttempt(discordUserId, false);
      throw err;
    });

    await recordAttempt(discordUserId, true);
    return result;
  }

  /** Staff-only. Remove a link by Roblox user ID. */
  async function unlink({ robloxUserId, actor }) {
    const existing = await getLinkByRoblox(robloxUserId);
    if (!existing) throw new LinkError('not_linked', 'That Roblox account is not linked.');
    await db.transaction(async (trx) => {
      await trx('account_links').where({ roblox_user_id: existing.robloxUserId }).del();
      if (existing.linkType === 'main') {
        // Promote the alt (if any) so the Discord account still has a main.
        const alt = await trx('account_links').where({ discord_user_id: existing.discordUserId, link_type: 'alt' }).first();
        if (alt) {
          await trx('account_links').where({ roblox_user_id: alt.roblox_user_id }).update({ link_type: 'main' });
          await trx('players').where({ roblox_user_id: alt.roblox_user_id }).update({ main_roblox_user_id: null });
        }
      }
      await trx('audit_log').insert({
        action: 'unlinked',
        actor: actor ?? 'admin',
        details: JSON.stringify(existing),
        created_at: now(),
      });
    });
    return existing;
  }

  return { issueCode, checkCode, redeemCode, unlink, getLinkByRoblox, getLinkByUsername, getLinksByDiscord, getStatuses };
}
