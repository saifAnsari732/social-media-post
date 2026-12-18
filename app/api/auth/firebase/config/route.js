import { NextResponse } from "next/server";
export const dynamic="force-dynamic";
export function GET() {
  const projectId=process.env.FIREBASE_PROJECT_ID;
  const apiKey=process.env.FIREBASE_WEB_API_KEY;
  const authDomain=process.env.FIREBASE_AUTH_DOMAIN || (projectId ? projectId+".firebaseapp.com" : "");
  return NextResponse.json({enabled:Boolean(projectId && apiKey),config:{projectId,apiKey,authDomain,
    appId:process.env.FIREBASE_WEB_APP_ID || undefined}},{headers:{"Cache-Control":"no-store"}});
}
