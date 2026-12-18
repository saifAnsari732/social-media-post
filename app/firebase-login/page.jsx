"use client";
import { useState } from "react";
import Link from "next/link";
import { setStoredUser } from "@/lib/user";
export default function FirebaseLogin() {
  const [action,setAction]=useState("login");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [mfa,setMfa]=useState(false);
  const [recovery,setRecovery]=useState(false);
  const [tokenSession,setTokenSession]=useState(null);
  const [nativeMfa,setNativeMfa]=useState(null);
  const [factorIndex,setFactorIndex]=useState(0);
  const [verificationId,setVerificationId]=useState("");
  async function finishLogin() {
    const res=await fetch("/api/auth/me",{cache:"no-store"});
    const data=await res.json();
    if (!res.ok || !data.authenticated) throw new Error("Could not load your workspace session.");
    setStoredUser(data.user);
    window.location.assign(sessionStorage.getItem("postfly_invite")?"/join-team":"/dashboard");
  }
  async function submit(e) {
    e.preventDefault(); setBusy(true); setMessage("");
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (nativeMfa) {
        const sdk=await import("firebase/auth");
        const hint=nativeMfa.hints[factorIndex];
        const assertion=hint.factorId==="totp" ?
          sdk.TotpMultiFactorGenerator.assertionForSignIn(hint.uid,String(fields.nativeCode)) :
          sdk.PhoneMultiFactorGenerator.assertion(sdk.PhoneAuthProvider.credential(verificationId,String(fields.nativeCode)));
        const result=await nativeMfa.resolveSignIn(assertion);
        setNativeMfa(null);
        await exchangeSession(result);
        return;
      }
      if (action==="login" && !tokenSession) {
        const auth=await clientAuth();
        const sdk=await import("firebase/auth");
        try {
          const result=await sdk.signInWithEmailAndPassword(auth,String(fields.email),String(fields.password));
          await exchangeSession(result);
        } catch(error) {
          if (error.code!=="auth/multi-factor-auth-required") throw error;
          setNativeMfa(sdk.getMultiFactorResolver(auth,error)); setFactorIndex(0); setVerificationId("");
          setMessage("Complete Firebase multi-factor verification.");
        }
        return;
      }
      const payload=tokenSession ? {...fields,...tokenSession,action:"token"} : {...fields,action};
      const res=await fetch("/api/auth/firebase",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const data=await res.json();
      if (data.mfaRequired) setMfa(true);
      if (!res.ok) throw new Error(data.error);
      if (action==="login" || tokenSession) await finishLogin();
      else setMessage(data.message);
    } catch(e) { setMessage(e.message); } finally { setBusy(false); }
  }
  async function clientAuth() {
      const response=await fetch("/api/auth/firebase/config");
      const {enabled,config}=await response.json();
      if (!enabled) throw new Error("Firebase is not configured.");
      const {getApps,initializeApp}=await import("firebase/app");
      const {getAuth,setPersistence,inMemoryPersistence}=await import("firebase/auth");
      const app=getApps().find(a=>a.name==="postflyr-web") || initializeApp(config,"postflyr-web");
      const auth=getAuth(app);
      await setPersistence(auth,inMemoryPersistence);
      return auth;
  }
  async function exchangeSession(result) {
      if (!result.user.email) throw new Error("Firebase did not provide an email.");
      const session={email:result.user.email,idToken:await result.user.getIdToken()};
      const exchange=await fetch("/api/auth/firebase",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...session,action:"token"})});
      const data=await exchange.json();
      if (data.mfaRequired) { setTokenSession(session); setAction("login"); setMfa(true); setMessage(data.error); return; }
      if (!exchange.ok) throw new Error(data.error || "Sign-in failed.");
      await finishLogin();
  }
  async function startNativeMfa(auth,error) {
    const sdk=await import("firebase/auth");
    setNativeMfa(sdk.getMultiFactorResolver(auth,error)); setFactorIndex(0); setVerificationId("");
    setMessage("Complete Firebase multi-factor verification.");
  }
  async function sendCode() {
    setBusy(true); setMessage("");
    try {
      const sdk=await import("firebase/auth");
      const auth=await clientAuth();
      const verifier=new sdk.RecaptchaVerifier(auth,"firebase-recaptcha",{size:"invisible"});
      try {
        const id=await new sdk.PhoneAuthProvider(auth).verifyPhoneNumber({
          multiFactorHint:nativeMfa.hints[factorIndex],session:nativeMfa.session
        },verifier);
        setVerificationId(id); setMessage("Verification code sent.");
      } finally { verifier.clear(); }
    } catch(e) { setMessage(e.message || "Could not send verification code."); }
    finally { setBusy(false); }
  }
  async function googleLogin() {
    setBusy(true); setMessage(""); setMfa(false); setTokenSession(null); setNativeMfa(null);
    let auth;
    try {
      auth=await clientAuth();
      const {GoogleAuthProvider,signInWithPopup}=await import("firebase/auth");
      const result=await signInWithPopup(auth,new GoogleAuthProvider());
      await exchangeSession(result);
    } catch(e) {
      if (auth && e.code==="auth/multi-factor-auth-required") await startNativeMfa(auth,e);
      else setMessage(e.message || "Google sign-in failed.");
    }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-md space-y-4 p-6">
    <h1 className="text-2xl font-bold">Firebase Authentication</h1>
    <button type="button" disabled={busy} onClick={googleLogin} className="rounded border bg-white px-4 py-2">Continue with Google</button>
    <div className="flex flex-wrap gap-2">{["login","signup","resend","reset"].map(a=><button key={a} onClick={()=>{setAction(a);setMessage("");setMfa(false);setRecovery(false);setTokenSession(null);setNativeMfa(null);setVerificationId("");}}
      className={"rounded border px-3 py-2 "+(action===a?"bg-indigo-100":"bg-white")}>{a}</button>)}</div>
    <form onSubmit={submit} className="space-y-3 rounded-xl border bg-white p-4">
      {action==="signup" && <label className="block">Name<input name="name" required className="block w-full rounded border p-2"/></label>}
      {!tokenSession && !nativeMfa && <label className="block">Email<input name="email" type="email" required className="block w-full rounded border p-2"/></label>}
      {action!=="reset" && !tokenSession && !nativeMfa && <label className="block">Password<input name="password" type="password" required minLength={6} autoComplete={action==="signup"?"new-password":"current-password"} className="block w-full rounded border p-2"/></label>}
      {nativeMfa && <div className="space-y-2">
        <label className="block">Verification method<select className="block w-full rounded border p-2" value={factorIndex}
          onChange={e=>{setFactorIndex(Number(e.target.value));setVerificationId("");}}>
          {nativeMfa.hints.map((h,i)=><option key={h.uid} value={i}>{h.displayName || h.phoneNumber || h.factorId}</option>)}
        </select></label>
        {nativeMfa.hints[factorIndex].factorId==="phone" && <button type="button" onClick={sendCode} disabled={busy} className="rounded border px-3 py-2">Send SMS code</button>}
        <label className="block">Verification code<input name="nativeCode" required autoComplete="one-time-code" className="block w-full rounded border p-2"/></label>
      </div>}
      {mfa && action==="login" && <div>
        <label className="block">{recovery?"Recovery code":"Authenticator code"}<input key={String(recovery)} name={recovery?"backupCode":"totpCode"} required autoComplete="one-time-code" className="block w-full rounded border p-2"/></label>
        <button type="button" onClick={()=>setRecovery(!recovery)} className="text-indigo-700 underline">{recovery?"Use authenticator":"Use recovery code"}</button>
      </div>}
      <button disabled={busy || Boolean(nativeMfa?.hints[factorIndex]?.factorId==="phone" && !verificationId)} className="rounded bg-indigo-600 px-4 py-2 text-white">{busy?"Working…":action}</button>
    </form>
    <div id="firebase-recaptcha"/>
    {message && <p role="status">{message}</p>}
    <Link href="/login?legacy=1" className="text-indigo-700 underline">Existing Postflyr or administrator login</Link>
  </main>;
}
