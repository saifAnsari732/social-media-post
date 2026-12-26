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
          if (ring.has(kid)) throw new Error("Duplicate encryption key version");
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
  /^localhost\.?$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./,
  /^2(2[4-9]|3\d|4\d|5[0-5])\./,
  /^::$/,
  /^::1$/,
  /^::ffff:/i,
  /^fc/i,
  /^fd/i,
  /^fe[89ab]/i,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^metadata(\.google\.internal)?\.?$/i,
  /\.internal\.?$/i,
  /\.local\.?$/i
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
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || PRIVATE_HOST_PATTERNS.some((re) => re.test(hostname))) {
    throw new Error(`SSRF blocked: private or internal host "${hostname}" is not allowed`);
  }
  return parsed.toString();
}

export function isPrivateIpAddress(rawIp) {
  const ip = String(rawIp || "").toLowerCase().trim().replace(/^\[|\]$/g, "").split("%")[0];
  if (!ip) return true;
  if (PRIVATE_HOST_PATTERNS.some((re) => re.test(ip))) return true;
  if (ip.includes(":")) {
    const mapped = /(?:^|:)ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) return isPrivateIpAddress(mapped[1]);
    if (/(?:^|:)ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(ip)) return true;
    const expanded = ip.split(":");
    const allZeroExceptLast = expanded.length === 8 && expanded.slice(0, 7).every((g) => /^0+$/.test(g));
    if (allZeroExceptLast && (/^0+$/.test(expanded[7]) || /^0*1$/.test(expanded[7]))) return true;
    if (/^(64:ff9b|2002|2001:0{0,4}|fc|fd|fe[89ab]|ff)/i.test(ip)) return true;
    return ip === "::" || ip === "::1";
  }
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * DNS-aware SSRF guard: blocks domains that resolve to private/loopback/link-local/metadata IPs
 * (prevents DNS rebinding / nip.io / internal-DNS SSRF bypasses).
 */
export async function assertSafeExternalUrlWithDns(rawUrl, lookupFn = null) {
  const safeUrl = assertSafeExternalUrl(rawUrl);
  const parsed = new URL(safeUrl);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isIpLiteral = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.includes(":");
  if (isIpLiteral) {
    if (isPrivateIpAddress(hostname)) {
      throw new Error(`SSRF blocked: private or internal IP "${hostname}" is not allowed`);
    }
    return safeUrl;
  }
  const resolver = lookupFn || (async (host) => {
    const dns = await import("node:dns/promises");
    return dns.lookup(host, { all: true, verbatim: true });
  });
  let addresses;
  try {
    addresses = await resolver(hostname);
  } catch {
    throw new Error(`SSRF blocked: unable to resolve host "${hostname}"`);
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error(`SSRF blocked: host "${hostname}" did not resolve to a public address`);
  }
  for (const entry of addresses) {
    const addr = typeof entry === "string" ? entry : entry?.address;
    if (isPrivateIpAddress(addr)) {
      throw new Error(`SSRF blocked: host "${hostname}" resolved to private or internal address`);
    }
  }
  return safeUrl;
}
