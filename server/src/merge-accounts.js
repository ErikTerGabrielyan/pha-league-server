// Counts an old Roblox account's history toward a player's new one, in the finished league feed only.
// The archive, games and stat lines are never rewritten, so taking a link away puts everything back.
const key = (s) => String(s ?? '').trim().toLowerCase();

/** Any name an account has used -> the one it's listed under. */
export function nameResolver(aka = {}) {
  const map = new Map();
  for (const [display, olds] of Object.entries(aka)) {
    map.set(key(display), display);
    for (const o of olds ?? []) map.set(key(o), display);
  }
  return (name) => map.get(key(name)) ?? String(name).trim();
}

/** The name this account is listed under: by Roblox ID if the league knows it, otherwise by name. */
export function listedAs(feed, id, name) {
  const byId = Object.values(feed.avatars ?? {}).find((a) => a?.id && String(a.id) === String(id));
  return nameResolver(feed.aka)(byId?.name ?? name);
}

/** links: [{ roblox_user_id, player_name, old_name }], oldest approval first. Changes and returns the feed. */
export function mergeAccounts(feed, links = []) {
  for (const l of links) {
    const to = listedAs(feed, l.roblox_user_id, l.player_name);
    const from = nameResolver(feed.aka)(l.old_name);
    if (key(to) !== key(from)) mergeOne(feed, from, to, l);
  }
  return feed;
}

function mergeOne(feed, from, to, { roblox_user_id: id, player_name: current }) {
  const is = (n) => key(n) === key(from);
  const swap = (n) => (is(n) ? to : n);
  const swapIn = (rows, field) => { for (const r of rows ?? []) if (is(r[field])) r[field] = to; };
  const lists = (o) => Object.values(o ?? {});

  feed.aka = { ...(feed.aka ?? {}) };
  const names = [...(feed.aka[to] ?? []), from, ...(feed.aka[from] ?? [])].filter((n) => key(n) !== key(to));
  delete feed.aka[from];
  feed.aka[to] = [...new Map(names.map((n) => [key(n), n])).values()];

  const players = feed.players ?? [];
  const old = players.find((p) => is(p.name));
  if (old) {
    let mine = players.find((p) => key(p.name) === key(to));
    if (!mine) players.push((mine = { name: to, f: [], gk: [] }));
    for (const part of ['f', 'gk']) mine[part] = addRows(mine[part] ?? [], (old[part] ?? []).map((r) => ({ ...r, as: r.as ?? from })));
    feed.players = players.filter((p) => p !== old);
  }

  for (const rows of lists(feed.awards)) swapIn(rows, 'player');
  for (const rows of lists(feed.draft)) swapIn(rows, 'player');
  for (const rows of lists(feed.records)) if (Array.isArray(rows)) swapIn(rows, 'player');
  for (const teams of lists(feed.rosters)) for (const rows of lists(teams)) swapIn(rows, 'name');
  swapIn(feed.champions, 'mvp');
  swapIn(feed.champions, 'coMvp');
  swapIn(feed.champions, 'owner');
  swapIn(feed.transactions, 'player');
  swapIn(feed.hof, 'player');
  const seen = new Set();
  if (feed.hof) feed.hof = feed.hof.filter((h) => !(key(h.player) === key(to) && seen.size === seen.add(key(h.player)).size));
  const once = (list) => [...new Set(list.map(swap))];
  for (const [s, list] of Object.entries(feed.champRosters ?? {})) feed.champRosters[s] = once(list);
  for (const sides of lists(feed.allstars)) for (const side of sides) if (side.players) side.players = once(side.players);

  // Their picture and ID are the new account's now.
  feed.avatars = { ...(feed.avatars ?? {}) };
  delete feed.avatars[key(from)];
  if (!feed.avatars[key(to)]?.id) feed.avatars[key(to)] = { ...feed.avatars[key(to)], id: Number(id), name: current };
  if (feed.robloxNow) delete feed.robloxNow[from];
}

/** Add season rows together, so a season played on both accounts for one team stays one row. */
function addRows(mine, theirs) {
  const out = mine.map((r) => ({ ...r }));
  for (const r of theirs) {
    const same = out.find((x) => x.s === r.s && x.t === r.t);
    if (!same) out.push(r);
    else for (const [k, v] of Object.entries(r)) if (typeof v === 'number' && k !== 's') same[k] = Math.round(((same[k] ?? 0) + v) * 10) / 10;
  }
  return out.sort((a, b) => a.s - b.s);
}
