/*
 * Starts a private PostgreSQL server for development and tests. It comes with `npm install`,
 * listens only on this computer, on its own port, and keeps its data in .pg-data/.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { migrateDatabase } from "./migrate.mjs";

const PORT = 54329;
const USER = "meditrack"; // the password too: nothing outside this computer can connect
const DATABASES = ["meditrack", "meditrack_test"];
const databaseDir = path.resolve(".pg-data");

const server = new EmbeddedPostgres({
  databaseDir,
  user: USER,
  password: USER,
  port: PORT,
  persistent: true,
  // the same text rules as Neon, so names that clash there also clash here
  initdbFlags: ["--encoding=UTF8", "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"],
  onLog: () => {},
});

if (!existsSync(path.join(databaseDir, "PG_VERSION"))) await server.initialise();
await server.start();

const client = server.getPgClient();
await client.connect();
const { rows } = await client.query("select datname from pg_database");
await client.end();

for (const name of DATABASES) {
  if (!rows.some((row) => row.datname === name)) await server.createDatabase(name);
  await migrateDatabase(`postgres://${USER}:${USER}@127.0.0.1:${PORT}/${name}`);
}
console.log(`PostgreSQL ready on 127.0.0.1:${PORT}. Press Ctrl+C to stop.`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    await server.stop();
    process.exit(0);
  });
}
