// The Season 1 forms: old usernames on a player signup, and applications to own a team.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createDraft } from '../src/draft.js';
import { createHistory } from '../src/history.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';
import { handleSignups } from '../src/bot/signup-commands.js';
import { config } from '../src/config.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const code = (c) => (e) => e.code === c;
const ME = '930001', OTHER = '930002';
let db, league, hub, history, signups, settings, draft;

before(async () => {
  db = await freshDb();
  await db('history_claims').del();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db, { resolveNames: null });
  const linking = createLinking(db), office = createOffice(db, league, linking);
  history = createHistory({ db, league });
  settings = createSettings(db);
  signups = createSignups({ db, settings });
  hub = createHub({ db, league, office, linking, history, signups });
  draft = createDraft({ db, league, office, settings, signups });
  for (const [id, name] of [[ME, 'Fresh_Start'], [OTHER, 'Second_One']]) await db('account_links').insert({ roblox_user_id: id, roblox_username: name, discord_user_id: `d${id}`, link_type: 'main', linked_at: 1 });
});
after(() => db.destroy());

const join = (more = {}, user = ME, name = 'Fresh_Start') => hub.act({ user, action: 'signup', name, position: 'Fielder', experience: 'Veteran', ...more });
const apply = (more = {}, user = ME, name = 'Fresh_Start') => hub.act({ user, action: 'owner_apply', name, picks: ['TOR', 'KYO', 'PHI'], owned: 'Both', where: 'Some other league', why: 'I show up *every* week', roster: 'bobe_rt', ...more });
const mine = async (id = ME) => (await hub.view(id)).signup;
const open = async () => (await db('history_claims').where({ status: 'pending' }).orderBy('id')).map((c) => c.typed_name);
async function staff(sub, player = null, isStaff = true) {
  let said;
  await handleSignups({
    user: { id: '7' }, member: { permissions: { has: () => false }, roles: { cache: isStaff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getSubcommand: () => sub, getString: () => player, }, reply: async (m) => (said = m),
  }, { signups, settings, league, db });
  return said;
}

test('old usernames with history go to staff, and stay in step with the form', async () => {
  await settings.set('signups', { season: 'Season 1', open: true });
  await assert.rejects(join({ oldNames: ['a', 'b'] }), code('bad_player'));
  await assert.rejects(join({ oldNames: 'Optibloxxer' }), code('bad_request'));
  await assert.rejects(join({ oldNames: ['aaa', 'bbb', 'ccc', 'ddd', 'eee', 'fff'] }), /up to 5/);
  assert.equal((await mine()).mine, null);

  // One has no history, one is the same name again, one is this account's own.
  const said = await join({ oldNames: ['@Optibloxxer', 'optibloxxer', 'Myssice', 'Nobody_Like_It', 'fresh_START'] });
  assert.match(said, /signed up for Season 1\. League staff will check that .*optibloxxer and Myssice were you/i);
  assert.equal((await mine()).mine.oldNames.length, 3);
  assert.equal((await open()).length, 2);

  // The older hub sends no oldNames: nothing changes, and nothing is asked twice.
  assert.equal(await join({ position: 'Offense' }), 'Your signup is updated.');
  assert.equal((await mine()).mine.oldNames.length, 3);
  assert.equal((await open()).length, 2);

  // A request from the Profile page doesn't push out the ones from the form.
  await hub.act({ user: ME, action: 'claim_history', name: 'Fresh_Start', oldName: 'SuorinAir' });
  assert.equal((await open()).length, 3);
  await hub.act({ user: ME, action: 'claim_history', name: 'Fresh_Start', oldName: 'Arciinin' });
  assert.deepEqual((await open()).map((n) => n.toLowerCase()).sort(), ['arciinin', 'myssice', 'optibloxxer']);

  await assert.rejects(history.approve('Fresh_Start', 'x'), /more than one old account: .*Say which one/);
  await history.decline('Fresh_Start', 'x', 'myssice');
  await join({ oldNames: ['Myssice'] }); // declined isn't asked again, and the one taken off the form is dropped
  assert.deepEqual(await open(), ['Arciinin']);
  await history.approve('Fresh_Start', 'x');
  assert.deepEqual(await open(), []);
});

test('owner applications: after a signup, three different teams, one each, and private', async () => {
  await assert.rejects(apply({}, OTHER, 'Second_One'), code('not_signed_up'));
  await assert.rejects(apply({ picks: ['TOR', 'TOR', 'PHI'] }), /3 different teams/);
  await assert.rejects(apply({ picks: ['TOR', 'PHI'] }), /3 different teams/);
  await assert.rejects(apply({ picks: ['TOR', 'PHI', 'ZZZ'] }), code('no_team'));
  await assert.rejects(apply({ owned: 'toString' }), code('bad_request'));
  await assert.rejects(apply({ why: '  ' }), /Say why/);
  await assert.rejects(apply({ why: 'x'.repeat(301) }), /under 300/);
  assert.match(await apply(), /League staff will read/);
  assert.match(await apply({ picks: ['kyo', 'TOR', 'PHI'] }), /updated/);
  const s = await mine();
  assert.equal(s.form, 2);
  // Every team but folded Winnipeg, not just the six playing now. Asking for one doesn't bring it back.
  assert.equal(s.teams.length, 40);
  assert.ok(s.teams.includes('KYO') && s.teams.includes('MTL') && !s.teams.includes('WPG'));
  const playing = (await league.listTeams()).length;
  await apply({ picks: ['MTL', 'DAL', 'KYO'] });
  await assert.rejects(apply({ picks: ['WPG', 'DAL', 'KYO'] }), code('no_team'));
  assert.equal((await league.listTeams()).length, playing);
  await apply({ picks: ['KYO', 'TOR', 'PHI'] });
  assert.deepEqual([s.owner.mine.picks, s.owner.mine.owned, s.owner.mine.where], [['KYO', 'TOR', 'PHI'], 'Both', 'Some other league']);
  assert.equal((await mine(OTHER)).owner.mine, null);
  assert.doesNotMatch(JSON.stringify(await hub.view(OTHER)), /every\* week|Some other league/);
  await apply({ owned: 'No' });
  assert.equal((await mine()).owner.mine.where, null, 'nowhere, if they never owned');

  assert.match((await staff('owners', null, false)).content, /^Only /);
  const all = await staff('owners');
  assert.match(all.content, /1 owner application\..*\n.*users\/930001\/profile.*TOR, KYO, PHI/);
  assert.match(all.files[0].attachment.toString(), /Toronto Wizards, Kyoto Kitsune/);
  const one = JSON.stringify((await staff('owners', 'fresh_start')).embeds[0].toJSON());
  assert.match(one, /users\/930001\/profile/);
  assert.match(one, /<@d930001>/);
  assert.match((await staff('list')).content, /was Myssice · wants to own a team/);

  await hub.act({ user: ME, action: 'owner_withdraw' });
  assert.ok((await mine()).mine, 'the player signup stays');
  await apply();
  await hub.act({ user: ME, action: 'signup_withdraw' });
  assert.deepEqual(await signups.applications(), []);
  await settings.set('signups', { season: 'Season 1', open: false });
  await assert.rejects(apply(), code('signups_closed'));
});

test('the draft hall lists a Fielder', async () => {
  await settings.set('signups', { season: 'Season 1', open: true });
  await join({}, OTHER, 'Second_One');
  assert.equal((await draft.view()).prospects.find((p) => p.id === OTHER).position, 'Fielder');
});

test('a backup position: saved, shown, kept by an older hub, and cleared when it makes no sense', async () => {
  await settings.set('signups', { season: 'Season 1', open: true });
  await assert.rejects(join({ backup: 'Fielder' }), /different from your position/);
  await assert.rejects(join({ backup: 'Anywhere' }), code('bad_request'));
  await assert.rejects(join({ backup: ['Goalkeeper'] }), code('bad_request'));
  assert.equal((await mine()).backups, true);
  assert.equal((await mine()).form, 2);

  await join({ backup: 'Goalkeeper' });
  assert.equal((await mine()).mine.backup, 'Goalkeeper');
  assert.equal((await mine(OTHER)).players.find((p) => p.id === ME).backup, 'Goalkeeper');
  assert.equal((await draft.view()).prospects.find((p) => p.id === ME).backup, 'Goalkeeper');
  assert.match((await staff('list')).content, /Fielder \(backup: Goalkeeper\)/);

  await join({ position: 'Offense' }); // the hub players use today sends no backup
  assert.equal((await mine()).mine.backup, 'Goalkeeper');
  await draft.setPosition({ id: ME, user: ME, playerId: ME, position: 'Goalkeeper' });
  assert.equal('backup' in (await draft.view()).prospects.find((p) => p.id === ME), false, 'not the same one twice');
  await join({ position: 'Goalkeeper' });
  assert.equal((await mine()).mine.backup, null);
  await join({ backup: 'Defense' });
  await join({ position: 'Anywhere', backup: 'Defense' });
  assert.equal((await mine()).mine.backup, null);
  await join({ backup: 'Defense' });
  await join({ backup: '' });
  assert.equal((await mine()).mine.backup, null);
  assert.equal('backup' in (await draft.view()).prospects.find((p) => p.id === ME), false);
});
