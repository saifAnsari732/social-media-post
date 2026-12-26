import { NextResponse } from "next/server";
import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import { logWebhookEvent } from "@/lib/db";
import { decryptAccountTokens } from "@/lib/security/socialIntegration";
import { matchRule } from "@/lib/automation/rule-matcher";
import { sendReply } from "@/lib/automation/reply-sender";
import { timingSafeEqualStr } from "@/lib/security/crypto";
import { normalizeTimestamp } from "@/lib/social/sync.mjs";
import { metaLeadEvents, ingestMetaLeadEvent } from "@/lib/metaLeadWebhook.mjs";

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

    const leadEvents = metaLeadEvents(data);
    if (leadEvents.length) {
      const db = (await clientPromise).db("postfly");
      for (const event of leadEvents) await ingestMetaLeadEvent(db, event);
    }
    // Await durable processing before acknowledging so serverless runtimes do not drop events.
    await processFacebookEvent(data);
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Facebook webhook error:", error?.message);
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

async function processFacebookEvent(data) {
  if (data.object !== "page" || !Array.isArray(data.entry)) return;
  const db = (await clientPromise).db("postfly");

  for (const entry of data.entry) {
    const pageId = entry?.id ? String(entry.id) : null;
    if (!pageId) continue;

    // Fan out to EVERY connected account matching this Page (multi-tenant isolation).
    const rawAccounts = await db.collection("accounts").find({
      platform: "facebook",
      $or: [{ pageId }, { providerAccountId: pageId }]
    }).toArray();
    const accounts = rawAccounts.map(decryptAccountTokens);

    for (const acc of accounts) {
      const tenantUserId = acc.userId || null;
      const tenantOrgId = acc.organizationId || null;
      if (!tenantUserId) continue;
      const ruleAccountIds = [pageId, acc._id?.toString()].filter(Boolean);

      if (Array.isArray(entry.messaging)) {
        for (const event of entry.messaging) {
          if (!event.message || event.message.is_echo || !event.sender?.id || String(event.sender.id) === pageId) continue;
          const mid = event.message.mid || `${event.sender.id}:${event.timestamp || ""}:${crypto.createHash("sha256").update(String(event.message.text || "")).digest("hex").slice(0, 16)}`;
          const dedupKey = `fb:dm:${tenantOrgId || tenantUserId}:${pageId}:${crypto.createHash("sha256").update(String(mid)).digest("hex").slice(0, 32)}`;
          if (!(await claimEvent(db, dedupKey))) continue;

          try {
            const msgTs = normalizeTimestamp(event.timestamp) || new Date().toISOString();
            await logWebhookEvent({
              platform: "facebook",
              eventType: "dm",
              organizationId: tenantOrgId,
              account: pageId,
              payload: event,
              processed: true,
              receivedAt: new Date().toISOString()
            });

            const accKey = acc._id?.toString() || pageId;
            const convScope = tenantOrgId
              ? { platform: "facebook", recipientId: event.sender.id, $and: [
                  { $or: [{ organizationId: tenantOrgId }, { userId: tenantUserId, organizationId: { $exists: false } }] },
                  { $or: [{ accountId: accKey }, { accountId: pageId }, { externalId: `fb_dm_${pageId}_${event.sender.id}` }] }
                ] }
              : { userId: tenantUserId, platform: "facebook", recipientId: event.sender.id, $or: [{ accountId: accKey }, { accountId: pageId }, { externalId: `fb_dm_${pageId}_${event.sender.id}` }] };
            const existingConv = await db.collection("conversations").findOne(convScope);
            const externalId = existingConv?.externalId || `fb_dm_${pageId}_${event.sender.id}`;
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
                  accountId: acc._id?.toString() || pageId,
                  accountName: acc.name || "Facebook Page",
                  externalId,
                  recipientId: event.sender.id,
                  platform: "facebook",
                  syncedFromMeta: true,
                  participant: {
                    name: event.sender?.name || existingConv?.participant?.name || "Facebook User",
                    username: event.sender?.id || existingConv?.participant?.username || "fb_user"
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
            const rule = await matchRule(ruleAccountIds, "facebook", "dm", event.message.text, tenantUserId, tenantOrgId);
            if (rule) {
              await sendReply(rule, event.sender.id, event.message.text, "facebook", "dm", acc);
            }
          }
        }
      }

      if (Array.isArray(entry.changes)) {
        for (const change of entry.changes) {
          if (change.field !== "feed" || change.value?.item !== "comment") continue;
          const v = change.value;
          const commentId = v.comment_id;
          if (!commentId) continue;
          const isSelfComment = Boolean(v.from?.id && String(v.from.id) === pageId);
          if (isSelfComment && v.verb === "add") continue;

          const dedupKey = `fb:cmt:${tenantOrgId || tenantUserId}:${pageId}:${crypto.createHash("sha256").update(`${commentId}:${v.verb || "add"}:${v.edited_time || v.created_time || ""}`).digest("hex").slice(0, 32)}`;
          if (!(await claimEvent(db, dedupKey))) continue;

          try {
            const parsedCreated = normalizeTimestamp(v.created_time);
            const fallbackTs = normalizeTimestamp(entry.time) || new Date().toISOString();
            await logWebhookEvent({
              platform: "facebook",
              eventType: "comment",
              organizationId: tenantOrgId,
              account: pageId,
              payload: v,
              processed: true,
              receivedAt: new Date().toISOString()
            });

            if (v.verb === "remove") {
              await db.collection("comments").deleteOne(
                tenantOrgId
                  ? { id: `fb_cmt_${commentId}`, $or: [{ organizationId: tenantOrgId }, { userId: tenantUserId, organizationId: { $exists: false } }] }
                  : { userId: tenantUserId, id: `fb_cmt_${commentId}` }
              );
              continue;
            }

            if (v.verb === "hide" || v.verb === "unhide") {
              await db.collection("comments").updateOne(
                tenantOrgId
                  ? { id: `fb_cmt_${commentId}`, $or: [{ organizationId: tenantOrgId }, { userId: tenantUserId, organizationId: { $exists: false } }] }
                  : { userId: tenantUserId, id: `fb_cmt_${commentId}` },
                { $set: { hidden: v.verb === "hide", updatedAt: new Date().toISOString() } }
              );
              continue;
            }

            if (v.verb === "add" || v.verb === "edited") {
              const existingCmt = await db.collection("comments").findOne(
                tenantOrgId
                  ? { id: `fb_cmt_${commentId}`, $or: [{ organizationId: tenantOrgId }, { userId: tenantUserId, organizationId: { $exists: false } }] }
                  : { userId: tenantUserId, id: `fb_cmt_${commentId}` }
              );
              const commentTs = v.verb === "edited" && !parsedCreated && existingCmt?.createdAt
                ? existingCmt.createdAt
                : (parsedCreated || fallbackTs);
              await db.collection("comments").updateOne(
                existingCmt?._id ? { _id: existingCmt._id } : { userId: tenantUserId, id: `fb_cmt_${commentId}` },
                {
                  $set: {
                    id: `fb_cmt_${commentId}`,
                    externalCommentId: commentId,
                    userId: existingCmt?.userId || tenantUserId,
                    organizationId: tenantOrgId || existingCmt?.organizationId || null,
                    accountId: acc._id?.toString() || pageId,
                    accountName: acc.name || "Facebook Page",
                    platform: "facebook",
                    authorName: v.from?.name || existingCmt?.authorName || "Facebook User",
                    authorHandle: v.from?.name || existingCmt?.authorHandle || "fb_user",
                    postTitle: v.post_id ? `Facebook Post #${String(v.post_id).slice(-6)}` : (existingCmt?.postTitle || "Facebook Page Post"),
                    postThumbnail: existingCmt?.postThumbnail || "/images/automation-workflow-3d.jpg",
                    text: v.message || "",
                    createdAt: commentTs,
                    syncedFromMeta: true
                  },
                  $setOnInsert: { status: "unread", liked: false, hidden: false, replies: [] }
                },
                { upsert: !existingCmt?._id }
              );
            }
          } catch (persistErr) {
            await releaseEvent(db, dedupKey);
            throw persistErr;
          }

          if (!isSelfComment && v.verb === "add" && v.message) {
            const rule = await matchRule(ruleAccountIds, "facebook", "comment", v.message, tenantUserId, tenantOrgId);
            if (rule) {
              await sendReply(rule, commentId, v.message, "facebook", "comment", acc);
            }
          }
        }
      }
    }
  }
}
