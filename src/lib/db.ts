import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";

const DEFAULT_URL = "postgres://meditrack:meditrack@127.0.0.1:54329/meditrack";

type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const globalCache = globalThis as unknown as { pg?: { pool: Pool; db: Db } };

/** One pool per server process. Connections open when the first query needs one. */
export function db(): Db {
  if (!globalCache.pg) {
    // the local default is for development: a live server without the setting should say so
    if (!process.env.DATABASE_URL && process.env.NODE_ENV === "production")
      throw new Error("DATABASE_URL must be set");
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL || DEFAULT_URL,
      max: 5,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 5_000,
    });
    // a hosted database closes idle connections when it sleeps: that must not stop the server
    pool.on("error", (err) => console.error("Database connection lost:", err.message));
    // lets Vercel close idle connections before it pauses the server
    if (process.env.VERCEL) attachDatabasePool(pool);
    globalCache.pg = { pool, db: drizzle(pool, { schema }) };
  }
  return globalCache.pg.db;
}

export async function closeDb() {
  const current = globalCache.pg;
  globalCache.pg = undefined;
  await current?.pool.end();
}

/** All or nothing. Runs again if the database had to cancel it to break a tie between writers. */
export async function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  db();
  for (let attempt = 1; ; attempt++) {
    // taken and returned here: the library keeps the connection if BEGIN itself fails
    const client = await globalCache.pg!.pool.connect();
    try {
      return await drizzle(client, { schema }).transaction(work);
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code;
      if (attempt >= 3 || (code !== "40001" && code !== "40P01")) throw err;
    } finally {
      client.release();
    }
  }
}
