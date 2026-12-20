import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/env";
import * as schema from "./schema";

let client: ReturnType<typeof makeDb> | undefined;

function makeDb() {
  // prepare: false because Neon's pooler runs in transaction mode, which does not support
  // prepared statements (plans/research/04-memory-postgres.md).
  const sql = postgres(env().DATABASE_URL, { prepare: false, max: 5 });
  return drizzle(sql, { schema });
}

/** Shared Drizzle client. One per server instance. */
export function db() {
  client ??= makeDb();
  return client;
}

export type Db = ReturnType<typeof db>;
export { schema };
