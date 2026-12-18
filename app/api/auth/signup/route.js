import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { registerUser } from "@/lib/db";
import { createSession, attachSessionCookies } from "@/lib/security/session";
import { checkRateLimit, getClientIp, getUserAgent, isIpBlocked, logSecurityEvent } from "@/lib/security/rateLimit";
import { isPlatformAdminRole } from "@/lib/security/rbac";
import { issueEmailVerificationToken } from "@/lib/security/emailVerification";
import { isEmailConfigured, sendEmailVerificationEmail } from "@/lib/email";

export async function POST(req) {
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_WEB_API_KEY)
    return NextResponse.json({error:"Use Firebase sign-up."},{status:409});
  try {
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);

    if (await isIpBlocked(ip)) {
      return NextResponse.json({ error: "Access denied from this IP address." }, { status: 403 });
    }

    const rl = checkRateLimit(`signup:${ip}`, { maxRequests: 10, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const { name, email, password } = await req.json();

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Name, email, and password are required fields." },
        { status: 400 }
      );
    }

    const user = await registerUser({ name, email, password });

    // Issue single-use expiring email verification link token + 6-digit OTP
    const client = await clientPromise;
    const db = client.db("postfly");
    const { rawToken, otpCode } = await issueEmailVerificationToken(db, {
      userId: user.userId,
      email: user.email
    });

    // Dispatch verification email via Resend (or SMTP fallback)
    let emailDispatched = false;
    let emailProvider = null;
    if (isEmailConfigured()) {
      const emailRes = await sendEmailVerificationEmail({
        toEmail: user.email,
        verificationToken: rawToken,
        otpCode,
        userName: user.name,
        expiresInHours: 24
      });
      emailDispatched = Boolean(emailRes?.dispatched);
      emailProvider = emailRes?.provider || null;
      if (!emailDispatched && emailRes?.error) {
        console.warn("[Signup] Verification email dispatch warning:", emailRes.error);
      }
    }

    const isPlatformAdmin = isPlatformAdminRole(user.role);
    const sessionBundle = await createSession({
      user,
      req,
      mfaVerified: !user.mfaEnabled,
      isSuperAdminSession: isPlatformAdmin
    });

    await logSecurityEvent({
      type: "USER_REGISTERED",
      severity: "INFO",
      userId: user.userId,
      email: user.email,
      organizationId: user.organizationId,
      ip,
      userAgent,
      message: `Account registered and verification ${emailDispatched ? `sent via ${emailProvider}` : "queued"} for ${user.email}`
    });

    const res = NextResponse.json(
      {
        success: true,
        message: emailDispatched
          ? "Account created! We sent a 6-digit OTP and verification link to your email."
          : "Account created successfully!",
        user,
        emailVerificationRequired: true,
        emailDispatched
      },
      { status: 201 }
    );

    attachSessionCookies(res, {
      cookieValue: sessionBundle.cookieValue,
      accessToken: sessionBundle.accessToken,
      accessTokenMaxAgeSec: sessionBundle.accessTokenMaxAgeSec,
      refreshCookieValue: sessionBundle.refreshCookieValue,
      refreshMaxAgeSec: sessionBundle.refreshMaxAgeSec,
      csrfToken: sessionBundle.csrfToken,
      maxAgeSec: sessionBundle.maxAgeSec,
      isSuperAdmin: isPlatformAdmin
    });

    return res;
  } catch (error) {
    console.error("Signup Error:", error?.message);
    return NextResponse.json(
      { error: error.message || "Failed to create account. Please try again." },
      { status: 400 }
    );
  }
}
