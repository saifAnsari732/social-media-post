import { NextResponse } from "next/server";

/**
 * Postflyr Global Security Middleware
 * - OWASP Secure HTTP Headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy)
 * - API Versioning Header (X-API-Version)
 * - CORS Allowlisting
 * - Request Size Limit Enforcement (non-upload API endpoints)
 * - CSRF Origin / Referer Verification for state-changing API requests
 */

const ALLOWED_ORIGINS = new Set(
  (process.env.CORS_ALLOWED_ORIGINS || "https://postflyr.kisandigital.org,http://localhost:3000,http://localhost:3001")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
);

const MAX_JSON_API_BYTES = 2 * 1024 * 1024; // 2 MB for standard JSON API routes
const UPLOAD_PATH_PREFIXES = ["/api/upload", "/api/post"];
const CSRF_EXEMPT_PREFIXES = ["/api/webhook/", "/api/razorpay/webhook", "/api/auth/callback/", "/api/google-lead-webhook/"];
const firebaseDomain = /^[a-z0-9.-]+$/i.test(process.env.FIREBASE_AUTH_DOMAIN || "") ?
  " https://" + process.env.FIREBASE_AUTH_DOMAIN : "";

function isSameOriginOrAllowed(origin, req) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const reqHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const parsedOrigin = new URL(origin);
    if (reqHost && parsedOrigin.host === reqHost) return true;
  } catch {}
  return false;
}

function applySecurityHeaders(res, isApi = false) {
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(self)");
  res.headers.set("X-DNS-Prefetch-Control", "off");
  res.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");

  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }

  if (isApi) {
    res.headers.set("X-API-Version", "1.0");
    res.headers.set("Cache-Control", "no-store, max-age=0");
  } else {
    // Content Security Policy compatible with Next.js App Router, ImageKit, Razorpay, Google/Meta media
    res.headers.set(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com https://apis.google.com https://www.gstatic.com https://www.googletagmanager.com https://www.google.com/recaptcha/ https://www.recaptcha.net",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob: https:",
        "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com https://upload.imagekit.io https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firebaseinstallations.googleapis.com https://firebase.googleapis.com https://www.google-analytics.com https://analytics.google.com https://www.google.com/recaptcha/ https://www.recaptcha.net",
        "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://*.firebaseapp.com https://accounts.google.com https://www.google.com/recaptcha/ https://recaptcha.google.com https://www.recaptcha.net" + firebaseDomain,
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'"
      ].join("; ")
    );
  }

  return res;
}

export function middleware(req) {
  const { pathname } = req.nextUrl;
  if (["/register", "/signup"].includes(pathname) && ["GET", "HEAD"].includes(req.method)) {
    const url = req.nextUrl.clone();
    url.pathname = process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_WEB_API_KEY ? "/firebase-login" : "/login";
    url.searchParams.set("mode", "signup");
    return NextResponse.redirect(url);
  }
  if (pathname === "/login" && req.method === "GET" && process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_WEB_API_KEY && !req.nextUrl.search) {
    const url=req.nextUrl.clone();
    url.pathname="/firebase-login";
    return NextResponse.redirect(url);
  }
  const isApi = pathname.startsWith("/api/");
  const origin = req.headers.get("origin");

  // 1. CORS Preflight & Allowlisting for API routes
  if (isApi) {
    if (origin && !isSameOriginOrAllowed(origin, req)) {
      return applySecurityHeaders(
        NextResponse.json({ error: "CORS policy violation: origin not allowed." }, { status: 403 }),
        true
      );
    }

    if (req.method === "OPTIONS") {
      const preflight = new NextResponse(null, { status: 204 });
      if (origin) {
        preflight.headers.set("Access-Control-Allow-Origin", origin);
        preflight.headers.set("Access-Control-Allow-Credentials", "true");
        preflight.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        preflight.headers.set(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization, X-CSRF-Token, X-Idempotency-Key"
        );
      }
      return applySecurityHeaders(preflight, true);
    }

    // 2. Request Size Limit Check for non-upload JSON API routes
    const isUploadRoute = pathname === "/api/copyright-scan" || UPLOAD_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    if (!isUploadRoute && ["POST", "PUT", "PATCH"].includes(req.method)) {
      const contentLength = Number(req.headers.get("content-length") || 0);
      const limit = ["/api/generate-content", "/api/ai-revise", "/api/ai-stream"].includes(pathname)
        ? 4300000 : MAX_JSON_API_BYTES;
      if (contentLength > limit) {
        return applySecurityHeaders(
          NextResponse.json({ error: "Request exceeds the API payload limit." }, { status: 413 }),
          true
        );
      }
    }

    // 3. CSRF Protection on state-changing API requests (Origin + Referer + Sec-Fetch-Site)
    const isCsrfExempt = CSRF_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
    if (!isCsrfExempt && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
      const secFetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
      if (secFetchSite === "cross-site") {
        return applySecurityHeaders(
          NextResponse.json({ error: "CSRF protection: cross-site state-changing request blocked." }, { status: 403 }),
          true
        );
      }
      if (origin && !isSameOriginOrAllowed(origin, req)) {
        return applySecurityHeaders(
          NextResponse.json({ error: "CSRF protection: untrusted Origin header." }, { status: 403 }),
          true
        );
      }
      if (!origin) {
        const referer = req.headers.get("referer");
        if (referer) {
          try {
            const refOrigin = new URL(referer).origin;
            if (!isSameOriginOrAllowed(refOrigin, req)) {
              return applySecurityHeaders(
                NextResponse.json({ error: "CSRF protection: untrusted Referer header." }, { status: 403 }),
                true
              );
            }
          } catch {
            return applySecurityHeaders(
              NextResponse.json({ error: "CSRF protection: malformed Referer header." }, { status: 403 }),
              true
            );
          }
        }
      }
    }
  }

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-postfly-pathname", pathname);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  if (isApi && origin && isSameOriginOrAllowed(origin, req)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Access-Control-Allow-Credentials", "true");
  }

  return applySecurityHeaders(res, isApi);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|postflyLOGO.png).*)"]
};
