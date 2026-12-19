import crypto from "node:crypto";
import { getApps, initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { firebaseFederatedCredential } from "./firebaseFederation.mjs";
import { isPlatformAdminRole } from "./security/rbac.js";

const SECURE_TOKEN_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let cachedCerts = { certs: null, expiresAt: 0 };

export function hasFirebaseAdminCredentials() {
  return Boolean(
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
      (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) ||
      (process.env.FIREBASE_WIF_AUDIENCE && process.env.FIREBASE_WIF_SERVICE_ACCOUNT)
  );
}
function identityOrigin() {
  const emulator=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if(!emulator) return "https://identitytoolkit.googleapis.com";
  if(!/^127\.0\.0\.1:\d{1,5}$/.test(emulator) || !process.env.FIREBASE_PROJECT_ID?.startsWith("demo-"))
    throw new Error("Authentication emulator requires a loopback host and demo project.");
  return "http://"+emulator+"/identitytoolkit.googleapis.com";
}
export function firebaseAuth() {
  identityOrigin();
  const projectId=process.env.FIREBASE_PROJECT_ID;
  if (!projectId || !process.env.FIREBASE_WEB_API_KEY) throw new Error("Firebase Authentication is not configured.");
  let app=getApps().find(a=>a.name==="postflyr-identity");
  if (!app) {
    const email=process.env.FIREBASE_CLIENT_EMAIL, privateKey=process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g,"\n");
    const audience=process.env.FIREBASE_WIF_AUDIENCE;
    const serviceAccount=process.env.FIREBASE_WIF_SERVICE_ACCOUNT;
    if (Boolean(audience)!==Boolean(serviceAccount) || Boolean(email)!==Boolean(privateKey) || (audience && email))
      throw new Error("Firebase service account configuration is incomplete or ambiguous.");
    let credential;
    if (audience) credential=firebaseFederatedCredential({audience,serviceAccount,projectId});
    else credential=email ? cert({projectId,clientEmail:email,privateKey}) : applicationDefault();
    app=initializeApp({projectId,credential},"postflyr-identity");
  }
  return getAuth(app);
}
const SAFE_IDENTITY_ERRORS = {
  EMAIL_EXISTS: "An account with this email already exists in Firebase.",
  OPERATION_NOT_ALLOWED: "Email/Password sign-in is not enabled in Firebase Authentication for this project.",
  TOO_MANY_ATTEMPTS_TRY_LATER: "Too many authentication attempts. Please try again later.",
  EMAIL_NOT_FOUND: "No account found with this email address.",
  INVALID_PASSWORD: "Invalid email or password.",
  INVALID_LOGIN_CREDENTIALS: "Invalid email or password.",
  USER_DISABLED: "This account has been disabled."
};

export async function firebaseIdentityRequest(action,body,fetcher=fetch) {
  if (!["signUp","signInWithPassword","sendOobCode","lookup"].includes(action) || !process.env.FIREBASE_WEB_API_KEY)
    throw new Error("Firebase Authentication is not configured.");
  const res=await fetcher(identityOrigin()+"/v1/accounts:"+action+"?key="+encodeURIComponent(process.env.FIREBASE_WEB_API_KEY),{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
  });
  const data=await res.json();
  if (!res.ok) {
    const code = String(data?.error?.message || "").split(":")[0].trim();
    const safeMsg = SAFE_IDENTITY_ERRORS[code] || "Firebase authentication request failed.";
    const err = new Error(safeMsg);
    err.firebaseCode = code || null;
    throw err;
  }
  return data;
}
async function getFirebasePublicCerts(fetcher = fetch, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCerts.certs && now < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const res = await fetcher(SECURE_TOKEN_CERTS_URL, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error("Unable to fetch Firebase verification certificates.");
  const certs = await res.json();
  const cacheControl = res.headers?.get?.("cache-control") || "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 300000;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

export async function verifyFirebaseIdToken(idToken, fetcher = fetch) {
  if (typeof idToken !== "string" || !idToken) {
    throw new Error("Invalid Firebase token.");
  }
  if (hasFirebaseAdminCredentials()) {
    return firebaseAuth().verifyIdToken(idToken, true);
  }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId || !process.env.FIREBASE_WEB_API_KEY) {
    throw new Error("Firebase Authentication is not configured.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed Firebase ID token.");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new Error("Unsupported Firebase token algorithm.");
  }
  let certs = await getFirebasePublicCerts(fetcher, false);
  let pem = certs?.[header.kid];
  if (!pem) {
    certs = await getFirebasePublicCerts(fetcher, true);
    pem = certs?.[header.kid];
  }
  if (!pem) throw new Error("Unknown Firebase signing certificate.");

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  if (!verifier.verify(pem, parts[2], "base64url")) {
    throw new Error("Invalid Firebase token signature.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Firebase token audience or issuer mismatch.");
  }
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) {
    throw new Error("Invalid Firebase subject.");
  }
  if (!(Number(claims.exp) > nowSec) || Number(claims.iat) > nowSec + 300 || Number(claims.auth_time) > nowSec + 300) {
    throw new Error("Firebase token expired or not yet valid.");
  }

  // Live revocation & disabled account check via Firebase Identity Toolkit
  const lookup = await firebaseIdentityRequest("lookup", { idToken }, fetcher);
  const account = Array.isArray(lookup?.users) ? lookup.users[0] : null;
  if (!account || account.localId !== claims.sub || account.disabled) {
    throw new Error("Firebase account is disabled or unavailable.");
  }
  if (account.validSince && Number(claims.auth_time) < Number(account.validSince)) {
    throw new Error("Firebase session has been revoked.");
  }
  return {
    ...claims,
    uid: claims.sub,
    email: account.email || claims.email,
    email_verified: Boolean(account.emailVerified ?? claims.email_verified),
    name: account.displayName || claims.name
  };
}

// Firebase account disablement and refresh-token revocation also invalidate
// Postflyr sessions created through Firebase.
export async function firebaseSessionActive(session,user) {
  if (session.authProvider!=="firebase" && !isPlatformAdminRole(user?.role)) return !user?.firebaseUid;
  if (!user?.firebaseUid) return session.authProvider!=="firebase" ? true : false;
  if (!hasFirebaseAdminCredentials()) {
    return !user?.disabled && user?.emailVerified !== false && !/^(suspended|blocked|disabled|deleted)$/i.test(user?.status || "");
  }
  try {
    const record=await firebaseAuth().getUser(user.firebaseUid);
    const validAfter=Date.parse(record.tokensValidAfterTime || "");
    return !record.disabled && record.emailVerified && record.email?.toLowerCase()===user.email?.toLowerCase()
      && (!Number.isFinite(validAfter) || Date.parse(session.createdAt)>=validAfter);
  } catch { return false; }
}
