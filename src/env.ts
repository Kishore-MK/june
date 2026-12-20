import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  /** 32 bytes, base64. */
  JUNE_ENC_KEY: z.string().min(40),
  JUNE_BASE_URL: z.string().url(),
  JUNE_DEV_AUTH: z.enum(["0", "1"]).default("0"),
});

let cached: z.infer<typeof Env> | undefined;

/** Validated server environment. Throws a readable error on first use if something is missing. */
export function env() {
  if (!cached) {
    const parsed = Env.safeParse(process.env);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
      throw new Error(`Missing or invalid environment variables: ${fields}`);
    }
    if (parsed.data.JUNE_DEV_AUTH === "1" && process.env.VERCEL_ENV === "production") {
      throw new Error("JUNE_DEV_AUTH must never be enabled in production");
    }
    cached = parsed.data;
  }
  return cached;
}

/** The exact connector URL creators add to Claude. Claude derives the card's sandbox domain from it. */
export function connectorUrl() {
  return `${env().JUNE_BASE_URL}/mcp`;
}
