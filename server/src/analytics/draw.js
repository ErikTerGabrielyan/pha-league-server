// Draws the analytics pictures (media/templates/analytics-*.html) for Discord. The same picture is only drawn once.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { looksVersion, mediaDir, memoryLimitMb, pickedLogos, pruneCache } from '../media.js';
import { combosCard, mapCard, usageCard } from './pictures.js';

const require = createRequire(import.meta.url);
const NEEDS_MB = 700; // the same floor as the other graphics: Chromium must not push the server out of memory

export function createDrawing({ league, db, render = null }) {
  async function look() {
    const { lookupTeam } = require('../../media/pipeline/from-result.js');
    const teams = {};
    const picked = await pickedLogos(db);
    for (const t of await league.listTeams(db, { all: true })) {
      const { code: _code, ...team } = lookupTeam(t.name, { [t.name.toLowerCase()]: t });
      teams[t.code] = picked[t.code] ? { ...team, logoUrl: picked[t.code] } : team;
    }
    return teams;
  }
  async function stage(season) {
    if (season === 'all') return 'All-time';
    return (await db('seasons').where({ number: season }).first())?.name ?? `Season ${season}`;
  }
  async function draw(template, card) {
    const limit = memoryLimitMb();
    if (!render && limit && limit < NEEDS_MB) return null;
    const used = new Set([card.team, ...(card.rows ?? []).map((r) => r.team)]);
    const data = { ...card, teams: Object.fromEntries(Object.entries(card.teams).filter(([c]) => used.has(c))) };
    const dir = path.join(mediaDir(), 'analytics');
    const file = path.join(dir, `${crypto.createHash('sha1').update(looksVersion() + template + JSON.stringify(data)).digest('hex').slice(0, 20)}.png`);
    if (fs.existsSync(file)) return file;
    pruneCache(dir, 20 * 1024 * 1024); // the numbers change with every game, and so do the pictures
    await (render ?? require('../../media/render.js').render)(template, data, file, { avatars: false });
    return file;
  }
  const with_ = async (season) => ({ stage: await stage(season), teams: await look() });
  return {
    async map(p, kind) {
      const card = mapCard(p, kind, await with_(p.season));
      return card && draw('analytics-map', card);
    },
    async combos(c) {
      const card = combosCard(c, await with_(c.season));
      return card && draw('analytics-table', card);
    },
    async usage(a) {
      const card = usageCard(a, await with_(a.season));
      return card && draw('analytics-table', card);
    },
  };
}
