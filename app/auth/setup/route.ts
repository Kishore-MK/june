import { validateMonidKey } from "@/monid";
import { createSetupHandler } from "@/site/auth/handlers";

/** Finish setup and settings: save the Monid key (checked with Monid) and the handles. */
export const POST = createSetupHandler({ validateKey: (apiKey) => validateMonidKey(apiKey) });
