// Turns a team's Roblox image ID into a picture address the website can show (browsers can't ask Roblox themselves).
// Roblox being slow or down never holds up a feed for more than a moment, and the team just has no logoUrl.
const FRESH_MS = 6 * 3600_000;
const RETRY_MS = 5 * 60_000; // image still in review, or the lookup failed

export function createLogos({ fetchImpl = fetch, now = () => Date.now(), timeoutMs = 2500, logger = console } = {}) {
  const known = new Map(); // image ID -> { url, until }
  let running = null;

  async function lookUp(ids) {
    const next = new Map(ids.map((id) => [id, { url: known.get(id)?.url ?? null, until: now() + RETRY_MS }]));
    try {
      const r = await fetchImpl(`https://thumbnails.roblox.com/v1/assets?assetIds=${ids.join(',')}&size=420x420&format=Png&isCircular=false`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`thumbnails ${r.status}`);
      for (const d of (await r.json()).data ?? []) {
        const ok = d.state === 'Completed' && /^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//.test(d.imageUrl ?? '');
        if (next.has(String(d.targetId))) next.set(String(d.targetId), ok ? { url: d.imageUrl, until: now() + FRESH_MS } : { url: null, until: now() + RETRY_MS });
      }
    } catch (err) {
      logger.warn?.(`[logos] ${err.message}`);
    }
    for (const [id, v] of next) known.set(id, v);
  }

  /** Adds logoUrl to every team in a feed that has a logo Roblox can show. */
  return async function addLogoUrls(feed) {
    const teams = Object.values(feed.teams ?? {}).filter((t) => t.logo);
    const due = () => [...new Set(teams.map((t) => String(t.logo)))].filter((id) => !(known.get(id)?.until > now())).slice(0, 100);
    if (running) await running;
    if (due().length) await (running ??= lookUp(due()).finally(() => (running = null)));
    for (const t of teams) if (known.get(String(t.logo))?.url) t.logoUrl = known.get(String(t.logo)).url;
    return feed;
  };
}
