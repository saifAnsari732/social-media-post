import clientPromise from "@/lib/mongodb";
import { redactSecrets } from "./crypto";

/**
 * Postflyr Security Telemetry, Rate Limiting, Brute-Force Protection & Abuse Detection
 */

const rateBuckets = new Map();
const idempotencyStore = new Map();

export function getClientIp(req) {
  if (!req?.headers) return "127.0.0.1";
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip") || "127.0.0.1";
}

export function getUserAgent(req) {
  return req?.headers?.get("user-agent") || "Unknown Client";
}

export function parseDeviceLabel(ua = "") {
  const s = String(ua);
  const browser = /Edg/i.test(s)
    ? "Edge"
    : /Chrome/i.test(s)
      ? "Chrome"
      : /Firefox/i.test(s)
        ? "Firefox"
        : /Safari/i.test(s)
          ? "Safari"
          : "API / Client";
  const os = /Windows/i.test(s)
    ? "Windows"
    : /Mac OS/i.test(s)
      ? "macOS"
      : /Linux/i.test(s)
        ? "Linux"
        : /Android/i.test(s)
          ? "Android"
          : /iPhone|iPad/i.test(s)
            ? "iOS"
            : "Unknown OS";
  return `${browser} on ${os}`;
}

/**
 * Sliding-window in-memory rate limiter
 */
export function checkRateLimit(key, { maxRequests = 60, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const windowStart = now - windowMs;
  const timestamps = (rateBuckets.get(key) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, timestamps);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);

  // Prevent unbounded memory growth
  if (rateBuckets.size > 10000) {
    for (const [k, list] of rateBuckets.entries()) {
      if (!list.length || list[list.length - 1] < windowStart) {
        rateBuckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    retryAfterSec: 0
  };
}

export function resetRateLimitsForTest() {
  rateBuckets.clear();
  idempotencyStore.clear();
}

/**
 * Centralized Security Event Logger (persisted in `security_events` collection)
 */
export async function logSecurityEvent({
  type,
  severity = "INFO", // INFO | LOW | MEDIUM | HIGH | CRITICAL
  userId = null,
  email = null,
  organizationId = null,
  ip = null,
  userAgent = null,
  message = "",
  details = {}
}) {
  try {
    const client = await clientPromise;
    const db = client.db("postfly");
    const event = {
      eventId: `sec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      type: type || "SECURITY_EVENT",
      severity,
      userId,
      email: email ? String(email).toLowerCase().trim() : null,
      organizationId,
      ip: ip || "unknown",
      userAgent: userAgent || "unknown",
      message,
      details: redactSecrets(details),
      timestamp: new Date().toISOString()
    };
    await db.collection("security_events").insertOne(event);
    return event;
  } catch (err) {
    console.error("[SecurityEvent] Failed to persist:", err?.message);
    return null;
  }
}

/**
 * Check if IP is blocked by Super Admin Security Center
 */
export async function isIpBlocked(ip) {
  if (!ip || ip === "unknown") return false;
  try {
    const client = await clientPromise;
    const db = client.db("postfly");
    const record = await db.collection("blocked_ips").findOne({ ip, active: true });
    if (!record) return false;
    if (record.expiresAt && new Date(record.expiresAt) < new Date()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Brute-force login lockout: max 5 failed attempts per email+IP in 15 minutes
 */
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

export async function checkLoginLockout(email, ip) {
  const cleanEmail = String(email || "").toLowerCase().trim();
  const windowIso = new Date(Date.now() - LOCKOUT_WINDOW_MS).toISOString();
  try {
    const client = await clientPromise;
    const db = client.db("postfly");
    const recentFailures = await db
      .collection("security_events")
      .find({
        type: "FAILED_LOGIN",
        email: cleanEmail,
        timestamp: { $gte: windowIso }
      })
      .toArray();

    if (recentFailures.length >= LOCKOUT_MAX_ATTEMPTS) {
      return {
        locked: true,
        attempts: recentFailures.length,
        retryAfterSec: 900
      };
    }
    return { locked: false, attempts: recentFailures.length, retryAfterSec: 0 };
  } catch {
    return { locked: false, attempts: 0, retryAfterSec: 0 };
  }
}

/**
 * Suspicious Login & Unusual IP Detection
 */
export async function evaluateSuspiciousLogin({ user, ip, userAgent }) {
  if (!user?.userId) return { suspicious: false, reasons: [] };
  const reasons = [];

  try {
    const client = await clientPromise;
    const db = client.db("postfly");

    const previousSessions = await db
      .collection("sessions")
      .find({ userId: user.userId })
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray();

    if (previousSessions.length > 0) {
      const knownIps = new Set(previousSessions.map((s) => s.ip).filter(Boolean));
      const knownUas = new Set(previousSessions.map((s) => s.userAgent).filter(Boolean));

      if (ip && knownIps.size > 0 && !knownIps.has(ip)) {
        reasons.push(`New IP address detected (${ip})`);
      }
      if (userAgent && knownUas.size > 0 && !knownUas.has(userAgent)) {
        reasons.push("New browser/device fingerprint detected");
      }

      // Check rapid multi-IP activity in last 30 minutes
      const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const recentIps = new Set(
        previousSessions
          .filter((s) => s.createdAt >= thirtyMinsAgo)
          .map((s) => s.ip)
          .filter(Boolean)
      );
      if (ip) recentIps.add(ip);
      if (recentIps.size >= 3) {
        reasons.push(`Unusual multi-IP login burst (${recentIps.size} distinct IPs in 30m)`);
        await logSecurityEvent({
          type: "UNUSUAL_IP_ACTIVITY",
          severity: "HIGH",
          userId: user.userId,
          email: user.email,
          organizationId: user.organizationId || null,
          ip,
          userAgent,
          message: `Unusual IP burst for ${user.email}: ${Array.from(recentIps).join(", ")}`,
          details: { distinctIps: Array.from(recentIps) }
        });
      }
    }

    if (reasons.length > 0) {
      await logSecurityEvent({
        type: "SUSPICIOUS_LOGIN",
        severity: reasons.length > 1 ? "HIGH" : "MEDIUM",
        userId: user.userId,
        email: user.email,
        organizationId: user.organizationId || null,
        ip,
        userAgent,
        message: `Suspicious login detected for ${user.email}: ${reasons.join("; ")}`,
        details: { reasons }
      });
    }
  } catch (err) {
    console.error("[SuspiciousLogin] Evaluation failed:", err?.message);
  }

  return { suspicious: reasons.length > 0, reasons };
}

/**
 * Idempotency helper for sensitive mutating API operations
 */
export function getIdempotentResponse(key) {
  if (!key) return null;
  const entry = idempotencyStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    idempotencyStore.delete(key);
    return null;
  }
  return entry.response;
}

export function setIdempotentResponse(key, response, ttlMs = 10 * 60 * 1000) {
  if (!key) return;
  idempotencyStore.set(key, { response, expiresAt: Date.now() + ttlMs });
}
