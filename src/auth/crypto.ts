/**
 * Small crypto helpers for the auth workstream (plans/05-auth-and-security.md#secrets).
 * Everything here uses node:crypto only. Nothing in this file logs or returns a plaintext secret
 * in an error message.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "@/env";

const FORMAT = "v1";
const IV_BYTES = 12; // 96-bit nonce, the recommended size for GCM
const TAG_BYTES = 16;

/** The 32-byte master key from JUNE_ENC_KEY (base64). Throws a readable error if it is malformed. */
function masterKey(): Buffer {
  const key = Buffer.from(env().JUNE_ENC_KEY, "base64");
  if (key.length !== 32) {
    throw new Error("JUNE_ENC_KEY must be 32 random bytes, base64-encoded");
  }
  return key;
}

/**
 * A purpose-bound 32-byte key derived from JUNE_ENC_KEY with HKDF-SHA256, so the AES key, the
 * lookup HMAC key and the form-signing key are never the same bytes.
 */
export function subkey(purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", masterKey(), Buffer.alloc(0), `june/${purpose}`, 32));
}

/** AES-256-GCM encrypt. Output: `v1:<iv>:<tag>:<ciphertext>`, each part base64. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [FORMAT, iv.toString("base64"), tag.toString("base64"), data.toString("base64")].join(":");
}

/** Reverses encryptSecret. Throws (without echoing the input) if the value was tampered with. */
export function decryptSecret(value: string): string {
  const parts = value.split(":");
  if (parts.length !== 4 || parts[0] !== FORMAT) {
    throw new Error("Encrypted secret has an unknown format");
  }
  const iv = Buffer.from(parts[1] ?? "", "base64");
  const tag = Buffer.from(parts[2] ?? "", "base64");
  const data = Buffer.from(parts[3] ?? "", "base64");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error("Encrypted secret is malformed");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("Encrypted secret failed authentication");
  }
}

/**
 * Deterministic lookup value for a secret (hex HMAC-SHA256), so a returning Monid key finds its
 * creator without decrypting every row. Keyed with a subkey of JUNE_ENC_KEY.
 */
export function keyLookup(secret: string): string {
  return createHmac("sha256", subkey("monid-key-lookup/v1")).update(secret, "utf8").digest("hex");
}

/** Hex SHA-256. Used to store codes and tokens as hashes only. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** URL-safe random token (base64url, no padding). 32 bytes = 256 bits by default. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Constant-time string comparison (false for different lengths). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** PKCE S256 transform (RFC 7636 §4.2): BASE64URL(SHA256(ASCII(code_verifier))). */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

/** HMAC-SHA256 signature (base64url) of `value` under the subkey for `purpose`. */
export function sign(purpose: string, value: string): string {
  return createHmac("sha256", subkey(purpose)).update(value, "utf8").digest("base64url");
}
