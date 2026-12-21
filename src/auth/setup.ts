/**
 * The handles step, shared by Finish setup (/auth/setup), Settings and /authorize. New accounts give
 * no Monid key: Claude reads their posts through the creator's own Monid connector.
 *
 * Legacy only: accounts made before that may still paste an old Monid key in Settings to move their
 * history onto their login (parseLegacyKey + checkKey + saveMonidKey). The key is checked with
 * Monid's free whoami call under a timeout and never echoed back in an error.
 */
import { Handle } from "@/core/contracts";

export type ValidateKey = (apiKey: string) => Promise<{ ok: true } | { ok: false; reason: string }>;

export type SetupError =
  | "key_missing"
  | "key_format"
  | "key_rejected"
  | "key_taken"
  | "monid"
  | "handles"
  | "x_format"
  | "ig_format";

export interface HandlesInput {
  xHandle: string | null;
  igHandle: string | null;
  /** "I'm just starting / no posts yet": no handle needed. */
  startingFresh: boolean;
}

export type HandlesError = "handles" | "x_format" | "ig_format";

/** X and/or Instagram handle, or "starting fresh". Form fields: x_handle, ig_handle, starting_fresh=on. */
export function parseHandles(
  body: URLSearchParams,
): { ok: true; value: HandlesInput } | { ok: false; errors: HandlesError[] } {
  const x = parseHandle(body.get("x_handle") ?? "");
  const ig = parseHandle(body.get("ig_handle") ?? "");
  const startingFresh = body.get("starting_fresh") === "on";
  const errors: HandlesError[] = [];
  if (x.error) errors.push("x_format");
  if (ig.error) errors.push("ig_format");
  if (!x.error && !ig.error && !x.value && !ig.value && !startingFresh) errors.push("handles");
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { xHandle: x.value, igHandle: ig.value, startingFresh } };
}

/** Legacy claim (Settings): just the old key. */
export function parseLegacyKey(
  body: URLSearchParams,
): { ok: true; key: string } | { ok: false; error: "key_missing" | "key_format" } {
  const key = (body.get("monid_key") ?? "").trim();
  if (!key) return { ok: false, error: "key_missing" };
  if (key.length < 8 || key.length > 512 || /\s/.test(key))
    return { ok: false, error: "key_format" };
  return { ok: true, key };
}

export interface SetupInput {
  /** Empty string = keep the current key (settings only). */
  key: string;
  xHandle: string | null;
  igHandle: string | null;
}

/** Handle field: empty means "not given"; otherwise it must pass the shared Handle schema. */
export function parseHandle(raw: string): { value: string | null; error?: true } {
  if (!raw.trim() || raw.trim() === "@") return { value: null };
  const parsed = Handle.safeParse(raw);
  return parsed.success ? { value: parsed.data } : { value: null, error: true };
}

/** Validates the form fields. `keyRequired` is false only on settings (blank keeps the old key). */
export function parseSetup(
  body: URLSearchParams,
  keyRequired: boolean,
): { ok: true; value: SetupInput } | { ok: false; errors: SetupError[] } {
  const key = (body.get("monid_key") ?? "").trim();
  const x = parseHandle(body.get("x_handle") ?? "");
  const ig = parseHandle(body.get("ig_handle") ?? "");
  const errors: SetupError[] = [];
  if (!key) {
    if (keyRequired) errors.push("key_missing");
  } else if (key.length < 8 || key.length > 512 || /\s/.test(key)) {
    errors.push("key_format");
  }
  if (x.error) errors.push("x_format");
  if (ig.error) errors.push("ig_format");
  if (!x.error && !ig.error && !x.value && !ig.value) errors.push("handles");
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { key, xHandle: x.value, igHandle: ig.value } };
}

/** Asks Monid whether the key works. "monid" = we could not reach Monid in time. */
export async function checkKey(
  validateKey: ValidateKey,
  key: string,
  timeoutMs: number,
): Promise<"ok" | "key_rejected" | "monid"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const check = await Promise.race([
      validateKey(key),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      }),
    ]);
    return check.ok ? "ok" : "key_rejected";
  } catch {
    return "monid";
  } finally {
    clearTimeout(timer);
  }
}

const HANDLE_RULE = "Use letters, numbers, dots or underscores (up to 30).";

/** Plain words for every setup error. Never includes the key. */
export const SETUP_MESSAGES: Record<SetupError, string> = {
  key_missing: "Paste your old Monid key.",
  key_format: "That doesn't look like a Monid key. Copy it again from app.monid.ai.",
  key_rejected: "Monid didn't accept this key. Check it at app.monid.ai and paste it again.",
  key_taken: "This Monid key is already on another June account.",
  monid:
    "We couldn't reach Monid just now. Nothing is wrong with your details. Try again in a moment.",
  handles: "Add your X or Instagram handle, or tick “I’m just starting”.",
  x_format: HANDLE_RULE,
  ig_format: HANDLE_RULE,
};

/** Which form field an error belongs to. */
export function setupField(code: SetupError): "key" | "handles" | "x" | "ig" | "form" {
  if (code === "monid") return "form";
  if (code === "handles") return "handles";
  if (code === "x_format") return "x";
  if (code === "ig_format") return "ig";
  return "key";
}
