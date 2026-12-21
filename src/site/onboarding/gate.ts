import { isConnected } from "@/connect";

/** The dashboard shows Finish setup until the handles step and the onboarding answers both exist. */
export function needsSetup(account: { ready: boolean; onboarding: unknown | null }): boolean {
  return !account.ready || account.onboarding === null;
}

/** Monid connected to June? Any failure (not built yet, DB hiccup) reads as "not connected". */
export async function monidConnected(creatorId: string): Promise<boolean> {
  try {
    return await isConnected(creatorId, "monid");
  } catch {
    return false;
  }
}
