import { getApps, initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
export function firebaseAuth() {
  const projectId=process.env.FIREBASE_PROJECT_ID;
  if (!projectId || !process.env.FIREBASE_WEB_API_KEY) throw new Error("Firebase Authentication is not configured.");
  let app=getApps().find(a=>a.name==="postflyr-identity");
  if (!app) {
    const email=process.env.FIREBASE_CLIENT_EMAIL, privateKey=process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g,"\n");
    if (Boolean(email)!==Boolean(privateKey)) throw new Error("Firebase service account configuration is incomplete.");
    app=initializeApp({projectId,credential:email ? cert({projectId,clientEmail:email,privateKey}) : applicationDefault()},"postflyr-identity");
  }
  return getAuth(app);
}
export async function firebaseIdentityRequest(action,body,fetcher=fetch) {
  if (!["signUp","signInWithPassword","sendOobCode"].includes(action) || !process.env.FIREBASE_WEB_API_KEY)
    throw new Error("Firebase Authentication is not configured.");
  const res=await fetcher("https://identitytoolkit.googleapis.com/v1/accounts:"+action+"?key="+encodeURIComponent(process.env.FIREBASE_WEB_API_KEY),{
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
    return !record.disabled && (!Number.isFinite(validAfter) || Date.parse(session.createdAt)>=validAfter);
  } catch { return false; }
}
