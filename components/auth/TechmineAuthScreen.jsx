"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User
} from "lucide-react";
import BrandLogo from "@/components/ui/BrandLogo";
import { getCsrfToken, setStoredUser } from "@/lib/user";

const WORKFLOW_PILLS = [
  "Instagram Reels",
  "Facebook Pages",
  "YouTube Shorts",
  "LinkedIn",
  "X / Twitter",
  "Threads",
  "Google Business",
  "Gemini AI"
];

function formatResendCountdown(seconds) {
  return seconds > 0 ? `Resend (${seconds}s)` : "Resend OTP";
}

function getRoleDashboardPath(role) {
  const r = String(role || "").toLowerCase().trim();
  if (["super_admin", "admin", "platform_security_admin", "support_admin", "billing_admin"].includes(r)) {
    return "/super-admin";
  }
  return "/dashboard";
}

function safeNextPath(value) {
  return typeof value === "string" && /^\/(?!\/)/.test(value) && !/[\\\u0000-\u001f]/.test(value)
    ? value : "";
}

function validateStrongPassword(password) {
  if (!password || password.length < 10) {
    return "Password must be at least 10 characters long.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Include at least one uppercase letter (A-Z).";
  }
  if (!/[a-z]/.test(password)) {
    return "Include at least one lowercase letter (a-z).";
  }
  if (!/[0-9]/.test(password)) {
    return "Include at least one number (0-9).";
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Include at least one special character (e.g. !@#$%).";
  }
  return "";
}

export default function TechmineAuthScreen({ initialEngine = "firebase" }) {
  const [authEngine, setAuthEngine] = useState(initialEngine); // "firebase" | "legacy"
  const [mode, setMode] = useState("login"); // "login" | "signup" | "reset" | "legacy-verify" | "legacy-reset-confirm"
  const [nextUrl, setNextUrl] = useState("");

  // Form fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Pre-signup Email OTP verification state (Techmine inline pattern)
  const [otpInput, setOtpInput] = useState("");
  const [otpSentTo, setOtpSentTo] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpVerifyBusy, setOtpVerifyBusy] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  // Legacy token states (?verifyToken= / ?resetToken=)
  const [legacyResetToken, setLegacyResetToken] = useState("");
  const [legacyVerifiedNotice, setLegacyVerifiedNotice] = useState("");

  // MFA states (Postflyr TOTP + Firebase Native TOTP/Phone MFA)
  const [postflyrMfa, setPostflyrMfa] = useState(false);
  const [postflyrMfaCode, setPostflyrMfaCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [pendingFirebaseToken, setPendingFirebaseToken] = useState("");
  const [nativeMfa, setNativeMfa] = useState(null);
  const [nativeFactorIndex, setNativeFactorIndex] = useState(0);
  const [nativeCode, setNativeCode] = useState("");
  const [verificationId, setVerificationId] = useState("");

  // Firebase runtime config
  const [configLoaded, setConfigLoaded] = useState(initialEngine !== "firebase");
  const [configStatus, setConfigStatus] = useState({ ready: false, projectId: "" });
  const firebaseAuthPromise = useRef(null);

  // UI feedback
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const nextParam = safeNextPath(params.get("next"));
    if (nextParam) {
      setNextUrl(nextParam);
    }

    const reqMode = params.get("mode") || params.get("tab");
    const linkVerifyToken = params.get("verifyToken");
    const linkResetToken = params.get("resetToken");

    if (initialEngine === "legacy") {
      if (linkVerifyToken) {
        setMode("login");
        setBusy(true);
        fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ action: "verify", token: linkVerifyToken })
        })
          .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
          .then(({ ok, d }) => {
            if (ok && d.success) {
              setLegacyVerifiedNotice(d.message || "Email verified! You can log in now.");
              setMessage(d.message || "Email verified! You can log in now.");
            } else {
              setError(d.error || "Verification link is invalid or expired.");
            }
          })
          .catch(() => setError("Failed to verify email link."))
          .finally(() => setBusy(false));
      } else if (linkResetToken) {
        setMode("legacy-reset-confirm");
        setLegacyResetToken(linkResetToken);
        const paramEmail = params.get("email");
        if (paramEmail) setEmail(paramEmail);
      } else if (reqMode === "signup") {
        setMode("signup");
      } else if (reqMode === "reset" || reqMode === "forgot") {
        setMode("reset");
      }
    } else {
      if (reqMode === "signup") setMode("signup");
      else if (reqMode === "reset" || reqMode === "forgot") setMode("reset");
    }

    // Check if user already has valid session
    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user?.userId && !linkResetToken && !linkVerifyToken) {
          setStoredUser(data.user);
          const roleTarget = data.redirectTo || getRoleDashboardPath(data.user.role);
          window.location.href = nextParam || roleTarget;
        }
      })
      .catch(() => {});

    if (initialEngine === "firebase") {
      fetch("/api/auth/firebase/config", { cache: "no-store" })
        .then((r) => r.json())
        .then((payload) => {
          const cfg = payload?.config || payload || {};
          setConfigStatus({
            ready: Boolean(payload?.enabled || (cfg?.apiKey && cfg?.projectId)),
            projectId: cfg?.projectId || ""
          });
        })
        .catch(() => {})
        .finally(() => setConfigLoaded(true));
    }
  }, [initialEngine]);

  const hydrateAndRedirect = async (fallbackUser = null, explicitRedirect = "") => {
    let targetPath = explicitRedirect || "";
    try {
      const meRes = await fetch("/api/auth/me", { credentials: "include" });
      if (meRes.ok) {
        const me = await meRes.json();
        if (me?.user) {
          setStoredUser({
            userId: me.user.userId,
            name: me.user.name,
            email: me.user.email,
            role: me.user.role,
            plan: me.user.plan,
            isPaid: me.user.isPaid,
            organizationId: me.user.organizationId
          });
          if (!targetPath) {
            targetPath = me.redirectTo || getRoleDashboardPath(me.user.role);
          }
        }
      } else if (fallbackUser) {
        setStoredUser(fallbackUser);
        if (!targetPath) targetPath = getRoleDashboardPath(fallbackUser.role);
      }
    } catch {
      if (fallbackUser) {
        setStoredUser(fallbackUser);
        if (!targetPath) targetPath = getRoleDashboardPath(fallbackUser.role);
      }
    }
    setRedirecting(true);
    window.location.href = nextUrl || targetPath || "/dashboard";
  };

  const initializeFirebaseAuth = async () => {
    const response = await fetch("/api/auth/firebase/config", { cache: "no-store" });
    const payload = await response.json();
    const config = payload?.config || payload;
    if (!response.ok || !config?.apiKey) {
      throw new Error("Firebase Web API key is not configured yet.");
    }
    const { getApps, initializeApp } = await import("firebase/app");
    const { getAuth, setPersistence, inMemoryPersistence } = await import("firebase/auth");
    const app = getApps().find((a) => a.name === "postflyr-web") || initializeApp(config, "postflyr-web");
    if (typeof window !== "undefined" && config.measurementId) {
      import("firebase/analytics").then((m) => m.getAnalytics(app)).catch(() => {});
    }
    const auth = getAuth(app);
    await setPersistence(auth, inMemoryPersistence);
    return auth;
  };

  const getFirebaseAuth = () => {
    if (!firebaseAuthPromise.current) {
      firebaseAuthPromise.current = initializeFirebaseAuth().catch((err) => {
        firebaseAuthPromise.current = null;
        throw err;
      });
    }
    return firebaseAuthPromise.current;
  };

  useEffect(() => {
    if (initialEngine === "firebase") getFirebaseAuth().catch(() => {});
    // Initialize before the Google button is clicked to preserve popup activation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEngine]);

  const exchangeFirebaseToken = async (idToken, mfaExtras = {}) => {
    const res = await fetch("/api/auth/firebase", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": getCsrfToken()
      },
      body: JSON.stringify({
        action: "token",
        idToken,
        ...mfaExtras
      })
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.mfaRequired) {
        setPendingFirebaseToken(idToken);
        setPostflyrMfa(true);
        setMessage(data.message || "Enter your 6-digit authenticator code to continue.");
        return { mfaRequired: true };
      }
      throw new Error(data.error || "Sign-in failed.");
    }
    await hydrateAndRedirect(data.user || null, data.redirectTo || "");
    return { success: true };
  };

  const handleModeSwitch = (nextMode) => {
    setMode(nextMode);
    setError("");
    setMessage("");
    setPostflyrMfa(false);
    setNativeMfa(null);
    setPendingFirebaseToken("");
    setNativeCode("");
    setPostflyrMfaCode("");
  };

  const handleEmailChange = (value) => {
    setEmail(value);
    if (otpSentTo && value.trim().toLowerCase() !== otpSentTo) {
      setOtpSentTo("");
      setOtpInput("");
      setEmailVerified(false);
      setVerificationToken("");
    }
  };

  const handleSendSignupOtp = async () => {
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Enter a valid email address first.");
      return;
    }

    setOtpBusy(true);
    try {
      if (authEngine === "legacy") {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "resend", email: normalizedEmail })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to send OTP.");
        setOtpSentTo(normalizedEmail);
        setResendCooldown(30);
        setMessage(`6-digit OTP sent to ${normalizedEmail}`);
      } else {
        const res = await fetch("/api/auth/firebase", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": getCsrfToken()
          },
          body: JSON.stringify({
            action: "send_signup_otp",
            email: normalizedEmail,
            name: name.trim()
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not send verification OTP.");
        setOtpSentTo(normalizedEmail);
        setOtpInput("");
        setEmailVerified(false);
        setVerificationToken("");
        setResendCooldown(30);
      }
    } catch (err) {
      setError(err.message || "Failed to send OTP.");
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifySignupOtp = async () => {
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    const cleanOtp = otpInput.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Enter the 6-digit OTP sent to your email.");
      return;
    }

    setOtpVerifyBusy(true);
    try {
      if (authEngine === "legacy") {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify_otp", email: normalizedEmail, otp: cleanOtp })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Invalid OTP code.");
        setEmailVerified(true);
        setMessage(data.message || "Email verified! Logging you into Postflyr...");
        await hydrateAndRedirect();
      } else {
        const res = await fetch("/api/auth/firebase", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": getCsrfToken()
          },
          body: JSON.stringify({
            action: "verify_signup_otp",
            email: normalizedEmail,
            otp: cleanOtp
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Invalid or expired OTP.");
        setEmailVerified(true);
        setVerificationToken(data.verificationToken || "");
      }
    } catch (err) {
      setError(err.message || "OTP verification failed.");
    } finally {
      setOtpVerifyBusy(false);
    }
  };

  const handleSendNativeSms = async () => {
    if (!nativeMfa) return;
    setError("");
    setBusy(true);
    try {
      const sdk = await import("firebase/auth");
      const auth = await getFirebaseAuth();
      const verifier = new sdk.RecaptchaVerifier(auth, "firebase-recaptcha", { size: "invisible" });
      const resolver = new sdk.PhoneAuthProvider(auth);
      const id = await resolver.verifyPhoneNumber(
        {
          multiFactorHint: nativeMfa.hints[nativeFactorIndex],
          session: nativeMfa.session
        },
        verifier
      );
      setVerificationId(id);
      setMessage("Verification SMS sent to your enrolled phone.");
    } catch (err) {
      setError(err.message || "Failed to send verification code.");
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError("");
    setMessage("");
    setGoogleBusy(true);
    try {
      const auth = await getFirebaseAuth();
      const { GoogleAuthProvider, signInWithPopup } = await import("firebase/auth");
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      if (!result?.user?.email) {
        throw new Error("Google did not return an email address.");
      }
      const idToken = await result.user.getIdToken();
      await exchangeFirebaseToken(idToken);
    } catch (err) {
      if (err?.code === "auth/multi-factor-auth-required") {
        try {
          const sdk = await import("firebase/auth");
          const auth = await getFirebaseAuth();
          setNativeMfa(sdk.getMultiFactorResolver(auth, err));
          setVerificationId("");
          setMessage("Complete Firebase multi-factor verification.");
        } catch (mfaErr) {
          setError(mfaErr.message || "Multi-factor verification required.");
        }
      } else if (err?.code !== "auth/popup-closed-by-user") {
        const messages = {
          "auth/popup-blocked": "Your browser blocked the Google sign-in window. Allow popups for Postflyr and try again.",
          "auth/unauthorized-domain": "This domain is not authorized for Firebase Google sign-in. Contact support.",
          "auth/operation-not-allowed": "Google sign-in is not enabled for this Firebase project. Contact support.",
          "auth/account-exists-with-different-credential": "This email uses another sign-in method. Log in with your existing method.",
          "auth/network-request-failed": "Google sign-in could not connect. Check your connection and try again."
        };
        setError(messages[err?.code] || err.message || "Google sign-in failed.");
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();

      // 1. Firebase Native MFA completion
      if (nativeMfa) {
        const sdk = await import("firebase/auth");
        const hint = nativeMfa.hints[nativeFactorIndex];
        const assertion =
          hint.factorId === "totp"
            ? sdk.TotpMultiFactorGenerator.assertionForSignIn(hint.uid, String(nativeCode))
            : sdk.PhoneMultiFactorGenerator.assertion(
                sdk.PhoneAuthProvider.credential(verificationId, String(nativeCode))
              );
        const result = await nativeMfa.resolveSignIn(assertion);
        const idToken = await result.user.getIdToken();
        await exchangeFirebaseToken(idToken);
        return;
      }

      // 2. Postflyr TOTP MFA completion
      if (postflyrMfa) {
        if (authEngine === "legacy") {
          const res = await fetch("/api/auth/mfa", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "login_verify",
              email: normalizedEmail,
              token: useBackupCode ? undefined : postflyrMfaCode,
              backupCode: useBackupCode ? postflyrMfaCode : undefined
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Invalid authenticator code.");
          await hydrateAndRedirect(data.user || null);
          return;
        }
        await exchangeFirebaseToken(
          pendingFirebaseToken,
          useBackupCode ? { backupCode: postflyrMfaCode } : { totpCode: postflyrMfaCode }
        );
        return;
      }

      // 3. Forgot password request
      if (mode === "reset") {
        if (!normalizedEmail) throw new Error("Enter your email address.");
        if (authEngine === "legacy") {
          const res = await fetch("/api/auth/reset-password", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "request_reset", email: normalizedEmail })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Unable to send reset link.");
          if (data.devResetToken) {
            setLegacyResetToken(data.devResetToken);
            setMode("legacy-reset-confirm");
          }
          setMessage(data.message || "Reset instructions sent to your email.");
        } else {
          const res = await fetch("/api/auth/firebase", {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": getCsrfToken()
            },
            body: JSON.stringify({ action: "reset", email: normalizedEmail })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Unable to send reset link.");
          setMessage(data.message || "Password reset email sent. Check your inbox.");
        }
        return;
      }

      // 4. Legacy reset confirmation (?resetToken=...)
      if (mode === "legacy-reset-confirm") {
        const pwdErr = validateStrongPassword(password);
        if (pwdErr) throw new Error(pwdErr);
        if (password !== confirmPassword) throw new Error("Passwords do not match.");
        const res = await fetch("/api/auth/reset-password", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "confirm_reset",
            token: legacyResetToken.trim(),
            email: normalizedEmail,
            newPassword: password
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Password reset failed.");
        setMessage("Password updated! You can now log in with your new password.");
        setPassword("");
        setConfirmPassword("");
        setMode("login");
        return;
      }

      // 5. Sign Up flow
      if (mode === "signup") {
        if (!name.trim()) throw new Error("Enter your full name.");
        if (!normalizedEmail) throw new Error("Enter your email address.");
        const pwdErr = validateStrongPassword(password);
        if (pwdErr) throw new Error(pwdErr);
        if (password !== confirmPassword) throw new Error("Passwords do not match.");

        if (authEngine === "legacy") {
          const res = await fetch("/api/auth/signup", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name.trim(), email: normalizedEmail, password })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Registration failed.");
          if (data.verificationRequired) {
            setOtpSentTo(normalizedEmail);
            setMode("legacy-verify");
            setMessage(data.message || `6-digit OTP sent to ${normalizedEmail}`);
            return;
          }
          await hydrateAndRedirect(data.user || null);
          return;
        }

        if (!emailVerified || !verificationToken) {
          throw new Error("Verify your email address with the 6-digit OTP first.");
        }

        const res = await fetch("/api/auth/firebase", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": getCsrfToken()
          },
          body: JSON.stringify({
            action: "complete_signup",
            name: name.trim(),
            email: normalizedEmail,
            password,
            verificationToken
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not create account.");
        setMessage("Account verified and ready! Entering workspace...");
        await hydrateAndRedirect(data.user || null);
        return;
      }

      // 6. Legacy email OTP verification screen
      if (mode === "legacy-verify") {
        const cleanOtp = otpInput.replace(/\s+/g, "");
        if (!/^\d{6}$/.test(cleanOtp)) throw new Error("Enter the 6-digit verification code.");
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify_otp", email: normalizedEmail, otp: cleanOtp })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Invalid OTP code.");
        await hydrateAndRedirect();
        return;
      }

      // 7. Login flow
      if (!normalizedEmail || !password) {
        throw new Error("Enter both email and password.");
      }

      if (authEngine === "legacy") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: normalizedEmail, password })
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.verificationRequired) {
            setOtpSentTo(normalizedEmail);
            setMode("legacy-verify");
            setMessage(data.message || `Enter the 6-digit OTP sent to ${normalizedEmail}`);
            return;
          }
          throw new Error(data.error || "Invalid email or password.");
        }
        if (data.mfaRequired) {
          setPostflyrMfa(true);
          setMessage(data.message || "Enter your 6-digit authenticator code.");
          return;
        }
        await hydrateAndRedirect(data.user || null, data.redirectTo || "");
        return;
      }

      // Firebase Email + Password Login (with safe fallback for MongoDB/Admin accounts)
      try {
        const sdk = await import("firebase/auth");
        const auth = await getFirebaseAuth();
        const credential = await sdk.signInWithEmailAndPassword(auth, normalizedEmail, password);
        const idToken = await credential.user.getIdToken();
        await exchangeFirebaseToken(idToken);
      } catch (fbErr) {
        if (
          fbErr?.code === "auth/invalid-credential" ||
          fbErr?.code === "auth/wrong-password" ||
          fbErr?.code === "auth/user-not-found"
        ) {
          const legacyRes = await fetch("/api/auth/login", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: normalizedEmail, password })
          });
          const legacyData = await legacyRes.json().catch(() => null);
          if (legacyRes.ok && legacyData?.success) {
            if (legacyData.mfaRequired) {
              setAuthEngine("legacy");
              setPostflyrMfa(true);
              setMessage(legacyData.message || "Enter your 6-digit authenticator code.");
              return;
            }
            await hydrateAndRedirect(legacyData.user || null, legacyData.redirectTo || "");
            return;
          }
        }
        throw fbErr;
      }
    } catch (err) {
      if (err?.code === "auth/multi-factor-auth-required") {
        try {
          const sdk = await import("firebase/auth");
          const auth = await getFirebaseAuth();
          setNativeMfa(sdk.getMultiFactorResolver(auth, err));
          setVerificationId("");
          setMessage("Complete Firebase multi-factor verification.");
        } catch (mfaErr) {
          setError(mfaErr.message || "Multi-factor authentication required.");
        }
      } else if (
        err?.code === "auth/invalid-credential" ||
        err?.code === "auth/wrong-password" ||
        err?.code === "auth/user-not-found"
      ) {
        setError("Incorrect email or password. Try again or reset your password.");
      } else if (err?.code === "auth/too-many-requests") {
        setError("Too many failed login attempts. Please wait a minute and try again.");
      } else {
        setError(err.message || "Authentication failed.");
      }
    } finally {
      setBusy(false);
    }
  };

  const canSubmitSignup =
    mode === "signup" &&
    name.trim().length >= 2 &&
    email.trim().includes("@") &&
    password.length > 0 &&
    confirmPassword.length > 0 &&
    (authEngine === "legacy" || emailVerified);

  const canSubmitLogin = mode === "login" && email.trim().includes("@") && password.length > 0;

  const isContinueEnabled = (() => {
    if (busy || redirecting) return false;
    if (nativeMfa) {
      if (nativeMfa.hints[nativeFactorIndex]?.factorId === "phone" && !verificationId) return false;
      return nativeCode.trim().length >= 4;
    }
    if (postflyrMfa) return postflyrMfaCode.trim().length >= 4;
    if (mode === "signup") return canSubmitSignup;
    if (mode === "login") return canSubmitLogin;
    if (mode === "reset") return email.trim().includes("@");
    if (mode === "legacy-reset-confirm") return password.length > 0 && confirmPassword.length > 0;
    if (mode === "legacy-verify") return otpInput.replace(/\s+/g, "").length === 6;
    return true;
  })();

  const signupPasswordHint = mode === "signup" && password.length > 0 ? validateStrongPassword(password) : "";

  const leftHeadline =
    mode === "signup"
      ? "Automate social posts, inbox & ads in minutes"
      : mode === "reset" || mode === "legacy-reset-confirm"
      ? "Recover access to your Postflyr workspace"
      : "Publish smarter across every social channel";

  const rightEyebrow = nativeMfa || postflyrMfa
    ? "TWO-FACTOR SECURITY"
    : mode === "signup"
    ? "GET STARTED FREE"
    : mode === "reset" || mode === "legacy-reset-confirm"
    ? "ACCOUNT RECOVERY"
    : mode === "legacy-verify"
    ? "VERIFY YOUR EMAIL"
    : "WELCOME BACK";

  const rightTitle = nativeMfa || postflyrMfa
    ? "Verify your identity"
    : mode === "signup"
    ? "Sign up for Postflyr"
    : mode === "reset"
    ? "Reset your password"
    : mode === "legacy-reset-confirm"
    ? "Set a new password"
    : mode === "legacy-verify"
    ? "Enter 6-digit OTP"
    : "Log in to Postflyr";

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-white text-[#17172E]">
      {/* Left Brand Showcase Panel — Clean Blue-700/800 Split Proportions */}
      <aside className="lg:w-[44%] bg-gradient-to-br from-blue-50 via-[#F4F8FF] to-blue-100/75 px-7 py-7 sm:px-10 lg:px-12 lg:py-9 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-blue-100">
        <div>
          <Link href="/" className="inline-block focus:outline-none">
            <BrandLogo showTagline size="md" />
          </Link>

          <h1 className="mt-6 text-[25px] sm:text-[30px] font-bold tracking-tight leading-[1.2] text-slate-900 max-w-[430px]">
            {leftHeadline}
          </h1>
        </div>

        {/* Large Clean 3D Visual Showcase */}
        <div className="my-5 lg:my-6 mx-auto w-full max-w-[440px]">
          <div className="rounded-3xl bg-white/80 p-2 shadow-[0_22px_52px_rgba(29,78,216,0.14)] border border-white overflow-hidden">
            <img
              src="/images/auth-showcase-3d.jpg"
              alt="Postflyr Social Media Workspace"
              className="w-full h-[270px] sm:h-[320px] lg:h-[345px] object-cover object-top rounded-2xl bg-blue-50"
            />
          </div>
        </div>

        {/* Bottom Capabilities Strip */}
        <div>
          <div className="flex items-center gap-3 mb-2.5">
            <div className="h-px flex-1 bg-blue-200/80" />
            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
              Powering high-converting social workflows
            </span>
            <div className="h-px flex-1 bg-blue-200/80" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {WORKFLOW_PILLS.map((label) => (
              <div
                key={label}
                className="rounded-lg bg-white/95 border border-blue-100 px-2 py-2 text-center text-[11px] font-medium text-slate-700 shadow-2xs truncate"
              >
                {label}
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Right Clean Auth Form Panel */}
      <main className="lg:w-[56%] bg-white px-6 py-5 sm:px-12 lg:px-16 flex flex-col justify-between">
        {/* Top Utility Bar */}
        <div className="flex items-center justify-between gap-4 text-[13px]">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[#667085] hover:text-[#17172E] font-medium transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </Link>

          <div className="text-[#667085]">
            {mode === "signup" ? (
              <>
                Already a member?{" "}
                <button
                  type="button"
                  onClick={() => handleModeSwitch("login")}
                  className="font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors"
                >
                  Log in
                </button>
              </>
            ) : (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => handleModeSwitch("signup")}
                  className="font-semibold text-[#1D4ED8] hover:text-[#1E40AF] transition-colors"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>

        {/* Centered Auth Container */}
        <div className="w-full max-w-[400px] mx-auto my-auto py-4">
          <p className="text-[11px] font-bold tracking-[0.09em] uppercase text-[#98A2B3] mb-1">
            {rightEyebrow}
          </p>
          <h2 className="text-[25px] font-bold tracking-tight text-[#17172E] mb-4">
            {rightTitle}
          </h2>

          {authEngine === "firebase" && configLoaded && !configStatus.ready && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800">
              Firebase Web API key is not configured. Add <code>FIREBASE_WEB_API_KEY</code> or use{" "}
              <button
                type="button"
                onClick={() => setAuthEngine("legacy")}
                className="font-semibold underline"
              >
                Workspace Login
              </button>
              .
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700 leading-snug"
            >
              {error}
              {authEngine === "legacy" && error.toLowerCase().includes("firebase") && (
                <div className="mt-1.5">
                  <Link
                    href="/firebase-login?mode=signup"
                    className="font-semibold text-[#1D4ED8] underline"
                  >
                    Continue with Firebase Sign-Up →
                  </Link>
                </div>
              )}
            </div>
          )}

          {message && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.5px] font-medium text-emerald-700 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{message}</span>
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="space-y-3.5" noValidate>
            {/* Native Firebase MFA Prompt */}
            {nativeMfa && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {nativeMfa.hints.map((h, i) => (
                    <button
                      key={h.uid || i}
                      type="button"
                      onClick={() => {
                        setNativeFactorIndex(i);
                        setVerificationId("");
                      }}
                      className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold border transition-colors ${
                        nativeFactorIndex === i
                          ? "bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]"
                          : "bg-white border-[#E9EAF3] text-[#667085]"
                      }`}
                    >
                      {h.displayName || h.phoneNumber || h.factorId}
                    </button>
                  ))}
                </div>

                {nativeMfa.hints[nativeFactorIndex]?.factorId === "phone" && !verificationId && (
                  <button
                    type="button"
                    onClick={handleSendNativeSms}
                    disabled={busy}
                    className="w-full h-11 rounded-xl border border-[#1D4ED8] text-[#1D4ED8] hover:bg-[#EFF6FF] text-[13.5px] font-semibold transition-colors"
                  >
                    Send SMS Verification Code
                  </button>
                )}

                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={nativeCode}
                    onChange={(e) => setNativeCode(e.target.value)}
                    placeholder="Enter verification code"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                    autoFocus
                  />
                </div>
              </div>
            )}

            {/* Postflyr TOTP MFA Prompt */}
            {!nativeMfa && postflyrMfa && (
              <div className="space-y-3">
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={postflyrMfaCode}
                    onChange={(e) => setPostflyrMfaCode(e.target.value)}
                    placeholder={useBackupCode ? "Enter backup recovery code" : "6-digit authenticator code"}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 font-mono tracking-wider"
                    autoFocus
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUseBackupCode((prev) => !prev);
                    setPostflyrMfaCode("");
                  }}
                  className="text-[12.5px] font-medium text-[#1D4ED8] hover:text-[#1E40AF]"
                >
                  {useBackupCode ? "Use 6-digit authenticator app instead" : "Use a single-use backup code"}
                </button>
              </div>
            )}

            {/* Standard Auth Views */}
            {!nativeMfa && !postflyrMfa && mode === "signup" && (
              <>
                <div className="relative">
                  <User className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    name="name"
                    autoComplete="name"
                    placeholder="Full name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                    required
                  />
                </div>

                {/* Email + Send OTP Inline Row (Techmine Signature UI) */}
                <div className="flex items-stretch gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Mail className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => handleEmailChange(e.target.value)}
                      className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                      required
                    />
                  </div>
                  {authEngine === "firebase" && (
                    emailVerified ? (
                      <span className="h-11 px-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[13px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[#16A36A]" />
                        Verified
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendSignupOtp}
                        disabled={otpBusy || resendCooldown > 0 || !email.trim().includes("@")}
                        className="h-11 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#E2E5F1] disabled:text-[#8E96B0] text-white text-[13px] font-semibold whitespace-nowrap transition-colors shrink-0 inline-flex items-center gap-1.5"
                      >
                        {otpBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {otpSentTo
                          ? formatResendCountdown(resendCooldown)
                          : "Send OTP"}
                      </button>
                    )
                  )}
                </div>

                {/* Inline Green OTP Status + 6-digit OTP Verify Row */}
                {authEngine === "firebase" && otpSentTo && (
                  <>
                    <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-[12.5px] font-medium text-[#047857] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A36A]" />
                      <span className="truncate">
                        {emailVerified
                          ? `Email verified (${otpSentTo})`
                          : `6-digit OTP sent to ${otpSentTo}`}
                      </span>
                    </div>

                    {!emailVerified && (
                      <div className="flex items-stretch gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="Enter 6-digit OTP"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, ""))}
                          className="flex-1 min-w-0 h-11 px-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] font-mono tracking-[0.2em] text-[#17172E] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#98A2B3] focus:outline-none focus:border-[#16A36A] focus:ring-2 focus:ring-[#16A36A]/15"
                        />
                        <button
                          type="button"
                          onClick={handleVerifySignupOtp}
                          disabled={otpVerifyBusy || otpInput.length !== 6}
                          className="h-11 px-4 rounded-xl bg-[#16A36A] hover:bg-[#15803D] disabled:bg-[#D1FAE5] disabled:text-[#047857] text-white text-[13px] font-semibold whitespace-nowrap transition-colors shrink-0 inline-flex items-center gap-1.5"
                        >
                          {otpVerifyBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Verify OTP
                        </button>
                      </div>
                    )}
                  </>
                )}

                <div className="relative">
                  <Lock className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="new-password"
                    placeholder="Password (min 10 chars, Aa1!)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 pl-10 pr-10 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98A2B3] hover:text-[#667085]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {signupPasswordHint && (
                  <p className="text-[11.5px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    {signupPasswordHint} (Requires 10+ chars with A-Z, a-z, 0-9 &amp; symbol like !@#$)
                  </p>
                )}

                <div className="relative">
                  <Lock className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    name="confirmPassword"
                    autoComplete="new-password"
                    placeholder="Confirm password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full h-11 pl-10 pr-10 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98A2B3] hover:text-[#667085]"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {confirmPassword && confirmPassword !== password && (
                  <p className="text-[12px] text-rose-600">Passwords do not match yet.</p>
                )}
              </>
            )}

            {!nativeMfa && !postflyrMfa && mode === "login" && (
              <>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                    required
                  />
                </div>

                <div className="relative">
                  <Lock className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="current-password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 pl-10 pr-10 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98A2B3] hover:text-[#667085]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </>
            )}

            {!nativeMfa && !postflyrMfa && mode === "reset" && (
              <div className="relative">
                <Mail className="w-4 h-4 text-[#98A2B3] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder="Enter your account email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] placeholder:text-[#98A2B3] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                  required
                />
              </div>
            )}

            {!nativeMfa && !postflyrMfa && mode === "legacy-reset-confirm" && (
              <>
                <input
                  type="text"
                  placeholder="Reset token"
                  value={legacyResetToken}
                  onChange={(e) => setLegacyResetToken(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[13.5px] font-mono text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                  required
                />
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="New password (min 10 chars, Aa1!)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                  required
                />
                <input
                  type={showConfirmPassword ? "text" : "password"}
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[14px] text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                  required
                />
              </>
            )}

            {!nativeMfa && !postflyrMfa && mode === "legacy-verify" && (
              <div className="space-y-3">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit OTP"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, ""))}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#D9DCEB] bg-white text-[15px] font-mono tracking-[0.25em] text-center text-[#17172E] focus:outline-none focus:border-[#1D4ED8]"
                  required
                />
                <button
                  type="button"
                  onClick={handleSendSignupOtp}
                  disabled={otpBusy || resendCooldown > 0}
                  className="text-[12.5px] font-semibold text-[#1D4ED8] hover:text-[#1E40AF]"
                >
                  {formatResendCountdown(resendCooldown)}
                </button>
              </div>
            )}

            {/* Primary Continue Button */}
            <button
              type="submit"
              disabled={!isContinueEnabled}
              className="w-full h-11 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#E4E7F2] disabled:text-[#8E96B0] text-white text-[14px] font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
            >
              {(busy || redirecting) && <Loader2 className="w-4 h-4 animate-spin" />}
              {redirecting
                ? "Entering Workspace..."
                : busy
                ? "Please wait..."
                : nativeMfa || postflyrMfa
                ? "Verify & Continue"
                : mode === "reset"
                ? "Send reset link"
                : mode === "legacy-reset-confirm"
                ? "Update password"
                : mode === "legacy-verify"
                ? "Verify email"
                : "Continue"}
            </button>
          </form>

          {/* Forgot password / Back to login links */}
          {!nativeMfa && !postflyrMfa && (
            <div className="mt-4 text-center">
              {mode === "login" ? (
                <button
                  type="button"
                  onClick={() => handleModeSwitch("reset")}
                  className="text-[13px] font-medium text-[#1D4ED8] hover:text-[#1E40AF] transition-colors"
                >
                  Forgot password?
                </button>
              ) : mode === "reset" || mode === "legacy-reset-confirm" || mode === "legacy-verify" ? (
                <button
                  type="button"
                  onClick={() => handleModeSwitch("login")}
                  className="text-[13px] font-medium text-[#1D4ED8] hover:text-[#1E40AF] transition-colors"
                >
                  Back to Log in
                </button>
              ) : null}
            </div>
          )}

          {/* Google SSO Option (Firebase Mode) */}
          {authEngine === "firebase" && !nativeMfa && !postflyrMfa && (mode === "login" || mode === "signup") && (
            <div className="mt-5">
              <div className="flex items-center gap-3 mb-4">
                <div className="h-px flex-1 bg-[#E9EAF3]" />
                <span className="text-[11.5px] font-medium text-[#98A2B3] uppercase">or</span>
                <div className="h-px flex-1 bg-[#E9EAF3]" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleBusy || busy || (configLoaded && !configStatus.ready)}
                className="w-full h-11 rounded-xl border border-[#D9DCEB] bg-white hover:bg-[#F7F8FC] disabled:opacity-50 text-[#17172E] text-[13.5px] font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                {googleBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                    />
                  </svg>
                )}
                Continue with Google
              </button>
            </div>
          )}

          {mode === "signup" && (
            <p className="mt-5 text-[11.5px] text-center text-[#98A2B3] leading-relaxed">
              No credit card required · By signing up, you agree to our{" "}
              <Link href="/terms" className="text-[#1D4ED8] font-medium hover:underline">
                Terms
              </Link>{" "}
              &amp;{" "}
              <Link href="/privacy" className="text-[#1D4ED8] font-medium hover:underline">
                Privacy Policy
              </Link>
              .
            </p>
          )}

          {legacyVerifiedNotice && (
            <p className="mt-3 text-[12px] text-center text-[#667085]">
              {legacyVerifiedNotice}
            </p>
          )}

          <div id="firebase-recaptcha" />
        </div>

        {/* Footer Strip */}
        <div className="pt-4 border-t border-[#F2F4F7] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#98A2B3]">
          <span>© {new Date().getFullYear()} Postflyr · Multi-Tenant Social SaaS</span>
          {authEngine === "firebase" ? (
            <button
              type="button"
              onClick={() => {
                setAuthEngine("legacy");
                setError("");
                setMessage("");
              }}
              className="hover:text-[#1D4ED8] transition-colors font-medium"
            >
              Workspace / Token Sign-In
            </button>
          ) : (
            <Link
              href="/firebase-login"
              className="hover:text-[#1D4ED8] transition-colors font-medium"
            >
              Firebase &amp; Google Sign-In
            </Link>
          )}
        </div>
      </main>
    </div>
  );
}
