// A stand-in for Discord: the gateway and the parts of the REST API the bot uses. It keeps every message instead of
// showing it to anyone, and refuses what the real Discord refuses (limits, permissions, role order).
import http from 'node:http';
import { createRequire } from 'node:module';
import { PermissionFlagsBits as P } from 'discord.js';
const { WebSocketServer } = createRequire(createRequire(import.meta.url).resolve('discord.js'))('ws');

const EPOCH = 1420070400000n;
let seq = 0n;
export class FakeDiscord {
  constructor({ guildId, appId = '900000000000000001', clock = () => Date.now() }) {
    Object.assign(this, { guildId, appId, clock, roles: [], channels: new Map(), members: new Map(), messages: new Map(), dms: new Map(), log: [], problems: [], commands: [], waits: new Map(), sockets: new Set(), closedDms: new Set() });
    this.bot = this.user('League Office', { id: appId, bot: true });
    this.role('@everyone', { id: guildId, permissions: P.ViewChannel | P.SendMessages | P.ReadMessageHistory | P.EmbedLinks | P.AttachFiles });
  }
  id() { return String(((BigInt(this.clock()) - EPOCH) << 22n) | (seq++ & 0x3fffffn)); }
  user(username, { id = this.id(), bot = false } = {}) { return { id, username, global_name: username, discriminator: '0', avatar: null, bot, public_flags: 0 }; }
  role(name, { id = this.id(), permissions = 0n, color = 0 } = {}) { const r = { id, name, color, colors: { primary_color: color, secondary_color: null, tertiary_color: null }, hoist: false, position: this.roles.length, permissions: String(permissions), managed: false, mentionable: false, flags: 0 }; this.roles.push(r); return r; }
  channel(name, { id = this.id(), type = 0, hidden = false } = {}) { const c = { id, name, type, guild_id: this.guildId, position: this.channels.size, permission_overwrites: hidden ? [{ id: this.guildId, type: 0, allow: '0', deny: String(P.ViewChannel) }, { id: this.appId, type: 1, allow: String(P.ViewChannel), deny: '0' }] : [], nsfw: false, parent_id: null, topic: null, rate_limit_per_user: 0 }; this.channels.set(id, c); this.messages.set(id, []); return c; }
  member(username, roles = [], o = {}) { const user = this.user(username, o); const m = { user, nick: null, roles: roles.map((r) => this.roleId(r)), joined_at: '2026-12-01T00:00:00.000Z', deaf: false, mute: false, flags: 0 }; this.members.set(user.id, m); return m; }
  roleId(name) { const r = this.roles.find((x) => x.name === name); if (!r) throw new Error(`no role ${name}`); return r.id; }
  rolesOf(id) { return this.members.get(id).roles.map((r) => this.roles.find((x) => x.id === r).name); }
  perms(m) { return m.roles.concat(this.guildId).reduce((a, r) => a | BigInt(this.roles.find((x) => x.id === r).permissions), 0n); }

