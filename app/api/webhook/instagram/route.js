import { NextResponse } from "next/server";
import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import { logWebhookEvent } from "@/lib/db";
import { decryptAccountTokens } from "@/lib/security/socialIntegration";
import { matchRule } from "@/lib/automation/rule-matcher";
import { sendReply } from "@/lib/automation/reply-sender";
import { timingSafeEqualStr } from "@/lib/security/crypto";
import { normalizeTimestamp } from "@/lib/social/sync.mjs";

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

    await processInstagramEvent(data);
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Instagram webhook error:", error?.message);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

async function claimEvent(db, eventKey) {
  try {
    const res = await db.collection("webhook_event_dedup").updateOne(
      { _id: eventKey },
      { $setOnInsert: { createdAt: new Date() } },
      { upsert: true }
    );
    return res.upsertedCount === 1;
  } catch (err) {
    if (err?.code === 11000) return false;
    throw err;
  }
}

async function releaseEvent(db, eventKey) {
  await db.collection("webhook_event_dedup").deleteOne({ _id: eventKey }).catch(() => {});
}

async function processInstagramEvent(data) {
  if (data.object !== "instagram" || !Array.isArray(data.entry)) return;
  const db = (await clientPromise).db("postfly");

  for (const entry of data.entry) {
    const accountId = entry?.id ? String(entry.id) : null;
    if (!accountId) continue;

    // Fan out to EVERY connected Instagram account matching this ID (multi-tenant isolation).
    const rawAccounts = await db.collection("accounts").find({
      platform: "instagram",
      $or: [{ igUserId: accountId }, { providerAccountId: accountId }]
    }).toArray();
    const accounts = rawAccounts.map(decryptAccountTokens);

    for (const acc of accounts) {
      const tenantUserId = acc.userId || null;
      const tenantOrgId = acc.organizationId || null;
      if (!tenantUserId) continue;
      const ruleAccountIds = [accountId, acc.linkedPageId, acc._id?.toString()].filter(Boolean);

      if (Array.isArray(entry.messaging)) {
        for (const event of entry.messaging) {
          if (!event.message || event.message.is_echo || !event.sender?.id || String(event.sender.id) === accountId) continue;
          const mid = event.message.mid || `${event.sender.id}:${event.timestamp || ""}:${crypto.createHash("sha256").update(String(event.message.text || "")).digest("hex").slice(0, 16)}`;
          const dedupKey = `ig:dm:${tenantOrgId || tenantUserId}:${accountId}:${crypto.createHash("sha256").update(String(mid)).digest("hex").slice(0, 32)}`;
          if (!(await claimEvent(db, dedupKey))) continue;

          try {
            const msgTs = normalizeTimestamp(event.timestamp) || new Date().toISOString();
            await logWebhookEvent({
              platform: "instagram",
              eventType: "dm",
              organizationId: tenantOrgId,
              account: accountId,
              payload: event,
              processed: true,
              receivedAt: new Date().toISOString()
            });

            const accKey = acc._id?.toString() || accountId;
            const convScope = tenantOrgId
              ? { platform: "instagram", recipientId: event.sender.id, $and: [
                  { $or: [{ organizationId: tenantOrgId }, { userId: tenantUserId, organizationId: { $exists: false } }] },
                  { $or: [{ accountId: accKey }, { accountId }, { externalId: `ig_dm_${accountId}_${event.sender.id}` }] }
                ] }
              : { userId: tenantUserId, platform: "instagram", recipientId: event.sender.id, $or: [{ accountId: accKey }, { accountId }, { externalId: `ig_dm_${accountId}_${event.sender.id}` }] };
            const existingConv = await db.collection("conversations").findOne(convScope);
            const externalId = existingConv?.externalId || `ig_dm_${accountId}_${event.sender.id}`;
            const isNewer = !existingConv?.lastMessageAt || new Date(msgTs).getTime() >= new Date(existingConv.lastMessageAt).getTime();
            const newMsg = {
              id: event.message.mid || mid,
              sender: "user",
              text: event.message.text || "[Media attachment]",
              ...(event.message.attachments ? { attachments: event.message.attachments } : {}),
              timestamp: msgTs
            };
            const alreadyHasMsg = Array.isArray(existingConv?.messages) && existingConv.messages.some((m) => m?.id === newMsg.id);
            await db.collection("conversations").updateOne(
              existingConv?._id ? { _id: existingConv._id } : { userId: tenantUserId, externalId },
              {
                $set: {
                  userId: existingConv?.userId || tenantUserId,
                  organizationId: tenantOrgId || existingConv?.organizationId || null,
                  accountId: acc._id?.toString() || accountId,
                  accountName: acc.name || acc.username || "Instagram",
                  externalId,
                  recipientId: event.sender.id,
                  platform: "instagram",
                  syncedFromMeta: true,
                  participant: {
                    name: event.sender?.name || existingConv?.participant?.name || "Instagram User",
                    username: event.sender?.username || existingConv?.participant?.username || event.sender?.id || "ig_user"
                  },
                  ...(isNewer ? { status: "open" } : {}),
                  updatedAt: new Date().toISOString()
                },
                $max: { lastIncomingAt: msgTs, lastMessageAt: msgTs },
                ...(alreadyHasMsg ? {} : { $inc: { unreadCount: 1 }, $push: { messages: newMsg } }),
                $setOnInsert: { ...(!isNewer ? { status: "open" } : {}), assignedTo: "Unassigned", tags: [], notes: "", createdAt: new Date().toISOString() }
              },
              { upsert: !existingConv?._id }
            );
          } catch (persistErr) {
            await releaseEvent(db, dedupKey);
            throw persistErr;
          }

          if (event.message.text) {
            const rule = await matchRule(ruleAccountIds, "instagram", "dm", event.message.text, tenantUserId, tenantOrgId);
            if (rule) {
              await sendReply(rule, event.sender.id, event.message.text, "instagram", "dm", acc);
            }
          }
        }
      }

      if (Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          if (change.field !== "comments" || !change.value?.id) continue;
          const v = change.value;
          const commentId = v.id;
          const senderUsername = String(v.from?.username || v.username || "").replace(/^@/, "").toLowerCase();
          const ownUsername = String(acc.username || "").replace(/^@/, "").toLowerCase();
          const isSelfComment = Boolean((v.from?.id && String(v.from.id) === accountId) || (ownUsername && senderUsername && senderUsername === ownUsername));
          // Hash comment text so >900-byte comments never exceed MongoDB's 1024-byte _id index key limit.
          const textDigest = crypto.createHash("sha256").update(String(v.text || "")).digest("hex").slice(0, 32);
          const dedupKey = `ig:cmt:${tenantOrgId || tenantUserId}:${accountId}:${commentId}:${textDigest}`;
          if (!(await claimEvent(db, dedupKey))) continue;
          if (isSelfComment) continue;

          try {
            const commentTs = normalizeTimestamp(v.timestamp || entry.time) || new Date().toISOString();
            await logWebhookEvent({
              platform: "instagram",
              eventType: "comment",
              organizationId: tenantOrgId,
              account: accountId,
              payload: v,
              processed: true,
              receivedAt: new Date().toISOString()
            });

            const existingCmt = await db.collection("comments").findOne(
              tenantOrgId
                ? { id: `ig_cmt_${commentId}`, $or: [{ organizationId: tenantOrgId }, { userId: tenantUserId, organizationId: { $exists: false } }] }
                : { userId: tenantUserId, id: `ig_cmt_${commentId}` }
            );
            await db.collection("comments").updateOne(
              existingCmt?._id ? { _id: existingCmt._id } : { userId: tenantUserId, id: `ig_cmt_${commentId}` },
              {
                $set: {
                  id: `ig_cmt_${commentId}`,
                  externalCommentId: commentId,
                  userId: existingCmt?.userId || tenantUserId,
                  organizationId: tenantOrgId || existingCmt?.organizationId || null,
                  accountId: acc._id?.toString() || accountId,
                  accountName: acc.name || acc.username || "Instagram",
                  platform: "instagram",
                  authorName: v.from?.username || v.username || existingCmt?.authorName || "Instagram User",
                  authorHandle: `@${v.from?.username || v.username || "ig_user"}`,
                  postTitle: v.media?.id ? `Instagram Media #${String(v.media.id).slice(-6)}` : (existingCmt?.postTitle || "Instagram Post"),
                  postThumbnail: existingCmt?.postThumbnail || "/images/hero-creator-3d.jpg",
                  text: v.text || "",
                  createdAt: existingCmt?.createdAt || commentTs,
                  syncedFromMeta: true
                },
                $setOnInsert: { status: "unread", liked: false, hidden: false, replies: [] }
              },
              { upsert: !existingCmt?._id }
            );
          } catch (persistErr) {
            await releaseEvent(db, dedupKey);
            throw persistErr;
          }

          if (v.text) {
            const rule = await matchRule(ruleAccountIds, "instagram", "comment", v.text, tenantUserId, tenantOrgId);
            if (rule) {
              await sendReply(rule, commentId, v.text, "instagram", "comment", acc);
            }
          }
        }
      }
    }
  }
}
