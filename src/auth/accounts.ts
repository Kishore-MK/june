/**
 * June accounts: name + username + password. The Monid key is a data setting on the account,
 * never the login. Passwords are scrypt hashes (./password.ts); the key is AES-256-GCM encrypted
 * with an HMAC lookup (./crypto.ts), exactly as before.
 */
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db/client";
import { encryptSecret, keyLookup } from "./crypto";
import { dummyVerify, hashPassword, verifyPassword } from "./password";
import { createRateLimiter } from "./rate-limit";

export interface Account {
  id: string;
  name: string;
  username: string;
  hasKey: boolean;
  keyHint: string | null;
  xHandle: string | null;
  igHandle: string | null;
}

/** Sign-in throttles: per IP, per username, and a global ceiling that holds even if X-Forwarded-For is spoofed. */
export const signInLimits = {
  perIp: createRateLimiter({ capacity: 10, refillPerSecond: 1 / 60 }),
  perUser: createRateLimiter({ capacity: 5, refillPerSecond: 1 / 120 }),
  global: createRateLimiter({ capacity: 100, refillPerSecond: 1 }),
  /** Sign-ups: 10 per IP, one more every 2 minutes (shared Wi-Fi still works). */
  signUpPerIp: createRateLimiter({ capacity: 10, refillPerSecond: 1 / 120 }),
  reset() {
    this.perIp.reset();
    this.perUser.reset();
    this.global.reset();
    this.signUpPerIp.reset();
  },
};

/** Takes one sign-in token from every bucket that applies. False = slow down. */
export function allowSignIn(ip: string, username: string): boolean {
  // Take from all three so a blocked IP still drains the username bucket and vice versa.
  const a = signInLimits.perIp.take(ip);
  const b = signInLimits.perUser.take(username);
  const c = signInLimits.global.take("all");
  return a && b && c;
}

export function allowSignUp(ip: string): boolean {
  const a = signInLimits.signUpPerIp.take(ip);
  const b = signInLimits.global.take("all");
  return a && b;
}

/** Creates an account. Fails with "taken" when the username is in use. */
export async function createAccount(input: {
  name: string;
  username: string;
  password: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: "taken" }> {
  const t = schema.creators;
  const passwordHash = await hashPassword(input.password);
  const [row] = await db()
    .insert(t)
    .values({ name: input.name, username: input.username, passwordHash })
    .onConflictDoNothing({ target: t.username })
    .returning({ id: t.id });
  return row ? { ok: true, id: row.id } : { ok: false, error: "taken" };
}

/** The creator id for a username + password, or null. Same scrypt work whether or not the user exists. */
export async function verifyLogin(username: string, password: string): Promise<string | null> {
  const t = schema.creators;
  const [row] = await db()
    .select({ id: t.id, passwordHash: t.passwordHash })
    .from(t)
    .where(eq(t.username, username))
    .limit(1);
  if (!row?.passwordHash) return dummyVerify(password).then(() => null);
  return (await verifyPassword(password, row.passwordHash)) ? row.id : null;
}

/** The account behind a session, or null when it has no username (legacy) or does not exist. */
export async function loadAccount(creatorId: string): Promise<Account | null> {
  const t = schema.creators;
  const [row] = await db()
    .select({
      id: t.id,
      name: t.name,
      username: t.username,
      keyHint: t.monidKeyHint,
      lookup: t.monidKeyLookup,
      xHandle: t.xHandle,
      igHandle: t.igHandle,
    })
    .from(t)
    .where(eq(t.id, creatorId))
    .limit(1);
  if (!row?.username) return null;
  return {
    id: row.id,
    name: row.name ?? row.username,
    username: row.username,
    hasKey: row.lookup !== null,
    keyHint: row.keyHint,
    xHandle: row.xHandle,
    igHandle: row.igHandle,
  };
}

export type SaveKeyResult =
  { ok: true; creatorId: string; claimed: boolean } | { ok: false; error: "taken" | "gone" };

/**
 * Saves a (validated) Monid key and handles on the signed-in account, in one transaction.
 *
 * Legacy claim: accounts made before June had passwords were keyed by their Monid key alone.
 * If this key belongs to such an account (no password) and the signed-in account is new (no key
 * yet), the name, username and password move onto the old row, which keeps its drafts, voice and
 * Claude connection; sessions are re-pointed and the empty new row is deleted. The caller must
 * switch to the returned creatorId. A key already on an account with a password is refused.
 */
export async function saveMonidKey(input: {
  creatorId: string;
  monidApiKey: string;
  xHandle: string | null;
  igHandle: string | null;
}): Promise<SaveKeyResult> {
  const t = schema.creators;
  const lookup = keyLookup(input.monidApiKey);
  const keyFields = {
    monidKeyEnc: encryptSecret(input.monidApiKey),
    monidKeyHint: input.monidApiKey.slice(-4),
    monidKeyLookup: lookup,
    xHandle: input.xHandle,
    igHandle: input.igHandle,
    updatedAt: sql`now()`,
  };
  return db().transaction(async (tx) => {
    const [me] = await tx
      .select({
        id: t.id,
        name: t.name,
        username: t.username,
        passwordHash: t.passwordHash,
        lookup: t.monidKeyLookup,
      })
      .from(t)
      .where(eq(t.id, input.creatorId))
      .for("update");
    if (!me) return { ok: false, error: "gone" } as const;

    const [owner] = await tx
      .select({ id: t.id, passwordHash: t.passwordHash })
      .from(t)
      .where(eq(t.monidKeyLookup, lookup))
      .for("update");

    if (!owner || owner.id === me.id) {
      await tx.update(t).set(keyFields).where(eq(t.id, me.id));
      return { ok: true, creatorId: me.id, claimed: false } as const;
    }
    if (owner.passwordHash !== null || me.lookup !== null) {
      return { ok: false, error: "taken" } as const;
    }

    // Claim the legacy row. Order matters: sessions first, then free the username, then move it.
    await tx
      .update(schema.sessions)
      .set({ creatorId: owner.id })
      .where(eq(schema.sessions.creatorId, me.id));
    await tx.delete(t).where(eq(t.id, me.id));
    await tx
      .update(t)
      .set({
        ...keyFields,
        name: me.name,
        username: me.username,
        passwordHash: me.passwordHash,
      })
      .where(eq(t.id, owner.id));
    return { ok: true, creatorId: owner.id, claimed: true } as const;
  });
}

/** Updates only the handles (settings without a new key). */
export async function saveHandles(
  creatorId: string,
  handles: { xHandle: string | null; igHandle: string | null },
): Promise<void> {
  await db()
    .update(schema.creators)
    .set({ ...handles, updatedAt: sql`now()` })
    .where(eq(schema.creators.id, creatorId));
}
