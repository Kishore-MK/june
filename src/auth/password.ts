/**
 * Passwords and account fields for June accounts (name + username + password).
 *
 * Hashing: scrypt from node:crypto with OWASP's first parameter set, N=2^17, r=8, p=1
 * (OWASP Password Storage Cheat Sheet, "scrypt"). Node refuses that by default because its
 * maxmem default is 32 MiB and scrypt needs about 128·N·r bytes (128 MiB here), so maxmem is
 * raised to twice that (Node.js crypto.scrypt docs, `maxmem`).
 * Stored as a self-describing string: `scrypt$ln=17,r=8,p=1$<salt b64>$<hash b64>`, so the
 * parameters can be raised later without breaking old hashes.
 *
 * Rules: NIST SP 800-63B-4 §3.1.1.2. A password used as the only factor must be at least 15
 * characters; allow at least 64; count each Unicode code point as one character; no composition
 * rules; compare the whole password against a blocklist of common, expected and context-specific
 * values (service name, username). NFC normalization before hashing.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

export const PASSWORD_MIN = 15;
export const PASSWORD_MAX = 128;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const NAME_MAX = 60;

const LN = 17; // N = 2^17
const R = 8;
const P = 1;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

function scrypt(password: string, salt: Buffer, ln: number, r: number, p: number): Promise<Buffer> {
  const N = 2 ** ln;
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, HASH_BYTES, { N, r, p, maxmem: 256 * N * r }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** NIST SP 800-63B-4 §3.1.1.2: normalize to NFC before hashing. */
function normalize(password: string): string {
  return password.normalize("NFC");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scrypt(normalize(password), salt, LN, R, P);
  return `scrypt$ln=${LN},r=${R},p=${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

const FORMAT =
  /^scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/;

/** Constant-time check of `password` against a stored hash. False for any malformed hash. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const m = FORMAT.exec(stored);
  if (!m) return false;
  const [ln, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Bounds keep a corrupted row from asking for gigabytes of memory.
  if (ln < 10 || ln > 20 || r < 1 || r > 16 || p < 1 || p > 16) return false;
  const salt = Buffer.from(m[4] ?? "", "base64");
  const want = Buffer.from(m[5] ?? "", "base64");
  if (salt.length < 8 || want.length !== HASH_BYTES) return false;
  const got = await scrypt(normalize(password), salt, ln, r, p);
  return timingSafeEqual(got, want);
}

let dummy: Promise<string> | undefined;

/**
 * Burns the same scrypt work as a real check, for an unknown username or a legacy account with no
 * password, so response time does not reveal which usernames exist. Always false.
 */
export async function dummyVerify(password: string): Promise<false> {
  dummy ??= hashPassword(randomBytes(24).toString("base64"));
  await verifyPassword(password, await dummy);
  return false;
}

// ---------- field rules ----------

export type FieldResult = { ok: true; value: string } | { ok: false; error: string };

const USERNAME = /^[a-z0-9_.]+$/;

/** 3–24 of a-z 0-9 _ . ; case-insensitive, so it is stored lowercase. */
export function parseUsername(raw: string): FieldResult {
  const value = raw.trim().replace(/^@/, "").toLowerCase();
  if (!value) return { ok: false, error: "Pick a username." };
  if (value.length < USERNAME_MIN || value.length > USERNAME_MAX) {
    return { ok: false, error: `Use ${USERNAME_MIN} to ${USERNAME_MAX} characters.` };
  }
  if (!USERNAME.test(value)) {
    return { ok: false, error: "Use letters, numbers, dots or underscores." };
  }
  return { ok: true, value };
}

/** 1–60 characters after trimming; no control characters. */
export function parseName(raw: string): FieldResult {
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value) return { ok: false, error: "Add your name." };
  if ([...value].length > NAME_MAX) return { ok: false, error: "Keep it under 60 characters." };
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(value)) return { ok: false, error: "Use plain text." };
  return { ok: true, value };
}

/**
 * Common and expected passwords of 15+ characters (shorter ones already fail the length rule).
 * Compared against the whole password, lowercased with spaces removed, per NIST (not substrings).
 */
const BLOCKLIST = new Set([
  "123456789012345",
  "1234567890123456",
  "12345678901234567890",
  "123456789987654321",
  "098765432109876",
  "111111111111111",
  "000000000000000",
  "qwertyuiopasdfg",
  "qwertyuiopasdfgh",
  "qwertyuiopasdfghjkl",
  "qwertyuiopasdfghjklzxcvbnm",
  "1qaz2wsx3edc4rfv",
  "1q2w3e4r5t6y7u8i",
  "zaq12wsxcde34rfv",
  "abcdefghijklmno",
  "abcdefghijklmnop",
  "abcdefghijklmnopqrstuvwxyz",
  "passwordpassword",
  "password12345678",
  "password123456789",
  "mypasswordispassword",
  "thisismypassword",
  "iloveyouiloveyou",
  "iloveyou12345678",
  "letmeinletmein1",
  "correcthorsebatterystaple",
  "trustno1trustno1",
  "welcome123456789",
  "administrator123",
  "qwerty123456789",
  "asdfghjklasdfghjkl",
  "junejunejunejune",
  "junepassword123",
  "mymonidpassword",
  "claudeclaudeclaude",
]);

/** A short unit repeated: "aaaaaaaaaaaaaaa", "abcabcabcabcabc", "12121212…". */
function isRepeated(value: string): boolean {
  for (let len = 1; len <= 4; len++) {
    const unit = value.slice(0, len);
    if (unit && unit.repeat(Math.ceil(value.length / len)).slice(0, value.length) === value) {
      return true;
    }
  }
  return false;
}

/** NIST SP 800-63B-4 §3.1.1.2 checks. `username` and `name` add context-specific words. */
export type PasswordResult =
  { ok: true; value: string } | { ok: false; code: "short" | "long" | "common"; error: string };

export function checkPassword(
  password: string,
  context: { username?: string; name?: string } = {},
): PasswordResult {
  const length = [...normalize(password)].length; // one Unicode code point = one character
  if (length < PASSWORD_MIN) {
    return {
      ok: false,
      code: "short",
      error: `Use at least ${PASSWORD_MIN} characters. A short phrase works.`,
    };
  }
  if (length > PASSWORD_MAX) {
    return { ok: false, code: "long", error: `Keep it under ${PASSWORD_MAX} characters.` };
  }
  const flat = normalize(password).toLowerCase().replace(/\s+/g, "");
  const words = [context.username, context.name, "june", "monid"]
    .map((w) => (w ?? "").toLowerCase().replace(/\s+/g, ""))
    .filter((w) => w.length > 0);
  // Derivatives of each word: itself, repeated, or followed by a counting run ("june123456789…").
  const isDerived = (w: string) => {
    if (!flat.startsWith(w)) return false;
    const rest = flat.slice(w.length);
    return (
      rest === "" ||
      rest.split(w).every((part) => part === "") ||
      /^(1234567890)*1?2?3?4?5?6?7?8?9?0?$/.test(rest)
    );
  };
  if (BLOCKLIST.has(flat) || isRepeated(flat) || words.some(isDerived)) {
    return {
      ok: false,
      code: "common",
      error: "That password is too easy to guess. Try a short phrase.",
    };
  }
  return { ok: true, value: password };
}
