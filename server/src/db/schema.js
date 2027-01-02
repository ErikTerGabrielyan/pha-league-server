// Database tables. Times are stored as epoch milliseconds (bigint) so SQLite and Postgres behave the same.
// Roblox and Discord IDs are stored as strings: Discord IDs are too big for JavaScript numbers.

export async function migrate(knex) {
  const s = { hasTable: (t) => knex.schema.hasTable(t), createTable: (t, fn) => knex.schema.createTable(t, fn) };

  // ---- Account linking (phase 1) ----
  if (!(await s.hasTable('account_links'))) {
    await s.createTable('account_links', (t) => {
      t.string('roblox_user_id', 20).primary();
      t.string('roblox_username', 40).notNullable();
      t.string('discord_user_id', 25).notNullable().index();
      t.string('discord_username', 64);
      t.string('link_type', 8).notNullable(); // 'main' | 'alt'
      t.bigInteger('linked_at').notNullable();
    });
  }

  if (!(await s.hasTable('link_codes'))) {
    await s.createTable('link_codes', (t) => {
      t.string('code', 16).primary();
      t.string('roblox_user_id', 20).notNullable().index();
      t.string('roblox_username', 40).notNullable();
      t.bigInteger('created_at').notNullable();
      t.bigInteger('expires_at').notNullable();
      t.bigInteger('used_at');
      t.string('used_by_discord_id', 25);
    });
  }

  if (!(await s.hasTable('link_attempts'))) {
    await s.createTable('link_attempts', (t) => {
      t.increments('id');
      t.string('discord_user_id', 25).notNullable().index();
      t.boolean('success').notNullable();
      t.bigInteger('attempted_at').notNullable();
    });
  }

  if (!(await s.hasTable('audit_log'))) {
    await s.createTable('audit_log', (t) => {
      t.increments('id');
      t.string('action', 40).notNullable();
      t.string('actor', 64); // who did it: 'game', 'discord:<id>', 'admin:<id>'
      t.text('details'); // JSON
      t.bigInteger('created_at').notNullable();
    });
  }

  // ---- League data (filled from the S21+ spreadsheet and, later, by the arena) ----
  if (!(await s.hasTable('seasons'))) {
    await s.createTable('seasons', (t) => {
      t.increments('id');
      t.integer('number').notNullable().unique(); // 21, 22, ...
      t.string('name', 64);
      t.boolean('is_current').notNullable().defaultTo(false);
      t.integer('team_star_cap').defaultTo(25);
    });
  }

  if (!(await s.hasTable('teams'))) {
    await s.createTable('teams', (t) => {
      t.increments('id');
      t.string('slug', 40).notNullable().unique(); // 'atlantic'
      t.string('name', 64).notNullable(); // 'Atlantic Astros'
      t.string('abbreviation', 6);
      t.string('primary_color', 9);
      t.string('secondary_color', 9);
      t.string('logo_asset_id', 20); // Roblox image asset id
      t.string('discord_role_id', 25);
      t.boolean('active').notNullable().defaultTo(true);
    });
  }

  if (!(await s.hasTable('players'))) {
    await s.createTable('players', (t) => {
      t.string('roblox_user_id', 20).primary();
      t.string('roblox_username', 40).notNullable();
      t.string('main_roblox_user_id', 20); // set for alts: stats credit the main
      t.float('star_rating');
      t.string('position', 8); // 'GK' | 'SK' (skater)
      t.bigInteger('registered_at').notNullable();
    });
  }

  // The first version had a roster_spots table keyed to Roblox IDs. Rosters imported from the spreadsheet only have
  // usernames, so it's replaced by `roster` below. Drop the old one if nothing was ever written to it.
  if (await s.hasTable('roster_spots')) {
    const row = await knex('roster_spots').count({ c: '*' }).first();
    if (Number(row?.c ?? 0) === 0) await knex.schema.dropTable('roster_spots');
  }

  // Roblox username -> user ID cache, and the name a stat line was posted under when it differs.
  if (!(await s.hasTable('roblox_names'))) {
    await s.createTable('roblox_names', (t) => {
      t.string('name_key', 40).primary();
      t.string('user_id', 20);
      t.string('current_name', 40);
      t.bigInteger('checked_at').notNullable();
    });
  }

  // Short label (TS0) and a test flag, so test-season stats stay out of career totals on the website.
  if (!(await knex.schema.hasColumn('seasons', 'short'))) {
    await knex.schema.alterTable('seasons', (t) => {
      t.string('short', 16);
      t.boolean('is_test').notNullable().defaultTo(false);
    });
  }

  // Team abbreviation code (PHI, NYK...) matches the website's team keys.
  if (!(await knex.schema.hasColumn('teams', 'code'))) {
    await knex.schema.alterTable('teams', (t) => {
      t.string('code', 6);
      t.string('city', 40);
      t.string('nick', 40);
    });
  }

  if (!(await s.hasTable('roster'))) {
    await s.createTable('roster', (t) => {
      t.increments('id');
      t.integer('season').notNullable();
      t.string('team', 6).notNullable(); // team code
      t.string('player_name', 40).notNullable(); // Roblox username at the time
      t.string('player_key', 40).notNullable(); // lower-case username, for lookups
      t.string('roblox_user_id', 20);
      t.float('stars');
      t.string('role', 6).notNullable().defaultTo('P'); // P | HC | AHC
      t.bigInteger('joined_at').notNullable();
      t.bigInteger('left_at'); // null = still on the team
      t.index(['season', 'team']);
      t.index(['season', 'player_key']);
    });
  }

  if (!(await s.hasTable('transactions'))) {
    await s.createTable('transactions', (t) => {
      t.increments('id');
      t.integer('season').notNullable();
      t.bigInteger('created_at').notNullable();
      t.string('type', 10).notNullable(); // SIGN | RELEASE | TRADE | HIRE | FIRE
      t.string('player', 200).notNullable(); // one name, or "a, b" for trades
      t.string('from_team', 6);
      t.string('to_team', 6);
      t.string('role', 6);
      t.float('stars');
      t.string('note', 200);
      t.string('made_by', 64); // 'discord:<id>' or 'import'
      t.index(['season']);
    });
  }

  if (!(await s.hasTable('games'))) {
    await s.createTable('games', (t) => {
      t.string('id', 32).primary(); // e.g. S30W6G1
      t.integer('season').notNullable();
      t.integer('week');
      t.string('home', 6).notNullable();
      t.string('away', 6).notNullable();
      t.string('status', 10).notNullable().defaultTo('scheduled'); // planned | scheduled | postponed | live | final (TO_PLAY in league.js)
      t.integer('home_score').notNullable().defaultTo(0);
      t.integer('away_score').notNullable().defaultTo(0);
      t.integer('period');
      t.integer('clock'); // seconds left in the period
      t.string('venue', 40);
      t.bigInteger('starts_at'); // epoch ms
      t.bigInteger('updated_at').notNullable();
      t.index(['season', 'status']);
    });
  }

  // Where a final came from: 'game' (sent by the arena itself) or 'post' (read from a Discord results post).
  if (!(await knex.schema.hasColumn('games', 'source'))) {
    await knex.schema.alterTable('games', (t) => {
      t.string('source', 8);
    });
  }

  // Set when the score doesn't decide the game (a forfeit, or a team short of players): the winner's team code, or 'TIE'.
  if (!(await knex.schema.hasColumn('games', 'decided'))) {
    await knex.schema.alterTable('games', (t) => {
      t.string('decided', 6);
    });
  }

  if (!(await s.hasTable('stat_lines'))) {
    await s.createTable('stat_lines', (t) => {
      t.increments('id');
      t.string('game_id', 32).notNullable().references('games.id');
      t.string('team', 6).notNullable();
      t.string('player_name', 40).notNullable();
      t.string('roblox_user_id', 20);
      t.string('pos', 3).notNullable(); // F | GK
      t.float('min').defaultTo(0);
      for (const c of ['pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga']) t.integer(c).defaultTo(0);
      t.index(['game_id']);
    });
  }

  if (!(await s.hasTable('stories'))) {
    await s.createTable('stories', (t) => {
      t.string('id', 64).primary();
      t.bigInteger('created_at').notNullable();
      t.string('kicker', 80);
      t.string('title', 200).notNullable();
      t.string('dek', 300);
      t.text('body'); // JSON array of paragraphs
      t.string('team', 6);
      t.string('player', 40);
      t.string('game_id', 32);
    });
  }

  // Seasons 1-30 as imported from the spreadsheet (standings, totals, awards, champions, hall of fame...).
  if (!(await s.hasTable('league_archive'))) {
    await s.createTable('league_archive', (t) => {
      t.string('key', 40).primary();
      t.text('json').notNullable();
      t.bigInteger('updated_at').notNullable();
    });
  }

  // Small key/value store for the bot (e.g. where the #getting-started message lives, so it can be edited in place).
  if (!(await s.hasTable('bot_settings'))) {
    await s.createTable('bot_settings', (t) => {
      t.string('key', 80).primary();
      t.text('value').notNullable();
      t.bigInteger('updated_at').notNullable();
    });
  }

  // Offers between the league's people, answered in the hub/game or Discord:
  //   sign  - a team offers a free agent a spot (the player answers)
  //   trade - a team proposes a player swap (the other team's owner/coach answers)
  //   move  - a team proposes a new time for a scheduled game (the other team answers)
  if (!(await s.hasTable('offers'))) {
    await s.createTable('offers', (t) => {
      t.increments('id');
      t.integer('season').notNullable();
      t.string('kind', 8).notNullable();
      t.string('from_team', 6).notNullable();
      t.string('to_team', 6); // trade / move: the team that answers
      t.string('to_player', 20); // sign: Roblox user ID of the player who answers
      t.string('game_id', 32); // move
      t.text('payload'); // JSON: sign {name, stars, role} | trade {give:[ids], get:[ids]} | move {at}
      t.string('status', 10).notNullable().defaultTo('pending'); // pending | accepted | declined | countered | withdrawn | expired | void
      t.string('made_by', 64);
      t.bigInteger('created_at').notNullable();
      t.bigInteger('expires_at').notNullable();
      t.bigInteger('responded_at');
      t.index(['status']);
    });
  }

  // Staff star ratings per season, so free agents carry a rating before anyone signs them.
  if (!(await s.hasTable('ratings'))) {
    await s.createTable('ratings', (t) => {
      t.integer('season').notNullable();
      t.string('player_key', 40).notNullable();
      t.string('player_name', 40).notNullable();
      t.float('stars').notNullable();
      t.string('rated_by', 80);
      t.bigInteger('rated_at').notNullable();
      t.primary(['season', 'player_key']);
    });
  }

  // Team owner (Roblox user ID), so owners can make offers and schedule from the game.
  if (!(await knex.schema.hasColumn('teams', 'owner_roblox_id'))) {
    await knex.schema.alterTable('teams', (t) => {
      t.string('owner_roblox_id', 20);
    });
  }

  // When staff or an owner last renamed or recoloured a team, so a refreshed seed file doesn't undo it.
  if (!(await knex.schema.hasColumn('teams', 'edited_at'))) {
    await knex.schema.alterTable('teams', (t) => {
      t.bigInteger('edited_at');
    });
  }

  // Names a team used before it was renamed. The arena may keep using the old one in its results for a while.
  if (!(await s.hasTable('team_names'))) {
    await s.createTable('team_names', (t) => {
      t.string('name_key', 64).primary();
      t.string('code', 6).notNullable();
      t.bigInteger('changed_at').notNullable();
    });
  }

  // Draft picks announced in the draft hall. Each one also has a roster row and a DRAFT transaction, saved together.
  if (!(await s.hasTable('draft_picks'))) {
    await s.createTable('draft_picks', (t) => {
      t.increments('id');
      t.integer('season').notNullable();
      t.integer('overall').notNullable();
      t.integer('round').notNullable();
      t.string('team', 6).notNullable();
      t.string('player_name', 40).notNullable();
      t.string('player_key', 40).notNullable();
      t.string('roblox_user_id', 20);
      t.float('stars');
      t.integer('roster_id').notNullable();
      t.integer('transaction_id').notNullable();
      t.string('made_by', 64);
      t.bigInteger('created_at').notNullable();
      t.unique(['season', 'overall']);
    });
  }

  // Requests to count an old Roblox account's history for a new one. Approved rows are the links.
  if (!(await s.hasTable('history_claims'))) {
    await s.createTable('history_claims', (t) => {
      t.increments('id');
      t.string('roblox_user_id', 20).notNullable();
      t.string('player_name', 40).notNullable();
      t.string('old_name', 40).notNullable(); // the name the old account is listed under
      t.string('typed_name', 40).notNullable();
      t.string('old_id', 20);
      t.string('status', 10).notNullable(); // pending | approved | declined | undone
      t.boolean('confirmed').notNullable().defaultTo(false); // the old account named the new one back
      t.bigInteger('created_at').notNullable();
      t.bigInteger('decided_at');
      t.string('decided_by', 64);
      t.index(['status']);
      t.index(['roblox_user_id']);
    });
  }

  // Players who signed up for a season from the Front Office game. round is its label, such as "Season 1".
  if (!(await s.hasTable('signups'))) {
    await s.createTable('signups', (t) => {
      t.string('round', 40).notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.string('player_name', 40).notNullable();
      t.string('position', 24).notNullable();
      t.string('experience', 12).notNullable();
      t.string('note', 100);
      t.bigInteger('created_at').notNullable();
      t.bigInteger('updated_at').notNullable();
      t.primary(['round', 'roblox_user_id']);
    });
  }

  // The /schedule entry a result was played for. Set on the result; the entry itself stays as it was.
  if (!(await knex.schema.hasColumn('games', 'schedule_id'))) {
    await knex.schema.alterTable('games', (t) => {
      t.string('schedule_id', 32).index();
    });
  }

  // Primetime games, and the alternate or color rush a team chose for one. Empty = the normal jersey (src/kits.js).
  for (const [column, add] of Object.entries({
    primetime: (t) => t.boolean('primetime').notNullable().defaultTo(false),
    home_jersey: (t) => t.string('home_jersey', 12),
    away_jersey: (t) => t.string('away_jersey', 12),
  })) if (!(await knex.schema.hasColumn('games', column))) await knex.schema.alterTable('games', (t) => void add(t));

  // What the media bot posted, or why it skipped a game. One row per thing, so a restart never posts it twice.
  if (!(await s.hasTable('media_posts'))) {
    await s.createTable('media_posts', (t) => {
      t.string('kind', 10).notNullable(); // recap | preview | weekly
      t.string('ref', 64).notNullable(); // game ID, game ID + day, or the week's Monday
      t.string('status', 10).notNullable(); // posting | posted | skipped | failed
      t.string('note', 300); // why it was skipped or failed
      t.string('channel_id', 25);
      t.string('message_id', 25);
      t.string('fingerprint', 40); // of the result it showed, so only a real correction edits the post
      t.integer('attempts').notNullable().defaultTo(0);
      t.bigInteger('updated_at').notNullable();
      t.primary(['kind', 'ref']);
    });
  }

  // Each Monday's power rankings, kept so next week's arrows compare with what was really published.
  if (!(await s.hasTable('power_rankings'))) {
    await s.createTable('power_rankings', (t) => {
      t.integer('season').notNullable();
      t.string('week', 10).notNullable(); // the Monday, 2027-01-11
      t.string('team', 6).notNullable();
      t.integer('rank').notNullable();
      t.integer('last_rank');
      t.integer('score').notNullable();
      t.string('record', 12);
      t.string('why', 300);
      t.bigInteger('created_at').notNullable();
      t.primary(['season', 'week', 'team']);
    });
  }

  // What the beat writers wrote. Nothing goes to the league until staff press Post on it.
  if (!(await s.hasTable('writer_drafts'))) {
    await s.createTable('writer_drafts', (t) => {
      t.increments('id');
      t.string('writer', 10).notNullable(); // topper | penn | mike
      t.string('ref', 64).notNullable(); // the week, the day or the newest move it covers
      t.string('status', 10).notNullable(); // making | draft | posting | posted | skipped | expired | failed
      t.text('facts'); // JSON: all a writer was given
      t.text('copy'); // JSON: what it wrote
      t.string('by', 10); // claude | built-in
      t.integer('rewrites').notNullable().defaultTo(0);
      t.string('note', 300);
      t.string('staff_channel_id', 25);
      t.string('staff_message_id', 25);
      t.string('channel_id', 25);
      t.string('message_id', 25);
      t.string('decided_by', 25);
      t.bigInteger('created_at').notNullable();
      t.bigInteger('updated_at').notNullable();
      t.unique(['writer', 'ref']);
    });
  }

  // Each team's own facility: its Roblox server and who may come in (src/venues.js).
  if (!(await s.hasTable('facilities'))) {
    await s.createTable('facilities', (t) => {
      t.string('team', 16).primary();
      t.string('server_id', 64).notNullable(); // the ID the hub reserves the server with
      t.string('private_server_id', 100).index(); // what that server calls itself
      t.string('status', 10).notNullable(); // private | scrim | open
      t.bigInteger('updated_at').notNullable();
    });
  }
  // One Roblox server ID for each place a team's facility runs in, so a test place and the real one never share.
  if (!(await s.hasTable('facility_servers'))) {
    await s.createTable('facility_servers', (t) => {
      t.string('team', 16).notNullable();
      t.string('place', 20).notNullable();
      t.string('server_id', 64).notNullable().unique();
      t.primary(['team', 'place']);
    });
  }
  if (!(await s.hasTable('facility_guests'))) {
    await s.createTable('facility_guests', (t) => {
      t.string('team', 16).notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.string('player_name', 40).notNullable();
      t.bigInteger('until').notNullable();
      t.primary(['team', 'roblox_user_id']);
    });
  }

  // The Roblox server each scheduled game is played in (src/arena-games.js). One for each game and place, made once.
  if (!(await s.hasTable('arena_servers'))) {
    await s.createTable('arena_servers', (t) => {
      t.string('game_id', 32).notNullable();
      t.string('place', 20).notNullable();
      t.string('server_id', 64).notNullable().unique();
      t.bigInteger('created_at').notNullable();
      t.primary(['game_id', 'place']);
    });
  }

  // The position a player says they prefer, set in the draft hall.
  if (!(await s.hasTable('player_positions'))) {
    await s.createTable('player_positions', (t) => {
      t.string('roblox_user_id', 20).primary();
      t.string('position', 24).notNullable();
      t.bigInteger('updated_at').notNullable();
    });
  }

  // The name a stat line was posted under, when it differs from the player's current name.
  if (!(await knex.schema.hasColumn('stat_lines', 'as_name'))) {
    await knex.schema.alterTable('stat_lines', (t) => {
      t.string('as_name', 40);
    });
  }

  // Game reminders sent, one row each, so a restart never pings twice. starts_at is part of the key because a game
  // that moves gets a fresh reminder and a fresh check-in.
  if (!(await s.hasTable('reminder_posts'))) {
    await s.createTable('reminder_posts', (t) => {
      t.string('game_id', 32).notNullable();
      t.bigInteger('starts_at').notNullable();
      t.string('kind', 10).notNullable(); // checkin | last_call
      t.string('status', 10).notNullable(); // posting | posted | skipped | failed
      t.string('note', 300);
      t.string('channel_id', 25);
      t.string('message_id', 25);
      t.integer('attempts').notNullable().defaultTo(0);
      t.bigInteger('updated_at').notNullable();
      t.primary(['game_id', 'starts_at', 'kind']);
    });
  }
  if (!(await s.hasTable('checkins'))) {
    await s.createTable('checkins', (t) => {
      t.string('game_id', 32).notNullable();
      t.bigInteger('starts_at').notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.string('player_name', 40).notNullable();
      t.string('team', 6).notNullable();
      t.string('answer', 4).notNullable(); // in | out
      t.bigInteger('updated_at').notNullable();
      t.primary(['game_id', 'starts_at', 'roblox_user_id']);
    });
  }

  // Roblox names a player used before, typed on the signup form (a JSON list).
  if (!(await knex.schema.hasColumn('signups', 'old_names'))) {
    await knex.schema.alterTable('signups', (t) => t.text('old_names'));
  }
  // The position they'd play if their first choice is taken, or null.
  if (!(await knex.schema.hasColumn('signups', 'backup'))) {
    await knex.schema.alterTable('signups', (t) => t.string('backup', 24));
  }
  // Applications to own a team, on top of a player signup. Only staff and the player who sent one can read it.
  if (!(await s.hasTable('owner_applications'))) {
    await s.createTable('owner_applications', (t) => {
      t.string('round', 40).notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.string('player_name', 40).notNullable();
      t.text('picks').notNullable(); // JSON list of 3 team codes, first choice first
      t.string('owned', 8).notNullable(); // No | FBL | Other | Both
      t.string('where_owned', 100);
      t.string('why', 300).notNullable();
      t.string('roster', 300);
      t.bigInteger('created_at').notNullable();
      t.bigInteger('updated_at').notNullable();
      t.primary(['round', 'roblox_user_id']);
    });
  }

  // Star ratings voted on by the board before a season, one per voter and player. What they come to is in bot_settings.
  if (!(await s.hasTable('star_votes'))) {
    await s.createTable('star_votes', (t) => {
      t.string('round', 40).notNullable();
      t.string('roblox_user_id', 20).notNullable(); // who is rated
      t.string('discord_user_id', 25).notNullable(); // who voted
      t.float('stars').notNullable();
      t.bigInteger('updated_at').notNullable();
      t.primary(['round', 'roblox_user_id', 'discord_user_id']);
    });
  }

  // The Transfer Portal: players looking for a team (lft) and teams looking for players (lfp).
  if (!(await s.hasTable('portal_posts'))) {
    await s.createTable('portal_posts', (t) => {
      t.increments('id');
      t.integer('season').notNullable();
      t.string('kind', 4).notNullable(); // lft | lfp
      t.string('roblox_user_id', 20).notNullable().index(); // who posted it
      t.string('discord_user_id', 25).notNullable().index();
      t.string('team', 6); // lfp only
      t.string('note', 200).notNullable();
      t.string('background', 24).notNullable();
      t.text('card').notNullable(); // JSON: what the post shows, as it was then
      t.bigInteger('created_at').notNullable();
      t.bigInteger('closed_at');
      t.string('closed_why', 60);
      t.string('channel_id', 25);
      t.string('message_id', 25);
    });
  }
  if (!(await s.hasTable('portal_interest'))) {
    await s.createTable('portal_interest', (t) => {
      t.integer('post_id').notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.string('player_name', 40).notNullable();
      t.bigInteger('created_at').notNullable();
      t.bigInteger('withdrawn_at');
      t.primary(['post_id', 'roblox_user_id']);
    });
  }

  // Where an offer was sent in Discord, so the message can change when the offer does. Why it ended, and whether it waits for cap room.
  if (!(await knex.schema.hasColumn('offers', 'messages'))) {
    await knex.schema.alterTable('offers', (t) => {
      t.text('messages'); // JSON: [[channel ID, message ID], ...], emptied once they say the offer ended
      t.string('why', 120);
      t.boolean('held').notNullable().defaultTo(false);
    });
  }

  // Mistakes don't cost a post: changes made to it, and whether it was taken down early enough not to count.
  if (!(await knex.schema.hasColumn('portal_posts', 'edits'))) {
    await knex.schema.alterTable('portal_posts', (t) => {
      t.integer('edits').notNullable().defaultTo(0);
      t.boolean('given_back').notNullable().defaultTo(false);
    });
  }

  // The trade block: players a team is open to trading.
  if (!(await s.hasTable('trade_block'))) {
    await s.createTable('trade_block', (t) => {
      t.increments('id');
      t.integer('season').notNullable();
      t.string('team', 6).notNullable();
      t.string('roblox_user_id', 20).notNullable().index();
      t.string('player_name', 40).notNullable();
      t.string('added_by', 25).notNullable();
      t.string('note', 200).notNullable();
      t.string('background', 24).notNullable();
      t.text('card').notNullable(); // JSON: what the post shows, as it was then
      t.bigInteger('created_at').notNullable();
      t.bigInteger('removed_at');
      t.string('removed_why', 60);
      t.string('channel_id', 25);
      t.string('message_id', 25);
    });
  }

  // Free agency and waivers (src/free-agency.js): who may sign this season, and the claims on late joiners.
  if (!(await s.hasTable('free_agency_pool'))) {
    await s.createTable('free_agency_pool', (t) => {
      t.integer('season').notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.string('how', 10).notNullable(); // draft | waivers | staff
      t.bigInteger('created_at').notNullable();
      t.primary(['season', 'roblox_user_id']);
    });
  }
  if (!(await s.hasTable('waiver_claims'))) {
    await s.createTable('waiver_claims', (t) => {
      t.integer('season').notNullable();
      t.string('team', 6).notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.integer('rank').notNullable(); // the team's first choice is 1
      t.string('release_id', 20); // who the team releases if it needs the cap room
      t.string('made_by', 40);
      t.bigInteger('created_at').notNullable();
      t.primary(['season', 'team', 'roblox_user_id']);
    });
  }

  // Logos owners picked (src/team-logos.js). A team wears the one in teams.logo_picture_id, set once staff approve it.
  if (!(await s.hasTable('team_logos'))) {
    await s.createTable('team_logos', (t) => {
      t.increments('id');
      t.string('team', 6).notNullable();
      t.binary('image').notNullable(); // PNG
      t.string('design', 80); // the design's name, or null for their own picture
      t.string('made_by', 25);
      t.boolean('sent').notNullable().defaultTo(false); // false while they only look at it
      t.string('roblox_id', 20);
      t.string('roblox_operation', 64); // an upload to Roblox that was started
      t.bigInteger('created_at').notNullable();
    });
  }
  if (!(await knex.schema.hasColumn('teams', 'logo_picture_id'))) {
    await knex.schema.alterTable('teams', (t) => void t.integer('logo_picture_id'));
  }

  // When team owners can make the draft (src/draft-times.js): one 0 or 1 per half hour from first_slot on.
  if (!(await s.hasTable('draft_times'))) {
    await s.createTable('draft_times', (t) => {
      t.string('round', 40).notNullable();
      t.string('roblox_user_id', 20).notNullable();
      t.integer('first_slot').notNullable(); // half hours since 1970
      t.string('free', 500).notNullable();
      t.bigInteger('updated_at').notNullable();
      t.primary(['round', 'roblox_user_id']);
    });
  }
}
