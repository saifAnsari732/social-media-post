import { NextResponse } from "next/server";
import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import { getAccountById, logWebhookEvent, upsertConversation } from "@/lib/db";
import { matchRule } from "@/lib/automation/rule-matcher";
import { sendReply } from "@/lib/automation/reply-sender";
import { timingSafeEqualStr } from "@/lib/security/crypto";

const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN || "";
const APP_SECRET = process.env.META_APP_SECRET || "";

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && VERIFY_TOKEN && timingSafeEqualStr(token || "", VERIFY_TOKEN)) {
    return new NextResponse(challenge, { status: 200 });
  }

  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-hub-signature-256") || "";

    if (!APP_SECRET) return new NextResponse("Webhook not configured", { status: 503 });
    if (APP_SECRET) {
      if (!signature) {
        return new NextResponse("Missing webhook signature", { status: 401 });
      }
      const expectedSignature = `sha256=${crypto
        .createHmac("sha256", APP_SECRET)
        .update(rawBody)
        .digest("hex")}`;

      if (!timingSafeEqualStr(signature, expectedSignature)) {
        return new NextResponse("Invalid signature", { status: 401 });
      }
    }

    const data = JSON.parse(rawBody);
    const response = NextResponse.json({ success: true }, { status: 200 });
    processEventAsync(data).catch(console.error);
    return response;
  } catch (error) {
    console.error("Instagram webhook error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

async function processEventAsync(data) {
  if (data.object !== "instagram" || !Array.isArray(data.entry)) return;
  const client = await clientPromise;
  const db = client.db();

  for (const entry of data.entry) {
    const accountId = entry.id;
    const connectedAccount = await getAccountById(accountId);
    const tenantUserId = connectedAccount?.userId || null;

    // 1. Incoming Instagram DMs
    if (Array.isArray(entry.messaging)) {
      for (const event of entry.messaging) {
        if (event.message && !event.message.is_echo && event.message.text) {
          const nowIso = new Date().toISOString();
          await logWebhookEvent({
            platform: "instagram",
            eventType: "dm",
            account: accountId,
            payload: event,
            processed: true,
            receivedAt: nowIso
          });

          if (tenantUserId) {
            await upsertConversation({
              userId: tenantUserId,
              externalId: `ig_dm_${event.sender?.id || Date.now()}`,
              recipientId: event.sender?.id,
              platform: "instagram",
              participant: {
                name: event.sender?.name || `Instagram User`,
                username: event.sender?.username || event.sender?.id || "ig_user"
              },
              status: "open",
              unreadCount: 1,
              lastMessageAt: nowIso,
              messages: [{ sender: "user", text: event.message.text, timestamp: nowIso }]
            });
          }

          const rule = await matchRule(accountId, "instagram", "dm", event.message.text, tenantUserId);
          if (rule) {
            await sendReply(rule, event.sender.id, event.message.text, "instagram", "dm");
          }
        }
      }
    }

    // 2. Incoming Instagram Comments
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        if (change.field === "comments" && change.value?.text) {
          const nowIso = new Date().toISOString();
          await logWebhookEvent({
            platform: "instagram",
            eventType: "comment",
            account: accountId,
            payload: change.value,
            processed: true,
            receivedAt: nowIso
          });

          const commentText = change.value.text;
          const commentId = change.value.id;

          if (tenantUserId) {
            await db.collection("comments").insertOne({
              id: `ig_cmt_${commentId || Date.now()}`,
              externalCommentId: commentId,
              userId: tenantUserId,
              platform: "instagram",
              authorName: change.value.from?.username || "Instagram User",
              authorHandle: `@${change.value.from?.username || "ig_user"}`,
              postTitle: change.value.media?.id ? `Instagram Media #${change.value.media.id.slice(-6)}` : "Instagram Post",
              postThumbnail: "/images/hero-creator-3d.jpg",
              text: commentText,
              status: "unread",
              liked: false,
              hidden: false,
              replies: [],
              createdAt: nowIso
            });
          }

          const rule = await matchRule(accountId, "instagram", "comment", commentText, tenantUserId);
          if (rule) {
            await sendReply(rule, commentId, commentText, "instagram", "comment");
          }
        }
      }
    }
  }
}
