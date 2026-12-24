/*
 * Creates or updates the tables. Safe to run again: only new migrations are applied.
 *   npm run db:migrate            uses DATABASE_URL_UNPOOLED, else DATABASE_URL (.env.local).
 *                                 Stops if the two name different servers.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

export async function migrateDatabase(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: path.resolve("drizzle") });
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { DATABASE_URL: app, DATABASE_URL_UNPOOLED: direct } = process.env;
  // a leftover live address must not receive changes meant for the local database
  const server = (value) => new URL(value).host.replace("-pooler.", ".");
  if (app && direct && server(app) !== server(direct)) {
    console.error(
      `DATABASE_URL (${server(app)}) and DATABASE_URL_UNPOOLED (${server(direct)}) are different servers.\n` +
        "Clear DATABASE_URL_UNPOOLED, or make both point at the database you want to change.",
    );
    process.exit(1);
  }
  const url = direct || app;
  if (!url) {
    console.error("Set DATABASE_URL (in .env.local or the environment) first.");
    process.exit(1);
  }
  await migrateDatabase(url);
  console.log(`Tables are up to date on ${new URL(url).host}.`);
}
