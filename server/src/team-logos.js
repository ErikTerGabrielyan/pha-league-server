// Team logos an owner picks: one of the designs made for the team, or their own picture. League staff look at every one
// before it shows anywhere (the request is a normal "brand" offer, see office.js).
//
// Designs are files in media/assets/logo-designs, listed in designs.json: { "TOR": [{ "key": "1", "name": "Hat", "file": "TOR/1.png" }] }.
// A picture that was asked for is copied into team_logos, so later changes to the designs never change a team's logo.
//
// Discord graphics use that copy. The hub, the draft hall and the website show Roblox's copy, so an approved logo also has
// to be on Roblox, which checks it too: by itself when ROBLOX_ASSETS_KEY and ROBLOX_ASSETS_CREATOR are set, else by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { config } from './config.js';
import { LeagueError } from './league.js';

const require = createRequire(import.meta.url);
const DESIGNS = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'media', 'assets', 'logo-designs');
const DAY = 24 * 3600_000;
export const MAX_BYTES = 4 * 1024 * 1024;
export const MIN_SIDE = 128;
export const MAX_SIDE = 4096;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** What a file really is, whatever its name says. */
export function typeOf(b) {
  if (b.subarray(0, 8).equals(PNG)) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function createTeamLogos({ db, league, office, settings, renderer = null, designsDir = DESIGNS, fetchImpl = fetch, now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), key = process.env.ROBLOX_ASSETS_KEY || '', creator = process.env.ROBLOX_ASSETS_CREATOR || '', logger = console }) {
  const [, kind, creatorId] = String(creator).trim().match(/^(user|group):(\d+)$/i) ?? [];
  const canUpload = Boolean(key && creatorId);

  async function draw(template, data, opts) {
    const file = path.join(os.tmpdir(), `logo-${crypto.randomUUID()}.png`);
    try {
      await (renderer ?? require('../media/render.js')).render(template, data, file, { avatars: false, timeout: 8000, ...opts });
      return fs.readFileSync(file);
    } finally {
      fs.rmSync(file, { force: true });
    }
  }

  // ---- the designs made for each team
  function designs(team) {
    try {
      const list = JSON.parse(fs.readFileSync(path.join(designsDir, 'designs.json'), 'utf8'))[team] ?? [];
      return list.filter((d) => fs.existsSync(path.join(designsDir, d.file))).slice(0, 25).map((d) => ({ key: String(d.key), name: String(d.name).slice(0, 80), file: path.join(designsDir, d.file) }));
    } catch (err) {
      if (err.code !== 'ENOENT') logger.warn(`[logos] designs.json: ${err.message}`);
      return [];
    }
  }
  function design(team, k) {
    const d = designs(team).find((x) => x.key === String(k));
    if (!d) throw new LeagueError('bad_request', 'That design is gone. Run /gm logo again to see the ones there are.');
    return { ...d, image: fs.readFileSync(d.file) };
  }
  /** Every design for a team on one numbered sheet. */
  const sheet = (team) => draw('logo-sheet', { logos: designs(team).map((d, i) => ({ n: i + 1, name: d.name, src: `data:image/png;base64,${fs.readFileSync(d.file).toString('base64')}` })) }, { scale: 1 });

  /** Where picks wait for staff. */
  const staffChannel = async () => (await settings.teamLogos()).channel || config.staffChannelId;

  // ---- pictures
  const save = async (row) => {
    const [id] = await db('team_logos').insert({ created_at: now(), ...row }).returning('id');
    return Number(typeof id === 'object' ? id.id : id);
  };
  const picture = async (id) => (id ? (await db('team_logos').where({ id: Number(id) }).first()) ?? null : null);

  /** Forget pictures no team wears and no request needs: turned down, taken back, run out, or never sent. */
  async function tidy() {
    const keep = new Set((await db('teams').whereNotNull('logo_picture_id').select('logo_picture_id')).map((r) => Number(r.logo_picture_id)));
    for (const o of await db('offers').where({ kind: 'brand', status: 'pending' })) keep.add(Number(JSON.parse(o.payload || '{}').picture));
    for (const r of await db('team_logos').select('id', 'sent', 'created_at')) {
      // One that was just saved may have its request on the way.
      if (!keep.has(Number(r.id)) && Number(r.created_at) < now() - (r.sent ? 60_000 : DAY)) await db('team_logos').where({ id: r.id }).del();
    }
  }

  /** An owner's own picture, drawn again as a plain 512 px PNG, so nothing else in the file is kept. Not sent to staff yet. */
  async function upload({ team, attachment: a, by }) {
    await tidy();
    if (!(a.size <= MAX_BYTES)) throw new LeagueError('bad_image', 'That picture is over 4 MB. Use a smaller one.');
    if (!/^https:\/\/(cdn|media)\.discordapp\.(com|net)\//.test(a.url ?? '')) throw new LeagueError('bad_image', 'Attach the picture to the command.');
    if (!a.width || !a.height) throw new LeagueError('bad_image', 'Use a PNG, JPG or WebP picture.');
    if (Math.min(a.width, a.height) < MIN_SIDE) throw new LeagueError('bad_image', `That picture is too small. Both sides need at least ${MIN_SIDE} pixels, and 512 looks best.`);
    if (Math.max(a.width, a.height) > MAX_SIDE) throw new LeagueError('bad_image', `That picture is too big. Keep both sides under ${MAX_SIDE} pixels.`);
    const res = await fetchImpl(a.url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (!res?.ok) throw new LeagueError('bad_image', "I couldn't download that picture. Try again.");
    const bytes = Buffer.from(await res.arrayBuffer());
    const type = typeOf(bytes);
    if (!type || bytes.length > MAX_BYTES) throw new LeagueError('bad_image', 'Use a PNG, JPG or WebP picture, up to 4 MB.');
    let image;
    try {
      image = await draw('logo-clean', { src: `data:${type};base64,${bytes.toString('base64')}` }, { scale: 1 });
    } catch (err) {
      logger.warn(`[logos] could not draw a picture: ${err.message}`);
      throw new LeagueError('bad_image', "I couldn't open that picture. Save it again as a PNG and try once more.");
    }
    return { id: await save({ team, image, design: null, made_by: by, sent: false }), image };
  }

  /** Sends a picked design, or a picture from upload(), to league staff. */
  async function ask({ team, designKey = null, id = null, actor }) {
    await onlyOwner(team, actor);
    let fresh = null;
    if (designKey !== null) {
      const d = design(team, designKey);
      id = fresh = await save({ team, image: d.image, design: d.name, made_by: String(actor.discordUserId ?? ''), sent: true });
    } else if (!(await db('team_logos').where({ id: Number(id), team, sent: false }).update({ sent: true, created_at: now() }))) {
      throw new LeagueError('bad_image', 'That picture was already sent, or it is too old. Run /gm logo again.');
    }
    try {
      return await office.offerBrand({ team, picture: id, actor });
    } catch (err) {
      if (fresh) await db('team_logos').where({ id }).del();
      else await db('team_logos').where({ id: Number(id) }).update({ sent: false });
      throw err;
    }
  }

  /** Only the owner picks the logo, not the coaches. Staff can for any team. */
  async function onlyOwner(team, actor = {}) {
    if (actor.staff) return;
    if (!(await settings.teamLogos()).open) throw new LeagueError('closed', "Logo picks aren't open yet.");
    const t = await db('teams').where({ code: team }).first();
    if (!actor.robloxUserId || String(t?.owner_roblox_id ?? '') !== String(actor.robloxUserId)) throw new LeagueError('forbidden', "Only the team's owner can pick its logo.");
  }

  // ---- Roblox
  const setRoblox = async (row, id) => {
    await db('team_logos').where({ id: row.id }).update({ roblox_id: id });
    await db('teams').where({ code: row.team, logo_picture_id: row.id }).update({ logo_asset_id: id });
  };
  async function call(url, init = {}) {
    const res = await fetchImpl(url, { ...init, headers: { 'x-api-key': key }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Roblox answered ${res.status}`);
    return res.json();
  }
  const busy = new Map(); // picture ID -> the upload that is running
  /** Put a team's approved logo on Roblox. { done, why }: why is a sentence for staff. */
  async function publish(team) {
    const t = await db('teams').where({ code: team }).first();
    const row = await picture(t?.logo_picture_id);
    if (!row) return { done: false, why: "That team doesn't have a picked logo." };
    if (row.roblox_id) return { done: true, id: row.roblox_id };
    if (!canUpload) return { done: false, why: 'Upload this picture to Roblox, then give me its image ID with /logos roblox.' };
    if (!busy.has(row.id)) busy.set(row.id, send(row).finally(() => busy.delete(row.id)));
    return busy.get(row.id);
  }
  async function send(row) {
    try {
      let op = row.roblox_operation;
      if (!op) {
        const form = new FormData();
        form.append('request', JSON.stringify({ assetType: 'Image', displayName: `${row.team} logo`, description: 'Team logo', creationContext: { creator: { [kind.toLowerCase() === 'group' ? 'groupId' : 'userId']: creatorId } } }));
        form.append('fileContent', new Blob([row.image], { type: 'image/png' }), 'logo.png');
        const made = await call('https://apis.roblox.com/assets/v1/assets', { method: 'POST', body: form });
        op = made.path?.match(/^operations\/([\w-]+)$/)?.[1] ?? made.operationId;
        if (!op) throw new Error('Roblox gave no upload number');
        await db('team_logos').where({ id: row.id }).update({ roblox_operation: op });
      }
      for (let i = 0; i < 10; i++) {
        const r = await call(`https://apis.roblox.com/assets/v1/operations/${op}`);
        if (r.done) {
          const state = String(r.response?.moderationResult?.moderationState ?? '');
          if (/reject/i.test(state)) return { done: false, why: "Roblox's moderation turned this picture down, so it can't show in the Front Office, the draft hall or on the website. Pick another logo." };
          if (!/^\d{5,20}$/.test(String(r.response?.assetId ?? ''))) {
            await db('team_logos').where({ id: row.id }).update({ roblox_operation: null }); // this try failed: the next one starts over
            throw new Error(r.error?.message ?? r.status?.message ?? 'the upload failed');
          }
          await setRoblox(row, String(r.response.assetId));
          return { done: true, id: String(r.response.assetId) };
        }
        await wait(3000);
      }
      return { done: false, why: 'Roblox is still working on it. Run /logos roblox for this team again in a few minutes.' };
    } catch (err) {
      logger.warn(`[logos] upload for ${row.team}: ${err.message}`);
      return { done: false, why: `The upload to Roblox didn't work (${err.message}). Try /logos roblox again, or upload it by hand and give me the image ID.` };
    }
  }

  /** Staff uploaded it by hand. */
  async function linkRoblox(team, image) {
    const t = await league.getTeam(team);
    const row = await picture(t.picture);
    if (!row) throw new LeagueError('bad_request', `${t.name} don't have a picked logo. For a Roblox image on its own, use /team edit.`);
    const { logo_asset_id: id } = await league.teamPatch({ team: t, logo: image });
    await setRoblox(row, id);
    return { team: t, id };
  }

  async function status() {
    const out = [];
    for (const t of await league.listTeams()) {
      const row = await picture(t.picture);
      out.push({ team: t, designs: designs(t.code).length, design: row ? row.design ?? 'their own picture' : null, robloxOnly: !row && !!t.logo, onRoblox: !!row?.roblox_id, image: row && !row.roblox_id ? row.image : null });
    }
    return { ...(await settings.teamLogos()), canUpload, teams: out };
  }

  return { staffChannel, designs, design, sheet, upload, ask, onlyOwner, picture, publish, linkRoblox, status, tidy, canUpload };
}
