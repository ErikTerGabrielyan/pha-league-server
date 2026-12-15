// Turns Roblox usernames (current or old) into user IDs, so a player who renames keeps one stat line.
// Uses POST users.roblox.com/v1/usernames/users, which also resolves names an account used before.
// Answers are cached in the roblox_names table; names Roblox doesn't know are retried after a day.

const DAY = 24 * 60 * 60 * 1000;

export function createNameResolver(db, { fetchImpl = globalThis.fetch, now = () => Date.now(), timeoutMs = 5000 } = {}) {
  /** names -> Map(lowercase name -> { id, name } | null) */
  return async function resolveNames(names) {
    const keys = [...new Set(names.filter(Boolean).map((n) => String(n).trim()).filter((n) => n.length >= 3 && n.length <= 20))];
    const out = new Map();
    if (keys.length === 0) return out;
    const cached = await db('roblox_names').whereIn('name_key', keys.map((k) => k.toLowerCase()));
    const fresh = new Map(cached.map((r) => [r.name_key, r]));
    const ask = [];
    for (const k of keys) {
      const row = fresh.get(k.toLowerCase());
      if (row && (row.user_id || now() - Number(row.checked_at) < DAY)) {
        out.set(k.toLowerCase(), row.user_id ? { id: String(row.user_id), name: row.current_name } : null);
      } else ask.push(k);
    }
    for (let i = 0; i < ask.length && fetchImpl; i += 100) {
      const batch = ask.slice(i, i + 100);
      let data = null;
      try {
        const res = await fetchImpl('https://users.roblox.com/v1/usernames/users', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ usernames: batch, excludeBannedUsers: false }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) data = (await res.json())?.data ?? [];
      } catch {
        data = null; // offline or rate limited: try again next time
      }
      if (!data) continue;
      const found = new Map(data.map((d) => [String(d.requestedUsername).toLowerCase(), d]));
      for (const k of batch) {
        const d = found.get(k.toLowerCase());
        const row = { name_key: k.toLowerCase(), user_id: d ? String(d.id) : null, current_name: d?.name ?? null, checked_at: now() };
        await db('roblox_names').insert(row).onConflict('name_key').merge();
        out.set(k.toLowerCase(), d ? { id: String(d.id), name: d.name } : null);
      }
    }
    return out;
  };
}
