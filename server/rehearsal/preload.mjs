// Loaded before the league server (node --import). Points discord.js at the stand-in Discord, refuses every other web
// request, and lets the rehearsal move the clock. Nothing here can reach the real Discord or the real league.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
const require = createRequire(new URL('../src/index.js', import.meta.url));
const { DefaultRestOptions } = require('@discordjs/rest');
DefaultRestOptions.api = `${process.env.REHEARSAL_DISCORD}/api`;
DefaultRestOptions.cdn = `${process.env.REHEARSAL_DISCORD}/cdn`;
if (/RAILWAY|postgres/i.test(process.env.DATABASE_URL ?? '')) throw new Error('rehearsal: never with a real database');

const RealDate = Date;
let offset = Number(process.env.REHEARSAL_OFFSET || 0);
globalThis.Date = class Date extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(RealDate.now() + offset); }
  static now() { return RealDate.now() + offset; }
};
const every = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...a) => every(fn, ms >= 60_000 ? 700 : ms, ...a); // minute timers, sped up

const blocked = (to) => fs.appendFileSync(process.env.REHEARSAL_BLOCKED, `${to}\n`);
const local = (h) => !h || ['127.0.0.1', 'localhost', '::1'].includes(h);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) { // the last word: no socket leaves this computer
  const o = Array.isArray(a[0]) ? a[0][0] : a[0];
  const host = typeof o === 'object' ? o.host : typeof a[1] === 'string' ? a[1] : null;
  if (!(typeof o === 'object' && o.path) && !local(host)) { blocked(host); process.nextTick(() => this.destroy(new Error(`rehearsal: no web (${host})`))); return this; }
  return connect.apply(this, a);
};
http.createServer((req, res) => { offset = Number(new URL(req.url, 'http://x').searchParams.get('offset') ?? offset); res.end(String(offset)); }).listen(Number(process.env.REHEARSAL_CLOCK), '127.0.0.1');
