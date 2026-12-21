import { validateMonidKey } from "@/monid";
import { createSignInHandler } from "@/site/dashboard/sign-in";

/** Sign in to the dashboard with the Monid key the creator connected June with. */
export const POST = createSignInHandler({ validateKey: (apiKey) => validateMonidKey(apiKey) });
