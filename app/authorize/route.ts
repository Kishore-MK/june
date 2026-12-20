import { createAuthorizeHandlers } from "@/auth/authorize";
import { authorizeLimiter } from "@/auth/rate-limit";
import { validateMonidKey } from "@/monid";

// The one-box sign-in page (GET) and its form submission (POST). See plans/05.
const handlers = createAuthorizeHandlers({
  validateKey: (apiKey) => validateMonidKey(apiKey),
  limiter: authorizeLimiter,
});

export const GET = handlers.GET;
export const POST = handlers.POST;
