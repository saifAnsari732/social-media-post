import nodemailer from "nodemailer";

export function isResendConfigured() {
  return Boolean((process.env.RESEND_API_KEY || "").trim());
}

export function isSmtpConfigured() {
  const smtpUser = process.env.SMTP_USER || process.env.EMAIL_USER || "";
  const smtpPass = process.env.SMTP_PASS || process.env.EMAIL_PASS || "";
  return Boolean(smtpUser.trim() && smtpPass.trim());
}

export function isEmailConfigured() {
  return isResendConfigured() || isSmtpConfigured();
}

export function emailTransport() {
  if (isResendConfigured() && process.env.EMAIL_FROM?.trim() &&
      !/@resend\.dev\b/i.test(process.env.EMAIL_FROM)) return "resend";
  if (isSmtpConfigured()) return "smtp";
  return isResendConfigured() ? "resend_sandbox" : "not_configured";
}

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
  const parsedPort = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const user = (process.env.SMTP_USER || process.env.EMAIL_USER || "").trim();
  const rawPass = process.env.SMTP_PASS || process.env.EMAIL_PASS || "";
  const pass = /^smtp\.gmail\.com$/i.test(host) ? rawPass.replace(/\s+/g, "") : rawPass;
  const fromAddress = (process.env.EMAIL_FROM || process.env.SMTP_FROM || user || "Postflyr <onboarding@resend.dev>").trim();
  const smtpFrom = (process.env.SMTP_FROM || user || fromAddress).trim();
  const supportEmail = (process.env.SUPPORT_EMAIL || "support@postflyr.io").trim();
  const appUrl = (process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "");
  return { host, port, user, pass, fromAddress, smtpFrom, supportEmail, appUrl };
}

async function sendViaResend({ to, subject, html, text, from }) {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) {
    return { success: false, dispatched: false, skipped: true };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: from || process.env.EMAIL_FROM || "Postflyr <onboarding@resend.dev>",
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text
    })
  });

  if (!res.ok) {
    return {
      success: false,
      dispatched: false,
      provider: "resend",
      error: `Resend HTTP ${res.status}`,
      rejected: res.status >= 400 && res.status < 500 && res.status !== 408
    };
  }

  const data = await res.json().catch(() => ({}));
  if (typeof data?.id !== "string" || !data.id.trim()) {
    return { success: false, dispatched: false, provider: "resend", error: "Delivery not confirmed." };
  }
  return {
    success: true,
    dispatched: true,
    provider: "resend",
    messageId: data.id
  };
}

function createMailTransporter() {
  const { host, port, user, pass } = getSmtpConfig();
  if (user && pass) {
    return nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
      auth: { user, pass }
    });
  }
  return nodemailer.createTransport({ jsonTransport: true });
}

