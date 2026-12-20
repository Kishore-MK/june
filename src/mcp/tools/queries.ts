/**
 * Shared, creator-scoped queries. Every query here filters by creator_id.
 */
import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import type { VoiceProfile } from "@/core/contracts";
import { creators, rules, voiceProfiles } from "@/db/schema";
import type { JuneDb } from "../ctx";

/** Active rules shown to the model each visit (plans/04: at most 8, newest first). */
export const RULES_SHOWN = 8;
/** Hard cap on active rules per creator (plans/04). */
export const MAX_ACTIVE_RULES = 50;

export async function activeRules(
  db: JuneDb,
  creatorId: string,
  limit = RULES_SHOWN,
): Promise<{ id: string; text: string }[]> {
  return db
    .select({ id: rules.id, text: rules.text })
    .from(rules)
    .where(and(eq(rules.creatorId, creatorId), eq(rules.status, "active")))
    .orderBy(desc(sql`coalesce(${rules.decidedAt}, ${rules.createdAt})`), desc(rules.createdAt))
    .limit(limit);
}

export async function countActiveRules(db: JuneDb, creatorId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(rules)
    .where(and(eq(rules.creatorId, creatorId), eq(rules.status, "active")));
  return row?.n ?? 0;
}

/** Observation keys the creator already decided (accepted, rejected or later removed). */
export async function decidedKeys(db: JuneDb, creatorId: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: rules.observationKey })
    .from(rules)
    .where(
      and(
        eq(rules.creatorId, creatorId),
        isNotNull(rules.observationKey),
        ne(rules.status, "proposed"),
      ),
    );
  return new Set(rows.map((r) => r.key).filter((k): k is string => k !== null));
}

export async function loadVoice(db: JuneDb, creatorId: string): Promise<VoiceProfile | null> {
  const [row] = await db
    .select({ profile: voiceProfiles.profile })
    .from(voiceProfiles)
    .where(eq(voiceProfiles.creatorId, creatorId))
    .limit(1);
  return row?.profile ?? null;
}

export async function creatorHandles(
  db: JuneDb,
  creatorId: string,
): Promise<{ x: string | null; instagram: string | null } | null> {
  const [row] = await db
    .select({ x: creators.xHandle, instagram: creators.igHandle })
    .from(creators)
    .where(eq(creators.id, creatorId))
    .limit(1);
  return row ?? null;
}
