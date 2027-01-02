// Tables for pick'ems and fantasy (src/play/). Nothing here stores a score: points are always worked out again from
// the league's own results, so a corrected box score corrects everyone's points too.
// Who someone is: the Roblox ID of their main account.
export async function migratePlay(knex) {
  const make = async (name, fn) => {
    if (!(await knex.schema.hasTable(name))) await knex.schema.createTable(name, fn);
  };
  await make('play_people', (t) => {
    t.string('roblox_user_id', 20).primary();
    t.string('name', 40).notNullable();
    t.bigInteger('joined_at').notNullable();
  });
  await make('play_picks', (t) => {
    t.string('game_id', 32).notNullable();
    t.string('roblox_user_id', 20).notNullable();
    t.integer('season').notNullable().index();
    t.string('team', 6).notNullable();
    t.boolean('star').notNullable().defaultTo(false); // the week's one double
    t.bigInteger('picked_at').notNullable();
    t.primary(['game_id', 'roblox_user_id']);
  });
  await make('play_leagues', (t) => {
    t.increments('id');
    t.string('code', 8).notNullable().unique();
    t.integer('season').notNullable();
    t.string('stage', 10).notNullable(); // season | playoffs
    t.string('name', 40).notNullable();
    t.string('owner_id', 20).notNullable();
    t.integer('size').notNullable();
    t.boolean('open').notNullable().defaultTo(false); // anyone may join without the code
    t.integer('pick_seconds').notNullable();
    t.string('status', 10).notNullable(); // open | drafting | active
    t.bigInteger('draft_at'); // starts by itself then
    t.text('draft_order'); // JSON list of manager IDs
    t.bigInteger('turn_at'); // when the pick being made went on the clock
    t.integer('start_week');
    t.integer('end_week');
    t.bigInteger('created_at').notNullable();
    t.index(['season', 'stage']);
  });
  await make('play_managers', (t) => {
    t.integer('league_id').notNullable();
    t.string('roblox_user_id', 20).notNullable();
    t.integer('season').notNullable();
    t.string('stage', 10).notNullable();
    t.text('queue'); // JSON list of refs: who the clock should pick for them, best first
    t.bigInteger('joined_at').notNullable();
    t.primary(['league_id', 'roblox_user_id']);
    t.unique(['season', 'stage', 'roblox_user_id']); // one league of each kind, so nobody farms points in ten
  });
  if (!(await knex.schema.hasTable('play_roster'))) {
    await knex.schema.createTable('play_roster', (t) => {
      t.increments('id');
      t.integer('league_id').notNullable().index();
      t.string('roblox_user_id', 20).notNullable(); // the manager
      t.string('kind', 2).notNullable(); // F = a player in the field, GK = a team's goalkeeping
      t.string('ref', 48).notNullable(); // Roblox ID, n:<name> when it isn't known, or t:<team code>
      t.string('name', 64).notNullable();
      t.string('via', 5).notNullable(); // draft | free | trade
      t.integer('overall'); // draft pick number
      t.bigInteger('from_at').notNullable();
      t.bigInteger('to_at'); // null = theirs now
      t.unique(['league_id', 'overall']);
    });
    // Nobody can be on two fantasy teams of one league, whatever happens at the same moment.
    await knex.raw('create unique index play_roster_owned on play_roster (league_id, ref) where to_at is null');
  }
  await make('play_lineups', (t) => {
    t.integer('league_id').notNullable();
    t.string('roblox_user_id', 20).notNullable();
    t.integer('week').notNullable(); // stays in use until a later week has its own
    t.text('slots').notNullable(); // JSON { f: [ref, ref, ref], gk: ref }
    t.primary(['league_id', 'roblox_user_id', 'week']);
  });
  await make('play_trades', (t) => {
    t.increments('id');
    t.integer('league_id').notNullable().index();
    t.string('from_id', 20).notNullable();
    t.string('to_id', 20).notNullable();
    t.string('give_ref', 48).notNullable();
    t.string('get_ref', 48).notNullable();
    t.string('status', 10).notNullable(); // pending | accepted | declined | withdrawn | void
    t.bigInteger('created_at').notNullable();
  });
}