// Authenticate to SMTP without sending a message.
export async function verifySmtpConnection() {
  if (!isSmtpConfigured()) return "not_configured";
  const { host, port, user, pass } = getSmtpConfig();
  const transport = nodemailer.createTransport({
    host, port, secure: port === 465, auth: { user, pass },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000
  });
  try {
    await transport.verify();
    return "verified";
  } catch {
    return "failed";
  } finally {
    transport.close();
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function dispatchEmail({ to, subject, html, text, fromName = "Postflyr Security" }) {
  // Never hit external SMTP/Resend for reserved RFC 2606 test domains (prevents bounce spam)
  if (/@(?:example\.(?:com|org|net)|[^@]+\.(?:test|invalid|localhost))$/i.test(String(to || "").trim())) {
    return { success: true, dispatched: false, skipped: true, provider: "test-domain" };
  }

  const { smtpFrom } = getSmtpConfig();
  const resendFrom = (process.env.EMAIL_FROM || `${fromName} <onboarding@resend.dev>`).trim();
  const transport = emailTransport();

  // Only fall back on a definite rejection. Timeout and malformed success may mean delivery.
  if (transport === "resend" || transport === "resend_sandbox") {
    const resendRes = await sendViaResend({ to, subject, html, text, from: resendFrom });
    if (!resendRes.rejected || !isSmtpConfigured()) {
      return resendRes;
    }
    console.warn("[Email Service] Resend failed, falling back to SMTP:", resendRes.error);
  }

  if (isSmtpConfigured()) {
    const transporter = createMailTransporter();
    const formattedFrom = smtpFrom.includes("<") ? smtpFrom : `"${fromName}" <${smtpFrom}>`;
    const info = await transporter.sendMail({
      from: formattedFrom,
      to,
      subject,
      text,
      html
    });
    if (!info.accepted?.length) return { success: false, dispatched: false, provider: "smtp" };
    return { success: true, dispatched: true, provider: "smtp", messageId: info.messageId };
  }

  return { success: false, dispatched: false, skipped: true };
}

export async function sendWorkspaceInviteEmail({toEmail,link}) {
  const safeLink = escapeHtml(link);
  return dispatchEmail({to:toEmail,subject:"Postflyr workspace invitation",
    text:"You have been invited to a Postflyr workspace. Sign in with this email to accept: " + link,
    html:"<p>You have been invited to a Postflyr workspace.</p><p><a href=\"" + safeLink + "\">Review invitation</a></p>"});
}

export async function sendPasswordResetEmail({ toEmail, resetToken = null, resetLinkOverride = null, appUrlOverride = "", expiresInMinutes = 30 }) {
  if (!toEmail || (!resetToken && !resetLinkOverride)) {
    return { success: false, dispatched: false, error: "Recipient email and reset token or link are required." };
  }
  if (!isEmailConfigured()) {
    return { success: false, dispatched: false, skipped: true };
  }

  try {
    const { appUrl } = getSmtpConfig();
    const baseUrl = (appUrlOverride || appUrl || "http://localhost:3001").replace(/\/$/, "");
    const resetLink =
      resetLinkOverride ||
      `${baseUrl}/login?resetToken=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(toEmail)}`;
    const safeLink = escapeHtml(resetLink);
    const safeToken = resetToken ? escapeHtml(resetToken) : "";

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px; color: #0F172A; background: #ffffff; border: 1px solid #E2E8F0; border-radius: 16px;">
        <div style="font-size: 18px; font-weight: 800; color: #1D4ED8; margin-bottom: 12px;">Postflyr</div>
        <h2 style="margin: 0 0 12px 0; color: #0F172A;">Reset your Postflyr password</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #475569;">
          We received a request to reset your password. Click the button below${safeToken ? " or paste your single-use token" : ""} within <strong>${Number(expiresInMinutes)} minutes</strong>.
        </p>
        <p style="margin: 24px 0;">
          <a href="${safeLink}" style="display: inline-block; background: #1D4ED8; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 600;">Reset Password</a>
        </p>
        ${safeToken ? `<div style="background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 10px; padding: 12px 14px; font-family: monospace; font-size: 12px; word-break: break-all; color: #1E40AF;">${safeToken}</div>` : ""}
        <p style="font-size: 12px; color: #64748B; margin-top: 20px;">
          If the button does not open, copy this URL into your browser:<br />
          <span style="word-break: break-all; color: #1D4ED8;">${safeLink}</span>
        </p>
        <p style="font-size: 12px; color: #94A3B8; margin-top: 16px;">
          If you did not request a password reset, you can safely ignore this email.
        </p>
      </div>
    `;

    return await dispatchEmail({
      to: toEmail,
      subject: "Reset your Postflyr password",
      text: `Reset your Postflyr password within ${Number(expiresInMinutes)} minutes using this single-use link: ${resetLink}${resetToken ? ` (Token: ${resetToken})` : ""}`,
      html
    });
  } catch (err) {
    console.error("[Email Service] Password reset dispatch failed.");
    return { success: false, dispatched: false, error: "Email dispatch failed" };
  }
}

export async function sendEmailVerificationEmail({
  toEmail,
  verificationToken,
  otpCode = null,
  userName = "",
  expiresInHours = 24
}) {
  if (!toEmail || !verificationToken) {
    return { success: false, dispatched: false, error: "Recipient email and verification token are required." };
  }
  if (!isEmailConfigured()) {
    return { success: false, dispatched: false, skipped: true };
  }

  try {
    const { appUrl } = getSmtpConfig();
    const verifyLink = `${appUrl}/login?verifyToken=${encodeURIComponent(verificationToken)}&email=${encodeURIComponent(toEmail)}`;
    const safeLink = escapeHtml(verifyLink);
    const safeName = escapeHtml(userName || "there");
    const safeOtp = otpCode ? escapeHtml(String(otpCode)) : null;
    const expiryText = expiresInHours < 1 ? `${Math.round(expiresInHours * 60)} minutes`
      : Number(expiresInHours) === 1 ? "1 hour" : `${Number(expiresInHours)} hours`;

    const otpBlock = safeOtp
      ? `
        <div style="margin: 22px 0; padding: 18px; background: #F1F0FF; border: 1px solid #DDD6FE; border-radius: 12px; text-align: center;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #5145E5; margin-bottom: 8px;">Your 6-Digit Verification OTP</div>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #17172E; font-family: monospace;">${safeOtp}</div>
        </div>
      `
      : "";

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px; color: #17172E; background: #ffffff; border: 1px solid #E9EAF3; border-radius: 16px;">
        <h2 style="margin: 0 0 10px 0; color: #17172E;">Verify your Postflyr email</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #667085;">
          Hi ${safeName}, welcome to Postflyr! Enter the 6-digit OTP code below or click the verification button to confirm your email address. Valid for <strong>${expiryText}</strong>.
        </p>
        ${otpBlock}
        <p style="margin: 22px 0; text-align: center;">
          <a href="${safeLink}" style="display: inline-block; background: #5145E5; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 600;">Verify Email Address →</a>
        </p>
        <p style="font-size: 12px; color: #98A2B3;">
          If you did not create a Postflyr account, you can safely ignore this email.
        </p>
      </div>
    `;

    const plainText = safeOtp
      ? `Your 6-digit Postflyr code is ${otpCode}. Use it within ${expiryText} or open this link: ${verifyLink}`
      : `Verify your Postflyr email address within ${expiryText} using this single-use link: ${verifyLink}`;

    return await dispatchEmail({
      to: toEmail,
      subject: "Verify your Postflyr email address",
      text: plainText,
      html
    });
  } catch (err) {
    console.error("[Email Service] Verification dispatch failed.");
    return { success: false, dispatched: false, error: "Email dispatch failed" };
  }
}

export async function sendSignupOtpEmail({
  toEmail,
  otpCode,
  userName = "",
  expiresInMinutes = 15
}) {
  if (!toEmail || !otpCode) {
    return { success: false, dispatched: false, error: "Recipient email and OTP code are required." };
  }
  if (!isEmailConfigured()) {
    return { success: false, dispatched: false, skipped: true };
  }

  try {
    const safeName = escapeHtml(userName || "there");
    const safeOtp = escapeHtml(String(otpCode));
    const mins = Number(expiresInMinutes) || 15;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 28px; color: #0F172A; background: #ffffff; border: 1px solid #E2E8F0; border-radius: 16px;">
        <div style="font-size: 18px; font-weight: 800; color: #1D4ED8; margin-bottom: 14px;">Postflyr</div>
        <h2 style="margin: 0 0 10px 0; font-size: 20px; color: #0F172A;">Your email verification OTP</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px 0;">
          Hi ${safeName}, enter this 6-digit verification code on the Postflyr sign-up page to verify your email address. This code expires in <strong>${mins} minutes</strong>.
        </p>
        <div style="margin: 20px 0; padding: 20px; background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 12px; text-align: center;">
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #1D4ED8; margin-bottom: 8px;">6-Digit Verification Code</div>
          <div style="font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #1E40AF; font-family: monospace;">${safeOtp}</div>
        </div>
        <p style="font-size: 12px; color: #98A2B3; margin: 18px 0 0 0;">
          If you did not request this verification code, you can safely ignore this email.
        </p>
      </div>
    `;

    return await dispatchEmail({
      to: toEmail,
      subject: "Your Postflyr sign-up code",
      text: `Hi ${userName || "there"}, your 6-digit Postflyr verification code is ${otpCode}. It expires in ${mins} minutes.`,
      html
    });
  } catch (err) {
    console.error("[Email Service] Signup code dispatch failed.");
    return { success: false, dispatched: false, error: "Email dispatch failed" };
  }
}

export async function sendInvoiceEmail(invoiceData) {
  try {
    const {
      invoiceId = "INV-2026-0001",
      userName = "Valued Customer",
      userEmail,
      userId = "N/A",
      planName = "Pro Unlimited Subscription",
      originalAmount = 7999,
      discountAmount = 0,
      amountPaid = 7999,
      couponCode = null,
      paymentId = "pay_live",
      orderId = "order_live",
      paymentMethod = "Razorpay (Online Payment)",
      billingCycle = "monthly",
      billingAddress = "India",
      createdAt = new Date().toISOString(),
      planExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    } = invoiceData;

    if (!userEmail) {
      console.warn("[Email Service] Cannot send invoice email: userEmail is missing.");
      return { success: false, error: "Recipient email is missing" };
    }

    const { supportEmail } = getSmtpConfig();

    const formattedDate = new Date(createdAt).toLocaleDateString("en-IN", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });

    const formattedExpiryDate = new Date(planExpiresAt).toLocaleDateString("en-IN", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });

    // Premium UI HTML Template with Welcome Banner & Application Branding
    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Welcome to Postfly & Official Payment Receipt</title>
    </head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; color: #0f172a; margin: 0; padding: 24px;">
      
      <div style="max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 24px; overflow: hidden; border: 1px solid #cbd5e1; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.08);">
        
        <!-- Welcome Hero Banner Header -->
        <div style="background: linear-gradient(135deg, #4f46e5 0%, #3730a3 100%); padding: 36px 32px; color: #ffffff;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td>
                <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
                  <div style="width: 42px; height: 42px; background: #ffffff; color: #4f46e5; border-radius: 12px; text-align: center; line-height: 42px; font-weight: 900; font-size: 22px; display: inline-block;">P</div>
                  <span style="font-size: 24px; font-weight: 900; letter-spacing: -0.5px; color: #ffffff; vertical-align: middle; margin-left: 8px;">Postfly Social Automation</span>
                </div>
                <h1 style="font-size: 22px; font-weight: 800; margin: 16px 0 8px 0; color: #ffffff;">🎉 Welcome to Postfly, ${userName}!</h1>
                <p style="font-size: 14px; color: #e0e7ff; margin: 0; line-height: 1.6; font-weight: 500;">
                  Thank you for subscribing to <strong>Postfly Technologies</strong>! Your <strong>${planName}</strong> is now live & fully active.
                </p>
              </td>
            </tr>
          </table>
        </div>

        <!-- Welcome Feature Highlights Callout -->
        <div style="background: #eef2ff; border-bottom: 1px solid #e0e7ff; padding: 20px 32px; font-size: 13px; color: #3730a3; line-height: 1.6;">
          <strong style="color: #1e1b4b; font-size: 14px; display: block; margin-bottom: 6px;">🚀 What's Unlocked in your Postfly Workspace:</strong>
          <ul style="margin: 0; padding-left: 20px; color: #312e81;">
            <li><strong>All Social Channels Connected:</strong> Facebook Pages, Instagram Professional, Threads, YouTube Shorts, X/Twitter, LinkedIn & Pinterest.</li>
            <li><strong>AI Content Generation:</strong> Instant Title, Caption & Hashtag expansion with custom length controls.</li>
            <li><strong>Meta Ads Manager:</strong> Link Ad accounts, create campaigns, and track real-time ROAS & performance.</li>
            <li><strong>ImageKit Media Storage:</strong> Direct CDN media uploads & publishing previews.</li>
          </ul>
        </div>

        <!-- Invoice Receipt Body -->
        <div style="padding: 32px;">
          
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
            <tr>
              <td>
                <h2 style="font-size: 16px; font-weight: 800; color: #0f172a; margin: 0;">Official SaaS Tax Invoice & Receipt</h2>
                <span style="font-size: 12px; color: #64748b;">Postfly Technologies • Tax & Billing Department</span>
              </td>
              <td align="right" valign="top">
                <span style="background: #dcfce7; color: #15803d; border: 1px solid #86efac; padding: 5px 14px; border-radius: 9999px; font-size: 11px; font-weight: 800; display: inline-block;">
                  VERIFIED & PAID ✓
                </span>
                <span style="display: block; font-family: monospace; font-weight: 700; color: #475569; font-size: 13px; margin-top: 6px;">${invoiceId}</span>
              </td>
            </tr>
          </table>

          <!-- Billed To & Payment Meta Grid -->
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
            <tr>
              <td width="48%" valign="top" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px;">
                <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; display: block; margin-bottom: 6px;">BILLED TO (SUBSCRIBER)</span>
                <div style="font-size: 14px; font-weight: 800; color: #0f172a;">${userName}</div>
                <div style="font-size: 12px; color: #475569; margin-top: 3px;">${userEmail}</div>
                <div style="font-size: 11px; color: #64748b; margin-top: 3px;"><strong>User ID:</strong> ${userId}</div>
                <div style="font-size: 11px; color: #64748b; margin-top: 3px;">${billingAddress}</div>
              </td>
              <td width="4%"></td>
              <td width="48%" valign="top" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px;">
                <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; display: block; margin-bottom: 6px;">PAYMENT METADATA</span>
                <div style="font-size: 11px; color: #475569; margin-top: 3px;"><strong>App Name:</strong> Postfly Platform</div>
                <div style="font-size: 11px; color: #475569; margin-top: 2px;"><strong>Payment ID:</strong> <span style="font-family: monospace; font-weight: 700;">${paymentId}</span></div>
                <div style="font-size: 11px; color: #475569; margin-top: 2px;"><strong>Order ID:</strong> <span style="font-family: monospace;">${orderId}</span></div>
                <div style="font-size: 11px; color: #475569; margin-top: 2px;"><strong>Gateway:</strong> ${paymentMethod}</div>
                <div style="font-size: 11px; color: #475569; margin-top: 2px;"><strong>Payment Date:</strong> ${formattedDate}</div>
                <div style="font-size: 11px; color: #475569; margin-top: 2px;"><strong>Next Renewal:</strong> ${formattedExpiryDate}</div>
              </td>
            </tr>
          </table>

          <!-- Line Items Table -->
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; margin-bottom: 24px;">
            <thead>
              <tr style="background: #f1f5f9; color: #64748b; font-size: 11px; font-weight: 800; text-transform: uppercase;">
                <th style="padding: 14px 16px; text-align: left;">Item Description & License</th>
                <th style="padding: 14px 16px; text-align: right;">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="padding: 16px; border-bottom: 1px solid #f1f5f9;">
                  <strong style="color: #0f172a; font-size: 14px; display: block;">${planName}</strong>
                  <span style="font-size: 12px; color: #64748b;">${billingCycle === "yearly" ? "12 Months Unlimited License" : "1 Month Recurring SaaS License"}</span>
                </td>
                <td style="padding: 16px; text-align: right; font-weight: bold; color: #0f172a; border-bottom: 1px solid #f1f5f9; font-size: 14px;">₹${originalAmount}</td>
              </tr>
              ${
                discountAmount > 0
                  ? `<tr style="background: #fffbeb;">
                      <td style="padding: 14px 16px; color: #92400e; font-weight: bold; border-bottom: 1px solid #f1f5f9; font-size: 13px;">
                        Promo Discount (${couponCode ? couponCode.toUpperCase() : "PROMO"})
                      </td>
                      <td style="padding: 14px 16px; text-align: right; font-weight: bold; color: #b45309; border-bottom: 1px solid #f1f5f9; font-size: 14px;">
                        -₹${discountAmount}
                      </td>
                    </tr>`
                  : ""
              }
              <tr style="background: #eef2ff;">
                <td style="padding: 18px 16px; font-weight: 900; font-size: 15px; color: #312e81;">Total Amount Charged</td>
                <td style="padding: 18px 16px; text-align: right; font-weight: 900; font-size: 17px; color: #4338ca;">₹${amountPaid}</td>
              </tr>
            </tbody>
          </table>

          <!-- Footer / Support Notice -->
          <div style="border-top: 1px solid #e2e8f0; padding-top: 20px; text-align: center; font-size: 12px; color: #64748b; line-height: 1.5;">
            <p style="margin: 0 0 6px 0;">This tax invoice receipt was automatically sent to <strong>${userEmail}</strong> upon subscription activation.</p>
            <p style="margin: 0; font-weight: 600; color: #334155;">Postfly Technologies Platform • Need help? Contact <a href="mailto:${escapeHtml(supportEmail)}" style="color: #4f46e5; text-decoration: none;">${escapeHtml(supportEmail)}</a></p>
          </div>

        </div>

      </div>

    </body>
    </html>
    `;

    const result = await dispatchEmail({
      fromName: "Postfly Technologies",
      to: userEmail,
      subject: `🎉 Welcome to Postfly! Tax Invoice ${invoiceId} - ${planName}`,
      html: htmlContent
    });
    if (!result.dispatched) {
      return { success: false, error: result.error || "Invoice email transport is not configured." };
    }
    return { success: true, messageId: result.messageId };
  } catch (err) {
    console.error("[Email Service] Exception sending invoice email:", err?.message);
    return { success: false, error: err?.message || "Failed to send invoice email" };
  }
}
