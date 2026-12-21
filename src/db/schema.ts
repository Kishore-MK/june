/**
 * Postgres schema (Neon in production, postgres:17 locally). See plans/04-memory-and-data.md.
 * Every creator-owned row carries creator_id, and every query filters by it.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Metrics, VoiceProfile } from "@/core/contracts";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const creators = pgTable("creators", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Display name the creator chose at sign-up (1–60 characters). Null only for legacy rows. */
  name: text("name"),
  /** Sign-in name, stored lowercase (3–24 of a-z 0-9 _ .). Null only for legacy rows. */
  username: text("username").unique(),
  /** scrypt hash string from src/auth/password.ts ("scrypt$ln=17,r=8,p=1$<salt>$<hash>"). */
  passwordHash: text("password_hash"),
  xHandle: text("x_handle"),
  igHandle: text("ig_handle"),
  /**
   * AES-256-GCM ciphertext of the creator's Monid API key ("v1:<iv>:<tag>:<data>", base64 parts).
   * A data setting, not the login: null until the creator adds it in Finish setup.
   */
  monidKeyEnc: text("monid_key_enc"),
  /** Last 4 characters only, to show "key ending in …abcd". */
  monidKeyHint: text("monid_key_hint"),
  /** HMAC-SHA256(JUNE_ENC_KEY, key), hex. One Monid key belongs to one June account. */
  monidKeyLookup: text("monid_key_lookup").unique(),
  /**
   * Onboarding answers from the dashboard (what they post about, audience, goal, cadence, tone,
   * main platform). Shape: OnboardingAnswers in src/site/onboarding/schema.ts. Null until answered.
   */
  onboarding: jsonb("onboarding").$type<Record<string, unknown>>(),
  /**
   * Numbers June worked out from the creator's own recent posts (cadence, best days and hours,
   * length, hashtags, top posts per platform). Computed server-side, never by an LLM.
   */
  profileStats: jsonb("profile_stats").$type<Record<string, unknown>>(),
  profileUpdatedAt: timestamp("profile_updated_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Signed-in browser sessions (dashboard and /authorize). Server-side, so sign-out really revokes. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** sha256 (hex) of the random 32-byte cookie token; the token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_creator_idx").on(t.creatorId)],
);

// ---------- OAuth (we are the authorization server for Claude / ChatGPT) ----------

export const oauthClients = pgTable("oauth_clients", {
  /** DCR: random id we issued. CIMD: the client's metadata document URL. */
  clientId: text("client_id").primaryKey(),
  kind: text("kind", { enum: ["dcr", "cimd"] }).notNull(),
  clientName: text("client_name"),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
});

export const oauthCodes = pgTable("oauth_codes", {
  /** sha256 of the authorization code; the code itself is never stored. */
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull(),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => creators.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope"),
  resource: text("resource"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    /** sha256 of the opaque token. */
    tokenHash: text("token_hash").primaryKey(),
    kind: text("kind", { enum: ["access", "refresh"] }).notNull(),
    clientId: text("client_id").notNull(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    scope: text("scope"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("oauth_tokens_creator_idx").on(t.creatorId)],
);

// ---------- Memory ----------

export const voiceProfiles = pgTable("voice_profiles", {
  creatorId: uuid("creator_id")
    .primaryKey()
    .references(() => creators.id, { onDelete: "cascade" }),
  profile: jsonb("profile").$type<VoiceProfile>().notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rules = pgTable(
  "rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    status: text("status", { enum: ["proposed", "active", "rejected", "removed"] }).notNull(),
    observationKey: text("observation_key"),
    evidence: jsonb("evidence").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    index("rules_creator_idx").on(t.creatorId, t.status),
    // One decision per observation per creator, so a rejected pattern is never proposed again.
    uniqueIndex("rules_creator_observation_uq")
      .on(t.creatorId, t.observationKey)
      .where(sql`${t.observationKey} is not null`),
  ],
);

export const drafts = pgTable(
  "drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    xText: text("x_text").notNull(),
    igCaption: text("ig_caption").notNull(),
    /** Instagram Reel plan (hook, shots, on-screen text, audio) for Higgsfield; null for older drafts. */
    reel: jsonb("reel").$type<Record<string, unknown>>(),
    /** Link to the finished Reel video once Claude made it (e.g. with Higgsfield). http(s) only. */
    videoUrl: text("video_url"),
    trend: text("trend").notNull(),
    why: text("why").notNull(),
    score: integer("score").notNull(),
    status: text("status", {
      enum: ["shown", "opened_x", "copied_ig", "killed", "posted"],
    }).notNull(),
    /** sha256(creatorId + xText + igCaption): the same draft shown twice is stored once. */
    idemKey: text("idem_key").notNull(),
    matchedPlatform: text("matched_platform", { enum: ["x", "instagram"] }),
    matchedPostId: text("matched_post_id"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("drafts_idem_uq").on(t.idemKey),
    index("drafts_creator_idx").on(t.creatorId, t.createdAt),
  ],
);

/** Latest snapshot of each of the creator's own posts (upserted on every fetch). */
export const posts = pgTable(
  "posts",
  {
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    platform: text("platform", { enum: ["x", "instagram"] }).notNull(),
    postId: text("post_id").notNull(),
    url: text("url"),
    text: text("text").notNull(),
    kind: text("kind").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    metrics: jsonb("metrics").$type<Metrics>().notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.creatorId, t.platform, t.postId] }),
    index("posts_creator_time_idx").on(t.creatorId, t.platform, t.postedAt),
  ],
);

// ---------- Monid ----------

/** Response cache for public data, keyed by sha256(provider + endpoint + input). */
export const monidCache = pgTable("monid_cache", {
  key: text("key").primaryKey(),
  provider: text("provider").notNull(),
  endpoint: text("endpoint").notNull(),
  response: jsonb("response").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every Monid run we start for a creator, so June can show what it spent of their credit. */
export const monidCalls = pgTable(
  "monid_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    endpoint: text("endpoint").notNull(),
    status: text("status").notNull(),
    runId: text("run_id"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
    cached: boolean("cached").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("monid_calls_creator_idx").on(t.creatorId, t.createdAt)],
);
