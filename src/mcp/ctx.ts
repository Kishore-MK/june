/**
 * What every tool handler receives. Handlers are pure async functions over a ToolCtx, so tests
 * inject a real or fake db, a fake Monid client, fake card functions and a fake loadCreator.
 * `creatorId` always comes from the verified token (auth), never from tool input.
 */
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { LoadedCreator } from "@/auth";
import type { CardMeta } from "@/core/contracts";
import type * as schema from "@/db/schema";
import type { MonidClient, MonidCtx } from "@/monid";

export type JuneDb = PostgresJsDatabase<typeof schema>;

/** What auth's `loadCreator(creatorId)` returns. `monidApiKey` is decrypted: never log or return it. */
export type CreatorRecord = LoadedCreator;

/** The server half of the card (src/card). */
export interface CardFns {
  draftsToOpenUI(meta: Omit<CardMeta, "openui">): string;
  validateOpenUI(code: string): { ok: true } | { ok: false; errors: string[] };
  uiGuide(): string;
}

export interface ToolDeps {
  db: JuneDb;
  /** auth's loadCreator: throws (with a reconnect hint, never the key) for an unknown creator. */
  loadCreator(creatorId: string): Promise<CreatorRecord | null>;
  monidFor(ctx: MonidCtx): MonidClient;
  /** Whether the creator connected Monid in the dashboard (src/connect). Defaults to isConnected. */
  monidConnected?(creatorId: string): Promise<boolean>;
  card: CardFns;
  now(): Date;
  /** This deployment's web dashboard URL, linked from the card (`<base>/dashboard`). */
  dashboardUrl(): string;
}

export interface ToolCtx extends ToolDeps {
  creatorId: string;
}

// ---------- Results ----------

export type TextBlock = { type: "text"; text: string };

// Type aliases, not interfaces: the SDK's CallToolResult has an index signature, which object
// literal types satisfy and interfaces do not.
export type ToolSuccess<T> = {
  structuredContent: T;
  content: TextBlock[];
  _meta?: Record<string, unknown>;
  isError?: false;
};

export type ToolFailure = {
  isError: true;
  content: TextBlock[];
};

export type ToolResult<T> = ToolSuccess<T> | ToolFailure;

export function ok<T>(structuredContent: T, text: string, meta?: Record<string, unknown>) {
  const result: ToolSuccess<T> = { structuredContent, content: [{ type: "text", text }] };
  if (meta) result._meta = meta;
  return result;
}

/** An error result. `message` must say how to fix the call (Anthropic: actionable errors). */
export function fail(message: string): ToolFailure {
  return { isError: true, content: [{ type: "text", text: message }] };
}

export const RECONNECT =
  "June can't find this creator's account. Ask the creator to reconnect June in Claude's connector settings, then call the tool again.";
