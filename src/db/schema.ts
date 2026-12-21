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
  /** Format picks, the default format and saved frames. Shape: ContentFormats (contracts.ts). */
  contentFormats: jsonb("content_formats").$type<Record<string, unknown>>(),
  /** The last june_research run: { at, urls[] }, for june_show's references check (plans/13). */
  lastResearch: jsonb("last_research").$type<{ at: string; urls: string[] }>(),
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
    /** The X post; "" when the idea is not for X (the creator has no X handle). */
    xText: text("x_text").notNull(),
    /** The Instagram caption (a Reel's caption); "" when the idea is not for Instagram. */
    igCaption: text("ig_caption").notNull(),
    /** Instagram Reel plan (hook, shots, on-screen text, audio) for Higgsfield; null for older drafts. */
    reel: jsonb("reel").$type<Record<string, unknown>>(),
    /** What to make (plans/13): demo_video, podcast_clip, ... text. Null on older drafts. */
    format: text("format"),
    /** The idea's plan: { video } or { image } (VideoPlan / ImagePlan). Null for text and older drafts. */
    plan: jsonb("plan").$type<Record<string, unknown>>(),
    /** What June made on Higgsfield: MediaItem[] (contracts.ts). Null until something is made. */
    media: jsonb("media").$type<Record<string, unknown>[]>(),
    /** Link to the finished Reel video once Claude made it (e.g. with Higgsfield). http(s) only. */
    videoUrl: text("video_url"),
    /** Higgsfield job id while June makes this Reel on the creator's Higgsfield account. */
    reelJobId: text("reel_job_id"),
    /** Where the Reel job is: queued, running, done or failed. Null until "Make this Reel". */
    reelStatus: text("reel_status", { enum: ["queued", "running", "done", "failed"] }),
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

/** Services a creator can connect to June from the dashboard (June signs in to their MCP servers). */
export const CONNECT_PROVIDERS = ["monid", "higgsfield"] as const;
export type ConnectProvider = (typeof CONNECT_PROVIDERS)[number];

/**
 * June's own OAuth client registration at another MCP server's authorization server
 * (dynamic client registration). One row per provider and redirect URI.
 */
export const mcpClients = pgTable(
  "mcp_clients",
  {
    provider: text("provider", { enum: CONNECT_PROVIDERS }).notNull(),
    redirectUri: text("redirect_uri").notNull(),
    clientId: text("client_id").notNull(),
    /** AES-256-GCM ciphertext (src/auth/crypto.ts), null for public clients. */
    clientSecretEnc: text("client_secret_enc"),
    /** The registration response, minus any secret. */
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.redirectUri] })],
);

/** A creator's sign-in to Monid or Higgsfield, made from the June dashboard. Tokens are encrypted. */
export const connections = pgTable(
  "connections",
  {
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: CONNECT_PROVIDERS }).notNull(),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    scope: text("scope"),
    /** What to show in the dashboard, such as the account email or name. Never a token. */
    accountLabel: text("account_label"),
    /** Provider workspace June acts in (Monid x-workspace-id, Higgsfield workspace), if any. */
    workspaceId: text("workspace_id"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.creatorId, t.provider] })],
);

/** Pending dashboard sign-ins to Monid or Higgsfield (OAuth state + PKCE verifier). Short-lived. */
export const connectStates = pgTable("connect_states", {
  /** sha256 of the state value sent to the provider. */
  stateHash: text("state_hash").primaryKey(),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => creators.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: CONNECT_PROVIDERS }).notNull(),
  codeVerifierEnc: text("code_verifier_enc").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  /** Same-origin path to return to afterwards, such as /dashboard. */
  returnTo: text("return_to").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});
