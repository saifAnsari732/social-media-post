import crypto from "crypto";

/**
 * Postflyr Enterprise Cryptography & Secrets Manager
 * - AES-256-GCM authenticated encryption at rest with key versioning & rotation
 * - HMAC-SHA256 signing & timing-safe verification
 * - Secrets registry with emergency revocation & access auditing
 * - SSRF URL validation (blocks loopback, private RFC1918, link-local/metadata IPs)
 * - Log/error secret redaction
 */

const ENC_PREFIX = "enc:";
const revokedSecretNames = new Set();
const secretAccessAuditBuffer = [];

// Ephemeral fallback key ONLY for local dev/test when env var is absent.
// In production, ENCRYPTION_MASTER_KEY and SESSION_SIGNING_SECRET MUST be set.
let ephemeralDevKey = null;
function getDevFallbackKey(purpose) {
  if (process.env.NODE_ENV === "production") {
    throw new Error(`CRITICAL SECURITY CONFIGURATION ERROR: Missing required secret for ${purpose} in production.`);
  }
  if (!ephemeralDevKey) {
    // Deterministic per-process random key (never hardcoded in source)
    ephemeralDevKey = crypto.randomBytes(32);
  }
  return crypto.createHash("sha256").update(ephemeralDevKey).update(purpose).digest();
}

function deriveKeyBuffer(rawKey) {
  if (!rawKey || typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  return crypto.createHash("sha256").update(trimmed, "utf8").digest();
}

function getKeyRing() {
  const activeKeyId = process.env.ENCRYPTION_KEY_ID || "v1";
  const masterRaw = process.env.ENCRYPTION_MASTER_KEY || process.env.TOKEN_ENCRYPTION_KEY || "";
  const activeKey = masterRaw ? deriveKeyBuffer(masterRaw) : getDevFallbackKey("encryption-master");

  const ring = new Map();
  ring.set(activeKeyId, activeKey);

  // Support key rotation via ENCRYPTION_LEGACY_KEYS="v0:oldsecret,v1:prevsecret"
  const legacyRaw = process.env.ENCRYPTION_LEGACY_KEYS || "";
  if (legacyRaw) {
    for (const pair of legacyRaw.split(",")) {
      const idx = pair.indexOf(":");
      if (idx > 0) {
        const kid = pair.slice(0, idx).trim();
        const secret = pair.slice(idx + 1).trim();
        if (kid && secret) {
          ring.set(kid, deriveKeyBuffer(secret));
        }
      }
    }
  }

  return { activeKeyId, activeKey, ring };
}

export function getEncryptionKeyStatus() {
  const activeKeyId = process.env.ENCRYPTION_KEY_ID || "v1";
  const hasExplicitMasterKey = Boolean(process.env.ENCRYPTION_MASTER_KEY || process.env.TOKEN_ENCRYPTION_KEY);
  const legacyCount = (process.env.ENCRYPTION_LEGACY_KEYS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean).length;

  return {
    activeKeyId,
    hasExplicitMasterKey,
    legacyKeyCount: legacyCount,
    algorithm: "AES-256-GCM",
    revokedSecretsCount: revokedSecretNames.size
  };
}

export function encryptSecret(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === "") return "";
  const str = String(plaintext);
  if (str.startsWith(ENC_PREFIX)) return str; // Already encrypted

  const { activeKeyId, activeKey } = getKeyRing();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", activeKey, iv);
  const ciphertext = Buffer.concat([cipher.update(str, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENC_PREFIX}${activeKeyId}:${iv.toString("base64url")}:${authTag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptSecret(payload) {
  if (!payload || typeof payload !== "string") return "";
  if (!payload.startsWith(ENC_PREFIX)) {
    // Legacy plaintext value in DB prior to migration
    return payload;
  }

  const body = payload.slice(ENC_PREFIX.length);
  const parts = body.split(":");
  if (parts.length !== 4) {
    throw new Error("Malformed encrypted payload");
  }

  const [keyId, ivB64, tagB64, ctB64] = parts;
  const { ring } = getKeyRing();
  const key = ring.get(keyId);
  if (!key) {
    throw new Error(`Unknown encryption key version: ${keyId}`);
  }

  const iv = Buffer.from(ivB64, "base64url");
  const authTag = Buffer.from(tagB64, "base64url");
  const ciphertext = Buffer.from(ctB64, "base64url");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export function isEncryptedValue(val) {
  return typeof val === "string" && val.startsWith(ENC_PREFIX);
}

export function getSessionSigningKey() {
  const raw = process.env.SESSION_SIGNING_SECRET || process.env.JWT_SECRET || "";
  if (raw) return deriveKeyBuffer(raw);
  return getDevFallbackKey("session-signing");
}

export function hmacSign(data, keyBuffer = null) {
  const key = keyBuffer || getSessionSigningKey();
  return crypto.createHmac("sha256", key).update(String(data)).digest("base64url");
}

export function hmacVerify(data, signature, keyBuffer = null) {
  if (!data || !signature) return false;
  const expected = hmacSign(data, keyBuffer);
  return timingSafeEqualStr(expected, signature);
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

export function generateSecureToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

/**
 * Secrets Manager accessor with emergency revocation & audit buffer
 */
export function getSecret(name, { required = false, caller = "system" } = {}) {
  if (revokedSecretNames.has(name)) {
    throw new Error(`Secret "${name}" has been revoked.`);
  }
  const value = process.env[name] || "";
  secretAccessAuditBuffer.push({
    secretName: name,
    caller,
    found: Boolean(value),
    timestamp: new Date().toISOString()
  });
  if (secretAccessAuditBuffer.length > 200) {
    secretAccessAuditBuffer.shift();
  }
  if (required && !value) {
    throw new Error(`Required secret "${name}" is not configured.`);
  }
  return value;
}

export function revokeSecret(name) {
  if (name) revokedSecretNames.add(String(name));
}

export function restoreSecret(name) {
  if (name) revokedSecretNames.delete(String(name));
}

export function getSecretAccessAudit() {
  return [...secretAccessAuditBuffer].reverse();
}

/**
 * Redacts tokens, secrets, passwords from objects before logging
 */
const SENSITIVE_KEY_PATTERN = /(password|secret|token|authorization|cookie|apikey|api_key|private_key|totp|backupcode)/i;

export function redactSecrets(input, depth = 0) {
  if (depth > 5 || input === null || input === undefined) return input;
  if (typeof input === "string") {
    if (input.startsWith("enc:")) return "[ENCRYPTED]";
    if (input.length > 24 && /^(EAA|ya29\.|ghp_|sk_|rzp_)/i.test(input)) return "[REDACTED_TOKEN]";
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item, depth + 1));
  }
  if (typeof input === "object") {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSecrets(v, depth + 1);
      }
    }
    return out;
  }
  return input;
}

/**
 * SSRF protection: validates outbound URLs before server-side fetch
 */
const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fc00:/i,
  /^fe80:/i,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /\.internal$/i,
  /\.local$/i
];

export function assertSafeExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Blocked disallowed URL scheme: ${parsed.protocol}`);
  }
  const hostname = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST_PATTERNS.some((re) => re.test(hostname))) {
    throw new Error(`SSRF blocked: private or internal host "${hostname}" is not allowed`);
  }
  return parsed.toString();
}