  async listen() {
    this.http = http.createServer((q, s) => this.rest(q, s).catch((e) => { this.problem(`stand-in crashed on ${q.method} ${q.url}: ${e.stack}`); s.writeHead(500).end('{}'); }));
    this.wss = new WebSocketServer({ server: this.http });
    this.wss.on('connection', (ws) => this.gateway(ws));
    await new Promise((r) => this.http.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${this.http.address().port}`;
    return this.url;
  }
  close() { for (const w of this.sockets) w.terminate(); this.http.closeAllConnections(); this.http.close(); }
  problem(text) { this.problems.push(text); }
  gateway(ws) {
    this.sockets.add(ws); ws.s = 0;
    ws.on('close', () => this.sockets.delete(ws));
    ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 41250 } }));
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.op === 1) ws.send(JSON.stringify({ op: 11 }));
      if (m.op === 2) {
        this.intents = m.d.intents; ws.ready = true;
        this.to(ws, 'READY', { v: 10, user: this.bot, guilds: [{ id: this.guildId, unavailable: true }], session_id: 's', resume_gateway_url: this.url.replace('http', 'ws'), application: { id: this.appId, flags: 0 } });
        this.to(ws, 'GUILD_CREATE', { ...this.guild(), members: [this.members.get(this.appId)], channels: [...this.channels.values()], threads: [], voice_states: [], presences: [], stage_instances: [], guild_scheduled_events: [], soundboard_sounds: [], joined_at: '2026-12-01T00:00:00.000Z', large: false, unavailable: false, member_count: this.members.size });
      }
    });
  }
  to(ws, t, d) { ws.send(JSON.stringify({ op: 0, t, d, s: ++ws.s })); }
  send(t, d) { for (const ws of this.sockets) if (ws.ready) this.to(ws, t, d); }
  guild() { return { id: this.guildId, name: 'FBL rehearsal', icon: null, owner_id: '1', roles: this.roles, emojis: [], stickers: [], features: [], afk_timeout: 300, verification_level: 1, default_message_notifications: 1, explicit_content_filter: 0, mfa_level: 0, system_channel_flags: 0, premium_tier: 0, preferred_locale: 'en-US', nsfw_level: 0, premium_progress_bar_enabled: false }; }

  // ---------------------------------------------------------------- what Discord would refuse
  check(b, files, where) {
    const bad = (t) => { this.problem(`Discord would refuse a message in ${where}: ${t}`); return t; };
    if ((b.content ?? '').length > 2000) return bad('content over 2000');
    if (!b.content && !b.embeds?.length && !files.length && !b.components?.length && !b.poll) return bad('empty message');
    if ((b.embeds ?? []).length > 10) return bad('over 10 embeds');
    let all = 0;
    for (const e of b.embeds ?? []) {
      const sizes = [['title', e.title, 256], ['description', e.description, 4096], ['footer', e.footer?.text, 2048], ['author', e.author?.name, 256], ...(e.fields ?? []).flatMap((f) => [['field name', f.name, 256, 1], ['field value', f.value, 1024, 1]])];
      for (const [n, v, max, need] of sizes) { if ((v ?? '').length > max) return bad(`${n} over ${max}`); if (need && !v) return bad(`${n} empty`); all += (v ?? '').length; }
      if ((e.fields ?? []).length > 25) return bad('over 25 fields');
    }
    if (all > 6000) return bad('embeds over 6000');
    if ((b.components ?? []).length > 5) return bad('over 5 rows');
    const ids = new Set();
    for (const row of b.components ?? []) {
      if (!row.components?.length || row.components.length > 5) return bad('a row needs 1 to 5 buttons');
      for (const c of row.components) {
        if (c.custom_id) { if (c.custom_id.length > 100) return bad('custom_id over 100'); if (ids.has(c.custom_id)) return bad(`custom_id twice: ${c.custom_id}`); ids.add(c.custom_id); }
        if ((c.label ?? '').length > 80) return bad('label over 80');
        if (c.type === 3 && (!c.options.length || c.options.length > 25)) return bad('a menu needs 1 to 25 options');
      }
    }
    return null;
  }
  save(channelId, b, files, author, extra = {}) {
    const m = { id: this.id(), channel_id: channelId, author, content: b.content ?? '', embeds: b.embeds ?? [], components: b.components ?? [], attachments: files.map((f) => ({ id: this.id(), filename: f.name, size: f.bytes.length, url: `${this.url}/cdn/${f.name}`, proxy_url: `${this.url}/cdn/${f.name}` })), timestamp: new Date(this.clock()).toISOString(), edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], pinned: false, type: 0, flags: b.flags ?? 0, ...extra };
    Object.defineProperty(m, 'allowed', { value: b.allowed_mentions, writable: true });
    Object.defineProperty(m, 'files', { value: files, writable: true });
    this.messages.get(channelId).push(m);
    const ch = this.channels.get(channelId);
    const row = { at: this.clock(), where: ch?.type === 1 ? `DM ${ch.to}` : `#${ch?.name}`, message: m };
    this.log.push(row); this.onMessage?.(row);
    return m;
  }
  /** Post as somebody else, such as the results sheet's webhook. */
  post(channelName, b, author = this.user('FBL League Results', { bot: true })) {
    const c = [...this.channels.values()].find((x) => x.name === channelName);
    const m = this.save(c.id, b, [], author);
    this.send('MESSAGE_CREATE', { ...m, guild_id: this.guildId });
    return m;
  }

  async rest(q, s) {
    const chunks = []; for await (const c of q) chunks.push(c);
    const raw = Buffer.concat(chunks); const type = q.headers['content-type'] ?? '';
    let body = {}; const files = [];
    if (type.startsWith('multipart/')) {
      const f = await new Response(raw, { headers: { 'content-type': type } }).formData();
      for (const [k, v] of f) if (k === 'payload_json') body = JSON.parse(v); else files.push({ name: v.name, bytes: Buffer.from(await v.arrayBuffer()) });
    } else if (raw.length) body = JSON.parse(raw);
    const reply = (code, d) => { s.writeHead(code, d === undefined ? {} : { 'content-type': 'application/json' }); s.end(d === undefined ? '' : JSON.stringify(d)); };
    const url = new URL(q.url, this.url); const p = decodeURIComponent(url.pathname).replace(/^\/api(\/v\d+)?/, ''); const at = `${q.method} ${p}`; let m;
    const no = (code, msg, status = 403) => reply(status, { code, message: msg });
    if (at === 'GET /gateway/bot') return reply(200, { url: this.url.replace('http', 'ws'), shards: 1, session_start_limit: { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 } });
    if (q.method === 'PUT' && /^\/applications\/\d+\/guilds\/\d+\/commands$/.test(p)) { this.commands = body; return reply(200, body.map((c) => ({ ...c, id: this.id(), application_id: this.appId, version: '1' }))); }
    if (at === 'GET /users/@me') return reply(200, this.bot);
    if (at === 'POST /users/@me/channels') {
      const to = body.recipient_id; let ch = this.dms.get(to);
      if (!ch) { const u = this.members.get(to)?.user; if (!u) return no(10013, 'Unknown User', 404); ch = { id: this.id(), type: 1, recipients: [u], to: u.username, last_message_id: null }; this.dms.set(to, ch); this.channels.set(ch.id, ch); this.messages.set(ch.id, []); }
      return reply(200, { id: ch.id, type: 1, recipients: ch.recipients, last_message_id: null });
    }
    if ((m = at.match(/^GET \/users\/(\d+)$/))) { const u = this.members.get(m[1])?.user; return u ? reply(200, u) : no(10013, 'Unknown User', 404); }
    if (at === `GET /guilds/${this.guildId}`) return reply(200, this.guild());
    if (at === `GET /guilds/${this.guildId}/roles`) return reply(200, this.roles);
    if (at === `GET /guilds/${this.guildId}/channels`) return reply(200, [...this.channels.values()].filter((c) => c.type !== 1));
    const me = () => this.members.get(this.appId); const top = () => Math.max(...me().roles.map((r) => this.roles.find((x) => x.id === r).position));
    if (at === `POST /guilds/${this.guildId}/roles`) { const r = this.role(body.name, { color: body.color ?? 0 }); this.send('GUILD_ROLE_CREATE', { guild_id: this.guildId, role: r }); return reply(200, r); }
    if ((m = at.match(/^PATCH \/guilds\/\d+\/roles\/(\d+)$/))) { const r = this.roles.find((x) => x.id === m[1]); Object.assign(r, Object.fromEntries(Object.entries(body).filter(([, v]) => v != null))); this.send('GUILD_ROLE_UPDATE', { guild_id: this.guildId, role: r }); return reply(200, r); }
    if ((m = at.match(/^(GET|PATCH) \/guilds\/\d+\/members\/(@me|\d+)$/))) { const x = this.members.get(m[2] === '@me' ? this.appId : m[2]); if (!x) return no(10007, 'Unknown Member', 404); if (m[1] === 'PATCH') { if ('nick' in body) x.nick = body.nick; if (body.roles) x.roles = body.roles; } return reply(200, x); }
    if ((m = at.match(/^(PUT|DELETE) \/guilds\/\d+\/members\/(\d+)\/roles\/(\d+)$/))) {
      const x = this.members.get(m[2]), r = this.roles.find((y) => y.id === m[3]);
      if (!(this.perms(me()) & (P.ManageRoles | P.Administrator)) || r.position >= top()) return no(50013, 'Missing Permissions');
      x.roles = x.roles.filter((y) => y !== r.id); if (m[1] === 'PUT') x.roles.push(r.id);
      return reply(204);
    }
    if ((m = at.match(/^GET \/channels\/(\d+)$/))) { const c = this.channels.get(m[1]); return c ? reply(200, c) : no(10003, 'Unknown Channel', 404); }
    if ((m = at.match(/^POST \/channels\/(\d+)\/messages$/))) {
      const c = this.channels.get(m[1]); if (!c) return no(10003, 'Unknown Channel', 404);
      if (c.type === 1 && this.closedDms.has(c.recipients[0].id)) return no(50007, 'Cannot send messages to this user');
      const why = this.check(body, files, c.name ?? `a DM to ${c.to}`); if (why) return no(50035, why, 400);
      return reply(200, this.save(c.id, body, files, this.bot));
    }
    if ((m = at.match(/^GET \/channels\/(\d+)\/messages$/))) return reply(200, [...this.messages.get(m[1])].reverse().slice(0, Number(url.searchParams.get('limit') ?? 50)));
    if ((m = at.match(/^(GET|PATCH|DELETE) \/channels\/(\d+)\/messages\/(\d+)$/))) {
      const list = this.messages.get(m[2]) ?? [], x = list.find((y) => y.id === m[3]); if (!x) return no(10008, 'Unknown Message', 404);
      if (m[1] === 'DELETE') { list.splice(list.indexOf(x), 1); return reply(204); }
      if (m[1] === 'PATCH') this.edit(x, body, files);
      return reply(200, x);
    }
    if (/^(PUT|DELETE) \/channels\/\d+\/(messages\/)?pins\/\d+$/.test(at)) return reply(204);
    if (/^GET \/channels\/\d+\/(messages\/)?pins$/.test(at)) return reply(200, p.includes('messages/pins') ? { items: [], has_more: false } : []);
    if (/^POST \/channels\/\d+\/typing$/.test(at)) return reply(204);
    if (/^(PUT|DELETE) \/channels\/\d+\/messages\/\d+\/reactions\//.test(at)) return reply(204);
    if ((m = at.match(/^POST \/interactions\/(\d+)\/([^/]+)\/callback$/))) return this.answered(m[2], body, files, reply, no);
    if ((m = at.match(/^(GET|PATCH|DELETE) \/webhooks\/\d+\/([^/]+)\/messages\/(@original|\d+)$/))) {
      const w = this.waits.get(m[2]); if (!w) return no(10015, 'Unknown Webhook', 404);
      if (m[1] === 'PATCH') { const merged = { ...w.message, ...body, files: undefined }; const why = this.check(merged, [...files, ...(w.message.files ?? [])], `the answer to ${w.what}`); if (why) return no(50035, why, 400); this.edit(w.message, body, files); w.settle(); }
      return reply(200, w.message);
    }
    if ((m = at.match(/^POST \/webhooks\/\d+\/([^/]+)$/))) { const w = this.waits.get(m[1]); if (w) { const x = this.private(w, body, files); w.follow.push(x); w.settle(); return reply(200, x); } return no(10015, 'Unknown Webhook', 404); }
    this.problem(`the stand-in doesn't know ${at}`);
    return no(0, '404: Not Found', 404);
  }
  edit(x, b, files = []) { for (const k of ['content', 'embeds', 'components', 'flags']) if (b[k] !== undefined) x[k] = b[k] ?? (k === 'content' ? '' : []); if (files.length) { x.files = files; x.attachments = files.map((f) => ({ id: this.id(), filename: f.name, size: f.bytes.length, url: `${this.url}/cdn/${f.name}`, proxy_url: `${this.url}/cdn/${f.name}` })); } x.edited_timestamp = new Date(this.clock()).toISOString(); }
  private(w, b, files) { const m = { id: this.id(), channel_id: w.channelId, author: this.bot, content: b.content ?? '', embeds: b.embeds ?? [], components: b.components ?? [], attachments: [], timestamp: new Date(this.clock()).toISOString(), edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], pinned: false, type: 0, flags: b.flags ?? 0 }; Object.defineProperty(m, 'files', { value: files, writable: true }); return m; }
  answered(token, b, files, reply, no) {
    const w = this.waits.get(token); if (!w) return no(10062, 'Unknown interaction', 404);
    if (w.acked) { this.problem(`${w.what} was answered twice`); return no(40060, 'Interaction has already been acknowledged.', 400); }
    w.acked = true; w.ackMs = Date.now() - w.started; if (w.ackMs > 2500) this.problem(`${w.what} took ${w.ackMs} ms to answer, Discord allows 3000`);
    if (b.type === 8) { w.choices = b.data.choices; if (w.choices.length > 25 || w.choices.some((c) => !c.name || c.name.length > 100 || String(c.value).length > 100)) this.problem(`${w.what}: bad choices`); w.settle(); return reply(204); }
    if (b.type === 9) { w.modal = b.data; w.settle(); return reply(204); }
    const d = b.data ?? {};
    if (b.type === 4) {
      const why = this.check(d, files, `the answer to ${w.what}`); if (why) return no(50035, why, 400);
      w.message = d.flags & 64 || !this.channels.has(w.channelId) ? this.private(w, d, files) : this.save(w.channelId, d, files, this.bot); w.private = !!(d.flags & 64); w.settle();
    } else if (b.type === 5) { w.private = !!(d.flags & 64); w.message = w.private ? this.private(w, d, files) : this.save(w.channelId, { content: '(thinking)' }, [], this.bot); }
    else if (b.type === 7) { this.edit(w.message, d, files); w.settle(); }
    return reply(200, { interaction: { id: '1', type: 2 }, resource: { type: b.type, message: w.message } });
  }

  // ---------------------------------------------------------------- what people do
  async interact(member, what, type, data, { channelId, message = null, dm = false, patience = 20_000 } = {}) {
    const token = `tok${this.id()}`; let settle; const done = new Promise((r) => (settle = r));
    const w = { what: `${member.user.username}: ${what}`, started: Date.now(), channelId, message, follow: [], settle }; this.waits.set(token, w);
    const ch = this.channels.get(channelId);
    this.send('INTERACTION_CREATE', { id: this.id(), application_id: this.appId, type, token, version: 1, data, channel_id: channelId, channel: ch, locale: 'en-US', entitlements: [], authorizing_integration_owners: {}, context: dm ? 1 : 0, app_permissions: String(this.perms(this.members.get(this.appId))), attachment_size_limit: 10485760, ...(dm ? { user: member.user } : { guild_id: this.guildId, guild_locale: 'en-US', member: { ...member, permissions: String(this.perms(member)) } }), ...(message ? { message } : {}) });
    const t = setTimeout(() => { w.timeout = true; this.problem(`${w.what} never got an answer`); settle(); }, patience);
    await done; clearTimeout(t); await new Promise((r) => setTimeout(r, 40));
    const shown = w.follow.at(-1) ?? w.message;
    return { ...w, text: shown ? textOf(shown) : '', message: shown };
  }
  /** "/gm sign" with { player: 'x' }. Checked against the registered commands, like Discord's own form. */
  form(line, given) {
    const [name, ...subs] = line.replace('/', '').split(' '); const def = this.commands.find((c) => c.name === name); if (!def) throw new Error(`no command /${name}`);
    let level = def; for (const sub of subs) { level = level.options.find((o) => o.name === sub); if (!level) throw new Error(`no ${line}`); }
    const resolved = { users: {}, members: {}, channels: {} };
    const options = Object.entries(given).filter(([, v]) => v !== undefined).map(([k, v]) => {
      const o = (level.options ?? []).find((x) => x.name === k); if (!o) throw new Error(`${line} has no option ${k}`);
      if (o.choices?.length && !o.choices.some((c) => c.value === v)) throw new Error(`${line} ${k}: ${v} isn't a choice`);
      if (o.type === 6) { resolved.users[v.user.id] = v.user; resolved.members[v.user.id] = { ...v, user: undefined, permissions: '0' }; v = v.user.id; }
      if (o.type === 7) { const c = [...this.channels.values()].find((x) => x.name === v); resolved.channels[c.id] = { ...c, permissions: '0' }; v = c.id; }
      if (o.type === 4 && (v < (o.min_value ?? -Infinity) || v > (o.max_value ?? Infinity))) throw new Error(`${line} ${k}: out of range`);
      if (o.type === 3 && v.length > (o.max_length ?? 6000)) throw new Error(`${line} ${k}: too long`);
      return { name: k, type: o.type, value: v };
    });
    for (const o of level.options ?? []) if (o.required && !(o.name in given)) throw new Error(`${line} needs ${o.name}`);
    return { def, data: { id: '1', name, type: 1, resolved, options: subs.reduceRight((inner, sub) => [{ name: sub, type: 1, options: inner }], options) }, subs };
  }
  inChannel(name) { return [...this.channels.values()].find((c) => c.name === name).id; }
  async command(member, line, given = {}, channel = 'bot-commands') {
    const { def, data } = this.form(line, given); const need = BigInt(def.default_member_permissions ?? 0), has = this.perms(member);
    if (need && !(has & P.Administrator) && (has & need) !== need) return { text: `(Discord doesn't show /${def.name} to them)`, hidden: true };
    return this.interact(member, line, 2, data, { channelId: this.inChannel(channel) });
  }
  async typing(member, line, given, field, typed = '') {
    const { data, subs } = this.form(line, {}); let opts = data.options; for (const _ of subs) opts = opts[0].options;
    for (const [k, v] of Object.entries(given)) opts.push({ name: k, type: 3, value: v }); opts.push({ name: field, type: 3, value: typed, focused: true });
    return (await this.interact(member, `${line} (typing ${field})`, 4, data, { channelId: this.inChannel('bot-commands') })).choices;
  }
  async press(member, message, label, values) {
    const c = message.components.flatMap((r) => r.components).find((x) => x.label === label || x.custom_id === label || (values && x.type === 3)); if (!c) throw new Error(`no button "${label}" on: ${textOf(message)}`);
    if (c.disabled) throw new Error(`"${label}" is switched off`);
    const ch = this.channels.get(message.channel_id);
    return this.interact(member, `press ${label}`, 3, { custom_id: c.custom_id, component_type: c.type, ...(values ? { values } : {}) }, { channelId: message.channel_id, message, dm: ch?.type === 1 });
  }
  async submit(member, message, modal, fields) { return this.interact(member, `send ${modal.title}`, 5, { custom_id: modal.custom_id, components: modal.components.map((r) => ({ type: 1, components: r.components.map((c) => ({ type: 4, custom_id: c.custom_id, value: fields[c.custom_id] ?? '' })) })) }, { channelId: message.channel_id, message, dm: this.channels.get(message.channel_id)?.type === 1 }); }
  dm(member) { return this.messages.get(this.dms.get(member.user.id)?.id) ?? []; }
}
/** A message as one readable piece of text. */
export function textOf(m) {
  const e = (m.embeds ?? []).flatMap((x) => [x.author?.name && `[${x.author.name}]`, x.title, x.description, ...(x.fields ?? []).map((f) => `${f.name}: ${f.value}`), x.footer?.text && `(${x.footer.text})`]);
  const b = (m.components ?? []).flatMap((r) => r.components.map((c) => `<${c.label ?? c.placeholder ?? 'menu'}${c.disabled ? ', off' : ''}>`));
  return [m.content, ...e, b.join(' '), (m.files ?? []).map((f) => `{${f.name}, ${Math.round(f.bytes.length / 1024)} KB}`).join(' ')].filter(Boolean).join('\n');
}
