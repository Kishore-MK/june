/**
 * Creator records. Accounts sign in with username + password (./accounts.ts); the Monid key is a
 * setting on the account. The key is stored only encrypted (AES-256-GCM) plus a
 * 4-character hint and an HMAC lookup value. It is never logged and never returned in errors.
 */
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { decryptSecret, encryptSecret, keyLookup } from "./crypto";

export interface LoadedCreator {
  id: string;
  xHandle: string | null;
  igHandle: string | null;
  /**
   * Decrypted legacy Monid API key, or null (new accounts connect Monid in the dashboard instead).
   * Never log it, never put it in a tool result, _meta or error.
   */
  monidApiKey: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * Creates a key-only creator, or reuses the one with the same key (same HMAC lookup). Used by the
 * dev smoke script and tests; real accounts are made by createAccount + saveMonidKey.
 * Handles left empty keep their previous value. Returns the creator id.
 */
export async function upsertCreator(input: {
  monidApiKey: string;
  xHandle?: string | null;
  igHandle?: string | null;
}): Promise<{ id: string; created: boolean }> {
  const t = schema.creators;
  const values = {
    xHandle: input.xHandle ?? null,
    igHandle: input.igHandle ?? null,
    monidKeyEnc: encryptSecret(input.monidApiKey),
    monidKeyHint: input.monidApiKey.slice(-4),
    monidKeyLookup: keyLookup(input.monidApiKey),
  };
  const [row] = await db()
    .insert(t)
    .values(values)
    .onConflictDoUpdate({
      target: t.monidKeyLookup,
      set: {
        xHandle: sql`coalesce(excluded.x_handle, ${t.xHandle})`,
        igHandle: sql`coalesce(excluded.ig_handle, ${t.igHandle})`,
        monidKeyEnc: sql`excluded.monid_key_enc`,
        monidKeyHint: sql`excluded.monid_key_hint`,
        updatedAt: sql`now()`,
      },
    })
    // xmax = 0 only for a freshly inserted row (a standard Postgres upsert idiom).
    .returning({ id: t.id, created: sql<boolean>`(xmax = 0)` });
  if (!row) throw new Error("Could not save the creator");
  return { id: row.id, created: row.created };
}

/**
 * Loads a signed-in creator with the legacy Monid key decrypted, or null when there is none (or it
 * no longer decrypts): keyless creators use their Monid connection. Throws a reconnect hint (never
 * the key) only if the creator does not exist.
 */
export async function loadCreator(creatorId: string): Promise<LoadedCreator> {
  if (!isUuid(creatorId)) throw new Error("Not signed in to June. Reconnect June in Claude.");
  const t = schema.creators;
  const [row] = await db()
    .select({
      id: t.id,
      xHandle: t.xHandle,
      igHandle: t.igHandle,
      monidKeyEnc: t.monidKeyEnc,
    })
    .from(t)
    .where(eq(t.id, creatorId))
    .limit(1);
  if (!row) throw new Error("June doesn't know this account any more. Reconnect June in Claude.");
  let monidApiKey: string | null = null;
  if (row.monidKeyEnc) {
    try {
      monidApiKey = decryptSecret(row.monidKeyEnc);
    } catch {
      monidApiKey = null;
    }
  }
  return { id: row.id, xHandle: row.xHandle, igHandle: row.igHandle, monidApiKey };
}
