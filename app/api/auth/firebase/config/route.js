import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET() {
  const projectId = process.env.FIREBASE_PROJECT_ID || "";
  const apiKey = process.env.FIREBASE_WEB_API_KEY || "";
  const authDomain =
    process.env.FIREBASE_AUTH_DOMAIN || (projectId ? `${projectId}.firebaseapp.com` : "");
  const adminConfigured = Boolean(
    (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) ||
      (process.env.FIREBASE_WIF_AUDIENCE && process.env.FIREBASE_WIF_SERVICE_ACCOUNT) ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST
  );

  return NextResponse.json(
    {
      enabled: Boolean(projectId && apiKey),
      adminConfigured,
      config: {
        projectId,
        apiKey,
        authDomain,
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || (projectId ? `${projectId}.firebasestorage.app` : undefined),
        messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || undefined,
        appId: process.env.FIREBASE_WEB_APP_ID || undefined,
        measurementId: process.env.FIREBASE_MEASUREMENT_ID || undefined
      }
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
