import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { checkRateLimit, getClientIp, logSecurityEvent } from "@/lib/security/rateLimit";
import {
  consumeEmailVerificationToken,
  issueEmailVerificationToken
} from "@/lib/security/emailVerification";
import { isEmailConfigured, sendEmailVerificationEmail } from "@/lib/email";
import { canUseFirebaseEmailOtp, consumeFirebaseEmailOtp } from "@/lib/firebaseOtp";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export async function POST(req) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`verify-email:${ip}`, { maxRequests: 10, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many email verification requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await req.json();
    const { action, token, otp, email } = body || {};
    const db = await getDb();

    if (action === "request" || action === "resend") {
      const auth = await requireAuth(req);
      if (auth.error) return auth.error;

      const { rawToken, otpCode } = await issueEmailVerificationToken(db, {
        userId: auth.userId,
        email: auth.user.email
      });

      const emailConfigured = isEmailConfigured();
      let emailDispatched = false;
      let emailError = null;
      if (emailConfigured) {
        const emailResult = await sendEmailVerificationEmail({
          toEmail: auth.user.email,
          verificationToken: rawToken,
          otpCode,
          userName: auth.user.name,
          expiresInHours: 24
        });
        emailDispatched = Boolean(emailResult?.dispatched);
        if (!emailDispatched && emailResult?.error) {
          emailError = emailResult.error;
        }
      }

      return NextResponse.json({
        success: true,
        emailDispatched,
        ...(emailError ? { warning: emailError } : {}),
        message: emailDispatched
          ? "Verification OTP & link sent to your email."
          : "Verification token generated.",
        ...(process.env.NODE_ENV !== "production" && !emailConfigured
          ? { devVerificationToken: rawToken, devOtp: otpCode }
          : {})
      });
    }

    if (action === "verify") {
      // Support both 1-click verification link (`token`) and 6-digit OTP (`otp` + `email` or active session email)
      let targetEmail = email;
      if (!token && otp && !targetEmail) {
        const auth = await requireAuth(req);
        if (!auth.error && auth.user?.email) {
          targetEmail = auth.user.email;
        }
      }

      const result = await consumeEmailVerificationToken(db, token, { email: targetEmail, otp });
      if (!result.ok) {
        if (token && canUseFirebaseEmailOtp()) {
          const fbOtpRes = await consumeFirebaseEmailOtp(db, { token }).catch(() => ({ ok: false }));
          if (fbOtpRes.ok) {
            await logSecurityEvent({
              type: "EMAIL_VERIFIED",
              severity: "INFO",
              email: fbOtpRes.email,
              message: `Firebase email address verified via 1-click link for ${fbOtpRes.email}`
            });
            return NextResponse.json({ success: true, emailVerified: true, firebase: true });
          }
        }
        return NextResponse.json({ error: result.error }, { status: result.status });
      }

      await logSecurityEvent({
        type: "EMAIL_VERIFIED",
        severity: "INFO",
        userId: result.record.userId,
        email: result.record.email,
        message: `Email address verified via ${token ? "link" : "OTP"} for ${result.record.email}`
      });

      return NextResponse.json({ success: true, emailVerified: true });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (error) {
    console.error("Verify Email Error:", error?.message);
    return NextResponse.json({ error: "Failed to process email verification request." }, { status: 500 });
  }
}
