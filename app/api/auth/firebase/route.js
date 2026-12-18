import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { firebaseAuth, firebaseIdentityRequest } from "@/lib/firebaseIdentity";
import { registerUser } from "@/lib/db";
import { createSession, attachSessionCookies } from "@/lib/security/session";
import { getClientIp } from "@/lib/security/rateLimit";
import { firebaseRateLimit } from "@/lib/firebaseRateLimit.mjs";
import { isPlatformAdminRole } from "@/lib/security/rbac";
import { verifyTotpCode, verifyBackupCode } from "@/lib/security/totp";
import { validatePasswordPolicy } from "@/lib/security/password";
export const dynamic="force-dynamic";
const json=(body,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req) {
  const origin=new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || req.url).origin;
  if (req.headers.get("origin")!==origin) return json({error:"Invalid origin."},403);
  let db;
  try {
    db=(await clientPromise).db("postfly");
    if (!await firebaseRateLimit(db,"firebase:ip:"+getClientIp(req),20)) return json({error:"Too many attempts."},429);
  } catch { return json({error:"Authentication storage unavailable."},503); }
  const input=await req.json().catch(()=>null);
  if (!input || !["signup","login","resend","reset","token"].includes(input.action)) return json({error:"Invalid request."},400);
  const email=String(input.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254) return json({error:"Enter a valid email."},400);
  try {
    if (!await firebaseRateLimit(db,"firebase:email:"+email,30)) return json({error:"Too many attempts."},429);
    const admin=firebaseAuth();
    if (input.action==="reset") {
      await firebaseIdentityRequest("sendOobCode",{requestType:"PASSWORD_RESET",email}).catch(()=>{});
      return json({success:true,message:"If the account exists, a reset email has been requested."});
    }
    if (input.action!=="token" && (typeof input.password!=="string" || input.password.length<6 || input.password.length>128)) return json({error:"Enter a valid password."},400);
    if (input.action==="signup") {
      const policy=validatePasswordPolicy(input.password,{email,name:input.name});
      if (!policy.valid) return json({error:policy.errors[0]},400);
    }
    if (input.action==="token" && (typeof input.idToken!=="string" || input.idToken.length>16000)) return json({error:"Invalid token."},400);
    const credentials=input.action==="token" ? {idToken:input.idToken} :
      await firebaseIdentityRequest(input.action==="signup"?"signUp":"signInWithPassword",
        {email,password:input.password,returnSecureToken:true});
    if (!credentials.idToken) return json({error:"Complete Firebase multi-factor authentication with your configured provider."},401);
    if (input.action==="signup" || input.action==="resend") {
      await firebaseIdentityRequest("sendOobCode",{requestType:"VERIFY_EMAIL",idToken:credentials.idToken});
      return json({success:true,message:"Verification email requested. Verify your email, then sign in."});
    }
    const claims=await admin.verifyIdToken(credentials.idToken,true);
    if (!["password","google.com"].includes(claims.firebase?.sign_in_provider)) return json({error:"Unsupported sign-in provider."},403);
    if (!claims.email_verified || claims.email?.toLowerCase()!==email) return json({error:"Verify your Firebase email first."},403);
    let user=await db.collection("users").findOne({firebaseUid:claims.uid});
    if(user && user.email?.toLowerCase()!==email)
      return json({error:"Your verified email has changed. Contact support to update your workspace."},403);
    let needsLink=false;
    if (!user) {
      const existing=await db.collection("users").findOne({email});
      if (existing && (!existing.emailVerified || isPlatformAdminRole(existing.role))) return json({error:"Use the existing secure login for this account."},403);
      if (existing) user=existing;
      else {
        const created=await registerUser({name:String(input.name || (email.split("@")[0]+" User")).slice(0,100),
          email,password:randomBytes(32).toString("base64url")+"Aa1!"});
        user=await db.collection("users").findOne({userId:created.userId});
      }
      needsLink=true;
    }
    if (/^(suspended|blocked|disabled|deleted)$/i.test(user.status || "") || isPlatformAdminRole(user.role))
      return json({error:"Use the existing secure login for this account."},403);
    if (user.mfaEnabled) {
      let verified=false;
      if (input.totpCode) verified=verifyTotpCode(user.totpSecretEncrypted,String(input.totpCode));
      else if (input.backupCode) {
        const backup=verifyBackupCode(String(input.backupCode),user.totpBackupCodes || []);
        if (backup.valid) {
          const updated=await db.collection("users").updateOne({userId:user.userId,totpBackupCodes:user.totpBackupCodes},
            {$set:{totpBackupCodes:backup.remainingHashes}});
          verified=Boolean(updated.modifiedCount);
        }
      }
      if (!verified) return json({error:"Enter a valid authenticator or recovery code.",mfaRequired:true},401);
    }
    if (needsLink) {
      const linked=await db.collection("users").updateOne({userId:user.userId,$or:[{firebaseUid:{$exists:false}},{firebaseUid:claims.uid}]},
        {$set:{firebaseUid:claims.uid,emailVerified:true}});
      if (!linked.matchedCount) return json({error:"Account linking denied."},403);
      await db.collection("sessions").updateMany({userId:user.userId,revokedAt:null},
        {$set:{revokedAt:new Date().toISOString(),revokeReason:"FIREBASE_LINKED"}});
    }
    const bundle=await createSession({user,req,mfaVerified:true,authProvider:"firebase"});
    const res=json({success:true});
    attachSessionCookies(res,bundle);
    return res;
  } catch {
    return json({error:"Firebase sign-in failed or is not configured."},401);
  }
}
