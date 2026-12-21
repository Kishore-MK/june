import { isConnected } from "@/connect";

/**
 * The dashboard shows Finish setup until the creator gave a handle or said they're just starting.
 * Onboarding answers are optional: June learns the rest from the creator's posts.
 */
export function needsSetup(account: { ready: boolean; onboarding?: unknown | null }): boolean {
  return !account.ready;
}

/** Monid connected to June? Any failure (not built yet, DB hiccup) reads as "not connected". */
export async function monidConnected(creatorId: string): Promise<boolean> {
  try {
    return await isConnected(creatorId, "monid");
  } catch {
    return false;
  }
}
