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
    console.error("Facebook webhook error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

async function processEventAsync(data) {
  if (data.object !== "page" || !Array.isArray(data.entry)) return;
  const client = await clientPromise;
  const db = client.db();

  for (const entry of data.entry) {
    const pageId = entry.id;
    const connectedAccount = await getAccountById(pageId);
    const tenantUserId = connectedAccount?.userId || null;

    // 1. Incoming Facebook Page DMs
    if (Array.isArray(entry.messaging)) {
      for (const event of entry.messaging) {
        if (event.message && !event.message.is_echo && event.message.text) {
          const nowIso = new Date().toISOString();
          await logWebhookEvent({
            platform: "facebook",
            eventType: "dm",
            account: pageId,
            payload: event,
            processed: true,
            receivedAt: nowIso
          });

          if (tenantUserId) {
            await upsertConversation({
              userId: tenantUserId,
              externalId: `fb_dm_${event.sender?.id || Date.now()}`,
              recipientId: event.sender?.id,
              platform: "facebook",
              participant: {
                name: event.sender?.name || "Facebook User",
                username: event.sender?.id || "fb_user"
              },
              status: "open",
              unreadCount: 1,
              lastMessageAt: nowIso,
              messages: [{ sender: "user", text: event.message.text, timestamp: nowIso }]
            });
          }

          const rule = await matchRule(pageId, "facebook", "dm", event.message.text, tenantUserId);
          if (rule) {
            await sendReply(rule, event.sender.id, event.message.text, "facebook", "dm");
          }
        }
      }
    }

    // 2. Incoming Facebook Page Comments (now saves to DB AND triggers auto-reply rules!)
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        if (change.field === "feed" && change.value?.item === "comment" && change.value?.verb === "add") {
          const nowIso = new Date().toISOString();
          const commentText = change.value.message || "";
          const commentId = change.value.comment_id;

          await logWebhookEvent({
            platform: "facebook",
            eventType: "comment",
            account: pageId,
            payload: change.value,
            processed: true,
            receivedAt: nowIso
          });

          if (tenantUserId && commentText) {
            await db.collection("comments").insertOne({
              id: `fb_cmt_${commentId || Date.now()}`,
              externalCommentId: commentId,
              userId: tenantUserId,
              platform: "facebook",
              authorName: change.value.from?.name || "Facebook User",
              authorHandle: change.value.from?.name || "fb_user",
              postTitle: change.value.post_id ? `Facebook Post #${String(change.value.post_id).slice(-6)}` : "Facebook Page Post",
              postThumbnail: "/images/automation-workflow-3d.jpg",
              text: commentText,
              status: "unread",
              liked: false,
              hidden: false,
              replies: [],
              createdAt: nowIso
            });
          }

          if (commentText && commentId) {
            const rule = await matchRule(pageId, "facebook", "comment", commentText, tenantUserId);
            if (rule) {
              await sendReply(rule, commentId, commentText, "facebook", "comment");
            }
          }
        }
      }
    }
  }
}
