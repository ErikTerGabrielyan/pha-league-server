// Node 22: run with NODE_USE_ENV_PROXY=1 if outbound traffic goes through an HTTP proxy.
// Look up Roblox full-body avatar renders for a list of usernames.
// Uses Roblox's public, no-login APIs:
//   users.roblox.com       username -> user id (also matches past usernames)
//   thumbnails.roblox.com  user id  -> transparent PNG render on tr.rbxcdn.com
// Returns { lowercaseUsername: { id, name, imageUrl | null, state } }.
// state is "Completed" when an image exists; "Blocked" (moderated outfit) or a
// missing user returns imageUrl null, and the templates fall back to the placeholder.

async function fetchAvatars(usernames, { size = "720x720" } = {}) {
  const uniq = [...new Set(usernames.filter(Boolean))];
  const out = {};
  if (!uniq.length) return out;
  const res = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ usernames: uniq, excludeBannedUsers: false }),
  });
  if (!res.ok) throw new Error(`users.roblox.com ${res.status}`);
  const users = (await res.json()).data || [];
  const ids = users.map((u) => u.id);
  const thumbs = {};
  for (let i = 0; i < ids.length; i += 100) {
    const q = ids.slice(i, i + 100).join(",");
    const t = await fetch(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${q}&size=${size}&format=Png&isCircular=false`);
    if (!t.ok) throw new Error(`thumbnails.roblox.com ${t.status}`);
    for (const d of (await t.json()).data || []) thumbs[d.targetId] = d;
  }
  for (const u of users) {
    const th = thumbs[u.id] || {};
    out[(u.requestedUsername || u.name).toLowerCase()] = {
      id: u.id, name: u.name,
      state: th.state || "Missing",
      imageUrl: th.state === "Completed" ? th.imageUrl : null,
    };
  }
  return out;
}

// Fill avatarUrl on a game JSON (potg) or week JSON (cards) where it is missing.
async function withAvatars(data) {
  const names = [];
  if (data.potg) names.push(data.potg.name);
  for (const c of data.cards || []) names.push(c.robloxName || c.name);
  if (data.potg?.robloxName) names.push(data.potg.robloxName);
  for (const who of [data.player, data.owner]) if (who?.name && !who.avatarUrl) names.push(who.name);
  const av = await fetchAvatars(names);
  // Download each render and inline it, so the renderer needs no network of its own.
  const inline = async (n) => {
    const url = av[(n || "").toLowerCase()]?.imageUrl;
    if (!url) return undefined;
    const r = await fetch(url);
    if (!r.ok) return undefined;
    return "data:image/png;base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
  };
  if (data.potg && !data.potg.avatarUrl) data.potg.avatarUrl = await inline(data.potg.robloxName || data.potg.name);
  for (const c of data.cards || []) if (!c.avatarUrl) c.avatarUrl = await inline(c.robloxName || c.name);
  for (const who of [data.player, data.owner]) if (who?.name && !who.avatarUrl) who.avatarUrl = await inline(who.name);
  return data;
}

module.exports = { fetchAvatars, withAvatars };
