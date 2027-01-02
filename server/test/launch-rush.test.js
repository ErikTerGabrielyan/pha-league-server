// Opening night: many linked players, and staff typing the season's name their own way.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';

let db, league, hub, signups;
beforeEach(async () => {
  db = await freshDb();
  await db('seasons').insert({ number: 0, name: 'Test Season', is_current: true, team_star_cap: 25 });
  league = createLeague(db);
  const linking = createLinking(db);
  const office = createOffice(db, league, linking);
  signups = createSignups({ db, settings: createSettings(db) });
  hub = createHub({ db, league, office, linking, signups });
});
afterEach(() => db.destroy());

const link = (i) => db('account_links').insert({ roblox_user_id: String(5000 + i), roblox_username: `Player_${i}`, discord_user_id: `9000000000000${5000 + i}`, discord_username: 'x', link_type: 'main', linked_at: 1 });
const sign = (i) => signups.add({ user: String(5000 + i), name: `Player_${i}`, position: 'Offense', experience: 'New' });

test('the hub asks the database no more with 60 free agents than with 2, and shows the same stars', async () => {
  for (let i = 0; i < 2; i++) await link(i);
  let asked = 0;
  db.on('query', () => asked++);
  const count = async () => { asked = 0; const v = await hub.view('5000'); return [asked, v]; };
  const [few] = await count();
  for (let i = 2; i < 60; i++) await link(i);
  await db('ratings').insert({ season: 0, player_key: 'player_7', player_name: 'Player_7', stars: 3.5, rated_by: 'x', rated_at: 1 });
  const old = { season: 0, team: 'AAA', left_at: 9 };
  await db('roster').insert([{ ...old, player_key: 'player_7', player_name: 'Player_7', stars: 1, role: 'P', joined_at: 1 }, { ...old, player_key: 'player_8', player_name: 'Player_8', stars: 2, role: 'P', joined_at: 1 }, { ...old, player_key: 'player_8', player_name: 'Player_8', stars: 4, role: 'P', joined_at: 2 }]);
  const [many, view] = await count();
  assert.equal(view.freeAgents.length, 60);
  assert.ok(many <= few + 3, `${few} lookups grew to ${many}`);
  for (const fa of view.freeAgents) assert.equal(fa.stars, await league.lastStars(0, fa.name), fa.name);
  assert.equal(view.freeAgents.find((f) => f.name === 'Player_8').stars, 4);
});

test('signups opened before the season starts are still there after /new-season, however its name is typed', async () => {
  await signups.setOpen(true);
  await link(1);
  await sign(1);
  await league.startSeason({ name: 'Season 1', clearOwners: true });
  assert.equal((await signups.setOpen(true, ' season  1 ')).season, 'Season 1');
  const v = await hub.view('5001');
  assert.equal(v.season.name, 'Season 1');
  assert.equal(v.signup.mine.position, 'Offense');
  assert.equal(v.signup.count, 1);
  assert.equal((await signups.setOpen(true, 'Season 2')).season, 'Season 2');
  assert.equal((await signups.setOpen(true, 'SEASON 1')).season, 'Season 1');
});
