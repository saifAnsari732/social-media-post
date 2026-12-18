import { getApps, initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { firebaseFederatedCredential } from "./firebaseFederation.mjs";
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
export async function firebaseIdentityRequest(action,body,fetcher=fetch) {
  if (!["signUp","signInWithPassword","sendOobCode"].includes(action) || !process.env.FIREBASE_WEB_API_KEY)
    throw new Error("Firebase Authentication is not configured.");
  const res=await fetcher(identityOrigin()+"/v1/accounts:"+action+"?key="+encodeURIComponent(process.env.FIREBASE_WEB_API_KEY),{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
  });
  const data=await res.json();
  if (!res.ok) throw new Error("Firebase authentication request failed.");
  return data;
}
// Firebase account disablement and refresh-token revocation also invalidate
// Postflyr sessions created through Firebase.
export async function firebaseSessionActive(session,user) {
  if (session.authProvider!=="firebase") return !user?.firebaseUid;
  if (!user?.firebaseUid) return false;
  try {
    const record=await firebaseAuth().getUser(user.firebaseUid);
    const validAfter=Date.parse(record.tokensValidAfterTime || "");
    return !record.disabled && record.emailVerified && record.email?.toLowerCase()===user.email?.toLowerCase()
      && (!Number.isFinite(validAfter) || Date.parse(session.createdAt)>=validAfter);
  } catch { return false; }
}
