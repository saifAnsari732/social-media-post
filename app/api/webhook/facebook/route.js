import { NextResponse } from "next/server";
import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import { timingSafeEqualStr } from "@/lib/security/crypto";
import { enqueueMetaLeadBatch } from "@/lib/metaLeadQueue.mjs";
import { processFacebookEvent } from "@/lib/social/legacyMetaWebhook";

export async function GET(req) {
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN || "";
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && verifyToken && searchParams.has("hub.challenge") && timingSafeEqualStr(token || "", verifyToken)) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }

  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req) {
  try {
    const appSecret = process.env.META_APP_SECRET || "";
    const rawBody = Buffer.from(await req.arrayBuffer());
    const signature = req.headers.get("x-hub-signature-256") || "";

    if (!appSecret) return new NextResponse("Webhook not configured", { status: 503 });
    if (!signature) return new NextResponse("Missing webhook signature", { status: 401 });

    const expectedSignature = `sha256=${crypto
      .createHmac("sha256", appSecret)
      .update(rawBody)
      .digest("hex")}`;

    if (!timingSafeEqualStr(signature, expectedSignature)) {
      return new NextResponse("Invalid signature", { status: 401 });
    }

    let data;
    try {
      data = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return new NextResponse("Invalid JSON", { status: 400 });
    }

    // Persist independent inbox updates even if a Page lead needs redelivery.
    await enqueueMetaLeadBatch((await clientPromise).db("postfly"), data);
    await processFacebookEvent(data);
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Facebook webhook processing failed");
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
