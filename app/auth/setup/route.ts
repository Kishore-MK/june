import { validateMonidKey } from "@/monid";
import { createSetupHandler } from "@/site/auth/handlers";

/**
 * Finish setup and Settings: handles (or "starting fresh") and onboarding answers. No Monid key.
 * validateKey is only used by the Settings "older June account" claim (legacy Monid key).
 */
export const POST = createSetupHandler({ validateKey: (apiKey) => validateMonidKey(apiKey) });
