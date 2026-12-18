"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import BrandLogo from "@/components/ui/BrandLogo";
import CustomCursor from "@/components/ui/CustomCursor";
import {
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  RotateCcw
} from "lucide-react";

function afterLoginPath() {
  return typeof window !== "undefined" && sessionStorage.getItem("postfly_invite") ? "/join-team" : "/dashboard";
}
export default function LoginPage() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [isForgot, setIsForgot] = useState(false);

  // Login/Signup fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Forgot Password fields
  const [resetEmail, setResetEmail] = useState("");
  const [resetVerifying, setResetVerifying] = useState(false);
  const [resetRequested, setResetRequested] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetUpdating, setResetUpdating] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetSuccess, setResetSuccess] = useState("");

  // TOTP MFA Challenge fields
  const [mfaPending, setMfaPending] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [mfaVerifying, setMfaVerifying] = useState(false);
  const [pendingUser, setPendingUser] = useState(null);

  // Registration Email OTP / Link Verification state
  const [verifyPending, setVerifyPending] = useState(false);
  const [verifyEmailAddr, setVerifyEmailAddr] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);

  const router = useRouter();

  useEffect(() => {
    let active = true;
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const linkVerifyToken = params?.get("verifyToken");
    const linkResetToken = params?.get("resetToken");
    const linkEmail = params?.get("email") || "";

    // 1) Auto-verify 1-click email verification link (?verifyToken=...)
    if (linkVerifyToken) {
      fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "verify", token: linkVerifyToken })
      })
        .then((r) => r.json())
        .then((resData) => {
          if (!active) return;
          if (resData?.success) {
            setSuccessMsg("Email verified successfully! You can now access your Postflyr workspace.");
            if (linkEmail) setEmail(linkEmail);
          } else {
            setError(resData?.error || "Verification link is invalid or expired.");
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }

    // 2) Auto-open reset password form if arriving from email reset link (?resetToken=...)
    if (linkResetToken) {
      setIsForgot(true);
      setResetRequested(true);
      setResetToken(linkResetToken);
      if (linkEmail) setResetEmail(linkEmail);
      return () => {
        active = false;
      };
    }

    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.authenticated && data?.user?.userId && !data?.mfaRequired) {
          localStorage.setItem("yt_user", JSON.stringify(data.user));
          localStorage.setItem("socialflow_user", JSON.stringify(data.user));
          router.replace(afterLoginPath());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    const em = email.trim().toLowerCase();
    const p = password.trim();
    const n = name.trim();

    if (isSignUp && !n) {
      setError("Please enter your full name.");
      return;
    }

    if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      setError("Please enter a valid email address.");
      return;
    }

    if (isSignUp && p.length < 10) {
      setError("Password must be at least 10 characters with uppercase, lowercase, number, and symbol.");
      return;
    }

    if (!p) {
      setError("Please enter your password.");
      return;
    }

    setLoading(true);

    try {
      const endpoint = isSignUp ? "/api/auth/signup" : "/api/auth/login";
      const payload = { name: n, email: em, password: p };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Authentication failed. Please check your details.");
      }

      if (data.mfaRequired) {
        setPendingUser(data.user || null);
        setMfaPending(true);
        setSuccessMsg("Password verified. Enter your 6-digit authenticator code to continue.");
        return;
      }

      const userData = data.user;
      localStorage.setItem("yt_user", JSON.stringify(userData));
      localStorage.setItem("socialflow_user", JSON.stringify(userData));

      if (isSignUp && data.emailVerificationRequired) {
        setVerifyEmailAddr(em);
        setVerifyPending(true);
        setSuccessMsg(
          data.emailDispatched
            ? `We sent a 6-digit OTP and verification link to ${em}.`
            : "Account created! Enter your 6-digit verification code or continue to dashboard."
        );
        return;
      }

      setSuccessMsg("Signed in! Opening workspace...");

      setTimeout(() => {
        router.push(afterLoginPath());
      }, 500);
    } catch (err) {
      setError(err.message || "An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaVerify(e) {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    const cleanCode = mfaCode.trim();
    if (!cleanCode) {
      setError(useBackupCode ? "Please enter a recovery backup code." : "Please enter your 6-digit authenticator code.");
      return;
    }

    setMfaVerifying(true);
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(
          useBackupCode
            ? { action: "verify_challenge", backupCode: cleanCode }
            : { action: "verify_challenge", code: cleanCode }
        )
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Invalid verification code.");
      }

      if (pendingUser) {
        localStorage.setItem("yt_user", JSON.stringify(pendingUser));
        localStorage.setItem("socialflow_user", JSON.stringify(pendingUser));
      }
      setSuccessMsg("MFA verified! Opening workspace...");
      setTimeout(() => {
        router.push(afterLoginPath());
      }, 400);
    } catch (err) {
      setError(err.message || "MFA verification failed.");
    } finally {
      setMfaVerifying(false);
    }
  }

  async function handleVerifyEmail(e) {
    if (e) e.preventDefault();
    setResetError("");
    setResetSuccess("");

    const em = resetEmail.trim().toLowerCase();
    if (!em || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      setResetError("Please enter a valid email address.");
      return;
    }

    setResetVerifying(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_reset", email: em })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to initiate password reset.");
      }

      setResetRequested(true);
      if (data.devResetToken) {
        setResetToken(data.devResetToken);
      }
      setResetSuccess(
        data.message || "If an account exists for that email, a single-use reset token has been sent (valid 30 min)."
      );
    } catch (err) {
      setResetError(err.message || "Failed to request password reset.");
    } finally {
      setResetVerifying(false);
    }
  }

  async function handleResetPasswordSubmit(e) {
    e.preventDefault();
    setResetError("");
    setResetSuccess("");

    if (!resetToken.trim()) {
      setResetError("Please enter the single-use password reset token.");
      return;
    }

    if (!newPassword || newPassword.length < 10) {
      setResetError("Password must be at least 10 characters with uppercase, lowercase, digit, and symbol.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setResetError("Passwords do not match. Please verify both fields.");
      return;
    }

    setResetUpdating(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_reset",
          email: resetEmail.trim().toLowerCase(),
          token: resetToken.trim(),
          newPassword
        })
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update password. Please try again.");
      }

      setResetSuccess("Password updated & all prior sessions revoked! Returning to Sign In...");
      setEmail(resetEmail);
      setPassword("");

      setTimeout(() => {
        setIsForgot(false);
        setResetRequested(false);
        setResetToken("");
        setNewPassword("");
        setConfirmPassword("");
        setResetSuccess("");
        setSuccessMsg("Password reset successfully! Please sign in with your new password.");
      }, 1500);
    } catch (err) {
      setResetError(err.message || "An unexpected error occurred during password update.");
    } finally {
      setResetUpdating(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#17172E] flex flex-col justify-between p-4 sm:p-6 lg:p-8 font-sans relative overflow-hidden selection:bg-[#F1F0FF] selection:text-[#5145E5]">
      <CustomCursor />

      {/* Top Bar */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between z-10 py-1 sm:py-2">
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E9EAF3] text-[#667085] hover:text-[#17172E] hover:border-[#5145E5]/30 font-semibold text-xs shadow-2xs transition-all no-underline"
        >
          <ArrowLeft className="w-4 h-4 text-[#5145E5]" /> Back to Home
        </Link>

        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#E9EAF3] shadow-2xs">
          <span className="w-2 h-2 rounded-full bg-[#10B981]" />
          <span className="text-[11px] font-semibold text-[#667085]">Official OAuth 2.0 Workspace</span>
        </div>
      </div>

      {/* Main Split Auth Card */}
      <div className="w-full max-w-5xl mx-auto my-6 bg-white rounded-3xl shadow-xl shadow-indigo-950/5 border border-[#E9EAF3] overflow-hidden grid grid-cols-1 lg:grid-cols-12 z-10">
        {/* Left Showcase Panel with Generated 3D Character */}
        <div className="lg:col-span-6 bg-gradient-to-br from-[#F1F0FF] via-white to-emerald-50/45 p-7 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#E9EAF3]">
          <div className="space-y-6">
            <Link href="/" className="inline-flex items-center no-underline">
              <BrandLogo showTagline size="md" />
            </Link>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#17172E] leading-tight">
                {isForgot
                  ? "Recover Your Postflyr Account"
                  : isSignUp
                  ? "Start Your 5-Day Free Trial Today"
                  : "Manage All Social Channels in One Place"}
              </h1>
              <p className="text-[#667085] text-[13px] leading-relaxed">
                {isForgot
                  ? "Verify your registered email to quickly restore access and set a new password."
                  : "Create, schedule, preview, and automate posts across 7 social networks with unified team analytics."}
              </p>
            </div>

            {/* Generated 3D Character Illustration */}
            <div className="rounded-2xl bg-white border border-[#E9EAF3] p-2 shadow-sm overflow-hidden">
              <img
                src="/images/login-welcome-3d.jpg"
                alt="Postflyr Welcome 3D Character"
                className="w-full h-56 sm:h-64 object-cover rounded-xl"
              />
            </div>

            {/* Supported Social Channels Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5">
                {["Instagram", "Facebook", "LinkedIn", "YouTube", "Twitter", "Threads", "Pinterest"].map((plat) => (
                  <span
                    key={plat}
                    className="p-1.5 rounded-lg bg-white border border-[#E9EAF3] shadow-2xs"
                    title={plat}
                  >
                    <PlatformIcon platform={plat} className="w-4 h-4" />
                  </span>
                ))}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#059669]">
                <ShieldCheck className="w-4 h-4 text-[#10B981]" /> Multi-Tenant Isolated
              </span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-center bg-white">
          <div className="max-w-sm mx-auto w-full space-y-6">
            {verifyPending ? (
              <div className="space-y-5">
                <div>
                  <span className="inline-block px-2.5 py-1 rounded-full bg-[#F1F0FF] text-[#5145E5] font-bold text-[10px] uppercase tracking-wider mb-2">
                    Email Verification
                  </span>
                  <h2 className="text-2xl font-extrabold text-[#17172E] tracking-tight mb-1">
                    Verify Your Email
                  </h2>
                  <p className="text-xs text-[#667085] leading-relaxed">
                    Enter the <strong>6-digit OTP</strong> sent to <strong>{verifyEmailAddr}</strong>, or click the verification link in your inbox.
                  </p>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError("");
                    setSuccessMsg("");
                    setVerifyingOtp(true);
                    try {
                      const res = await fetch("/api/auth/verify-email", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({
                          action: "verify",
                          email: verifyEmailAddr,
                          otp: otpInput.trim()
                        })
                      });
                      const data = await res.json();
                      if (!res.ok || !data.success) {
                        throw new Error(data.error || "Invalid or expired 6-digit OTP.");
                      }
                      setSuccessMsg("Email verified! Opening your workspace...");
                      setTimeout(() => router.push("/dashboard"), 500);
                    } catch (err) {
                      setError(err.message || "Verification failed.");
                    } finally {
                      setVerifyingOtp(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                      6-Digit OTP Code <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="123456"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      className="w-full px-4 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-center text-lg font-mono font-bold tracking-[0.4em] text-[#17172E] focus:outline-none focus:bg-white focus:border-[#5145E5]"
                      required
                    />
                  </div>

                  {error && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                      {error}
                    </div>
                  )}
                  {successMsg && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#059669] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                      <span>{successMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={verifyingOtp || otpInput.length !== 6}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {verifyingOtp ? "Verifying..." : "Verify Email & Continue"}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    disabled={resendingOtp}
                    onClick={async () => {
                      setResendingOtp(true);
                      setError("");
                      try {
                        const res = await fetch("/api/auth/verify-email", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          credentials: "include",
                          body: JSON.stringify({ action: "request" })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || "Could not resend");
                        setSuccessMsg(data.message || "New OTP & verification link sent!");
                      } catch (err) {
                        setError(err.message);
                      } finally {
                        setResendingOtp(false);
                      }
                    }}
                    className="font-semibold text-[#5145E5] hover:text-[#3025A8] cursor-pointer disabled:opacity-50"
                  >
                    {resendingOtp ? "Resending..." : "Resend OTP / Link"}
                  </button>

                  <button
                    type="button"
                    onClick={() => router.push("/dashboard")}
                    className="font-semibold text-[#667085] hover:text-[#17172E] cursor-pointer"
                  >
                    Skip for now →
                  </button>
                </div>
              </div>
            ) : isForgot ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setIsForgot(false);
                      setResetRequested(false);
                      setResetToken("");
                      setResetError("");
                      setResetSuccess("");
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#667085] hover:text-[#5145E5] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to Sign In
                  </button>
                  <span className="px-2.5 py-1 rounded-full bg-[#F1F0FF] text-[#5145E5] font-bold text-[10px] uppercase tracking-wider">
                    Account Recovery
                  </span>
                </div>

                <div>
                  <h2 className="text-2xl font-extrabold text-[#17172E] tracking-tight mb-1">
                    Reset Password
                  </h2>
                  <p className="text-xs text-[#667085] leading-relaxed">
                    Enter your registered email address to verify your workspace and create a new password.
                  </p>
                </div>

                <form onSubmit={handleVerifyEmail} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                      Registered Email <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Mail className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-3.5" />
                        <input
                          type="email"
                          placeholder="you@company.com"
                          value={resetEmail}
                          onChange={(e) => {
                            setResetEmail(e.target.value);
                            setResetRequested(false);
                            setResetToken("");
                            setResetError("");
                            setResetSuccess("");
                          }}
                          disabled={resetVerifying || resetRequested}
                          className="w-full pl-10 pr-3 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs text-[#17172E] placeholder-[#98A2B3] font-medium focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all disabled:opacity-75"
                          required
                        />
                      </div>
                      {!resetRequested && (
                        <button
                          type="submit"
                          disabled={resetVerifying || !resetEmail}
                          className="px-4 py-3 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] text-white font-semibold text-xs shadow-sm transition-all disabled:opacity-50 cursor-pointer shrink-0 flex items-center gap-1.5"
                        >
                          {resetVerifying ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                              <span>Sending...</span>
                            </>
                          ) : (
                            <span>Send Token</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </form>

                {resetError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 leading-snug flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}

                {resetSuccess && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#059669] leading-snug flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                    <span>{resetSuccess}</span>
                  </div>
                )}

                {resetRequested && (
                  <form onSubmit={handleResetPasswordSubmit} className="space-y-4 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                        Single-Use Reset Token <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Paste the single-use reset token"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        className="w-full px-3.5 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs font-mono text-[#17172E] placeholder-[#98A2B3] focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                        New Strong Password <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-3.5" />
                        <input
                          type={showNewPassword ? "text" : "password"}
                          placeholder="Min. 10 chars (Aa1!)"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full pl-10 pr-10 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs text-[#17172E] placeholder-[#98A2B3] font-medium focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword(!showNewPassword)}
                          className="absolute right-3.5 top-3 text-[#98A2B3] hover:text-[#17172E] p-0.5 cursor-pointer"
                        >
                          {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                        Confirm Password <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-3.5" />
                        <input
                          type={showNewPassword ? "text" : "password"}
                          placeholder="Re-enter your new password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full pl-10 pr-10 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs text-[#17172E] placeholder-[#98A2B3] font-medium focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={resetUpdating}
                      className="w-full py-3.5 px-6 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {resetUpdating ? (
                        <span>Updating Password...</span>
                      ) : (
                        <>
                          <span>Save &amp; Update Password</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            ) : mfaPending ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setMfaPending(false);
                      setMfaCode("");
                      setError("");
                      setSuccessMsg("");
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#667085] hover:text-[#5145E5] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to Sign In
                  </button>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-[#059669] font-bold text-[10px] uppercase tracking-wider">
                    2FA Verification
                  </span>
                </div>

                <div>
                  <h2 className="text-2xl font-extrabold text-[#17172E] tracking-tight mb-1">
                    Multi-Factor Authentication
                  </h2>
                  <p className="text-xs text-[#667085] leading-relaxed">
                    {useBackupCode
                      ? "Enter one of your single-use recovery backup codes."
                      : "Enter the 6-digit verification code from your authenticator app."}
                  </p>
                </div>

                <form onSubmit={handleMfaVerify} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                      {useBackupCode ? "Recovery Backup Code" : "6-Digit Authenticator Code"} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder={useBackupCode ? "XXXX-XXXX" : "000000"}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-sm font-mono tracking-widest text-center text-[#17172E] placeholder-[#98A2B3] focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                      required
                    />
                  </div>

                  {error && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 leading-snug">
                      {error}
                    </div>
                  )}

                  {successMsg && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#059669] leading-snug flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                      <span>{successMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={mfaVerifying}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {mfaVerifying ? "Verifying..." : "Verify & Sign In"}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseBackupCode(!useBackupCode);
                      setMfaCode("");
                      setError("");
                    }}
                    className="w-full text-center text-xs font-semibold text-[#5145E5] hover:text-[#3025A8] cursor-pointer"
                  >
                    {useBackupCode ? "Use 6-digit authenticator app code instead" : "Use a recovery backup code instead"}
                  </button>
                </form>
              </div>
            ) : (
              <>
                {/* Tab Switcher */}
                <div className="flex items-center p-1 rounded-2xl bg-[#F7F8FC] border border-[#E9EAF3]">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp(false);
                      setError("");
                      setSuccessMsg("");
                    }}
                    className={`flex-1 py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer ${
                      !isSignUp
                        ? "bg-[#5145E5] text-white shadow-xs"
                        : "text-[#667085] hover:text-[#17172E]"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignUp(true);
                      setError("");
                      setSuccessMsg("");
                    }}
                    className={`flex-1 py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer ${
                      isSignUp
                        ? "bg-[#5145E5] text-white shadow-xs"
                        : "text-[#667085] hover:text-[#17172E]"
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div>
                  <h2 className="text-2xl sm:text-[26px] font-extrabold text-[#17172E] tracking-tight mb-1">
                    {isSignUp ? "Create Your Account" : "Welcome Back"}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-[#667085] leading-relaxed">
                    {isSignUp
                      ? "Start your 5-day free trial — no credit card required."
                      : "Sign in with your email and password to access your workspace."}
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  {isSignUp && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                        Full Name <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-3.5" />
                        <input
                          type="text"
                          placeholder="e.g. Saifuddin Ansari"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs sm:text-[13px] font-medium text-[#17172E] placeholder-[#98A2B3] focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                          required={isSignUp}
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#17172E] uppercase mb-1.5 tracking-wider">
                      Email Address <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-3.5" />
                      <input
                        type="email"
                        placeholder="you@company.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs sm:text-[13px] font-medium text-[#17172E] placeholder-[#98A2B3] focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[11px] font-semibold text-[#17172E] uppercase tracking-wider">
                        Password <span className="text-rose-500">*</span>
                      </label>
                      {!isSignUp && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsForgot(true);
                            setResetEmail(email || "");
                            setError("");
                            setSuccessMsg("");
                            setResetRequested(false);
                            setResetToken("");
                            setResetError("");
                            setResetSuccess("");
                          }}
                          className="text-[11px] font-semibold text-[#5145E5] hover:text-[#3025A8] transition-colors cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-3.5" />
                      <input
                        type={showPassword ? "text" : "password"}
                        placeholder={isSignUp ? "Min. 10 chars (Aa1!)" : "Enter your password"}
                        autoComplete={isSignUp ? "new-password" : "current-password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-3 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] text-xs sm:text-[13px] font-medium text-[#17172E] placeholder-[#98A2B3] focus:outline-none focus:bg-white focus:border-[#5145E5] focus:ring-4 focus:ring-[#5145E5]/10 transition-all"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-3.5 top-3 text-[#98A2B3] hover:text-[#17172E] transition-colors p-0.5 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 leading-snug">
                      {error}
                    </div>
                  )}

                  {successMsg && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#059669] leading-snug flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                      <span>{successMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 px-6 rounded-xl bg-[#5145E5] hover:bg-[#4338CA] active:scale-[0.99] text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      <span>{isSignUp ? "Creating Account..." : "Signing In..."}</span>
                    ) : (
                      <>
                        <span>{isSignUp ? "Create Free Account" : "Sign In to Dashboard"}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>

                <div className="pt-2 flex items-center justify-center gap-4 text-[11px] text-[#98A2B3] font-medium">
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" /> 5-Day Free Trial
                  </span>
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#5145E5]" /> Encrypted Session
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Clean Footer Copyright */}
      <div className="text-center text-xs text-[#667085] font-medium py-2 z-10">
        © {new Date().getFullYear()} Postflyr. All rights reserved.
      </div>
    </div>
  );
}
