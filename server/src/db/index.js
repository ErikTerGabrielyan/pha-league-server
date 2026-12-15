import fs from 'node:fs';
import path from 'node:path';
import knexFactory from 'knex';
import { config } from '../config.js';
import { migrate } from './schema.js';

/** Open the database (Postgres if DATABASE_URL is set, otherwise SQLite) and make sure tables exist. */
export async function openDb(overrides = {}) {
  const databaseUrl = overrides.databaseUrl ?? config.databaseUrl;
  let knex;
  if (databaseUrl) {
    knex = knexFactory({
      client: 'pg',
      connection: {
        connectionString: databaseUrl,
        ssl: /localhost|127\.0\.0\.1/.test(databaseUrl) ? false : { rejectUnauthorized: false },
      },
      pool: { min: 0, max: 5 },
    });
  } else {
    const file = overrides.sqliteFile ?? config.sqliteFile;
    if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    knex = knexFactory({
      client: 'better-sqlite3',
      connection: { filename: file },
      useNullAsDefault: true,
      pool: { min: 1, max: 1 },
    });
  }
  await migrate(knex);
  return knex;
}
