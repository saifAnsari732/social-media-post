import crypto from "crypto";
import clientPromise from "@/lib/mongodb";
import { logWebhookEvent } from "@/lib/db";
import { decryptAccountTokens } from "@/lib/security/socialIntegration";
import { matchRule } from "@/lib/automation/rule-matcher";
import { sendReply } from "@/lib/automation/reply-sender";
import { normalizeTimestamp } from "@/lib/social/sync.mjs";
import { messagingWindow } from "@/lib/social/meta.mjs";
import { persistWebhookEvent } from "@/lib/social/webhookLease.mjs";

export async function processFacebookEvent(data) {
  if (data?.object !== "page" || !Array.isArray(data.entry)) return;
  const db = (await clientPromise).db("postfly");

  for (const entry of data.entry) {
    const pageId = entry?.id ? String(entry.id) : null;
    if (!pageId) continue;

    // Fan out to EVERY connected account matching this Page (multi-tenant isolation).
    const rawAccounts = await db.collection("accounts").find({
      platform: "facebook",
      connectionStatus: { $ne: "disconnected" },
      $or: [{ pageId }, { providerAccountId: pageId }]
    }).toArray();
    const accounts = rawAccounts.map(decryptAccountTokens);

    for (const acc of accounts) {
      const tenantUserId = acc.userId || null;
      const tenantOrgId = acc.organizationId || null;
      if (!tenantUserId) continue;
      const scope = tenantOrgId ? { organizationId: tenantOrgId } : { userId: tenantUserId, organizationId: null };
      const ruleAccountIds = [pageId, acc._id?.toString()].filter(Boolean);

      if (Array.isArray(entry.messaging)) {
        for (const event of entry.messaging) {
          if (!event.message || event.message.is_echo || !event.sender?.id || String(event.sender.id) === pageId) continue;
          const mid = event.message.mid || `${event.sender.id}:${event.timestamp || ""}:${crypto.createHash("sha256").update(String(event.message.text || "")).digest("hex").slice(0, 16)}`;
          const dedupKey = `fb:dm:${tenantOrgId || tenantUserId}:${pageId}:${crypto.createHash("sha256").update(String(mid)).digest("hex").slice(0, 32)}`;
          if (!(await persistWebhookEvent(db, dedupKey, async () => {
            const msgTs = normalizeTimestamp(event.timestamp) || new Date().toISOString();
            await logWebhookEvent({
              platform: "facebook",
              eventType: "dm",
              organizationId: tenantOrgId,
              account: pageId,
              receivedAt: new Date().toISOString()
            });

            const accKey = acc._id?.toString() || pageId;
            const convScope = { ...scope, platform: "facebook", recipientId: event.sender.id, $or: [{ accountId: accKey }, { accountId: pageId }, { externalId: `fb_dm_${pageId}_${event.sender.id}` }] };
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
              existingConv?._id ? { ...scope, _id: existingConv._id } : { ...scope, externalId },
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
          }))) continue;

          if (event.message.text && messagingWindow(normalizeTimestamp(event.timestamp))) {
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
          if (!(await persistWebhookEvent(db, dedupKey, async () => {
            const parsedCreated = normalizeTimestamp(v.created_time);
            const fallbackTs = normalizeTimestamp(entry.time) || new Date().toISOString();
            await logWebhookEvent({
              platform: "facebook",
              eventType: "comment",
              organizationId: tenantOrgId,
              account: pageId,
              receivedAt: new Date().toISOString()
            });

            if (v.verb === "remove") {
              await db.collection("comments").deleteOne(
                { ...scope, id: `fb_cmt_${commentId}` }
              );
              return;
            }

            if (v.verb === "hide" || v.verb === "unhide") {
              await db.collection("comments").updateOne(
                { ...scope, id: `fb_cmt_${commentId}` },
                { $set: { hidden: v.verb === "hide", updatedAt: new Date().toISOString() } }
              );
              return;
            }

            if (v.verb === "add" || v.verb === "edited") {
              const existingCmt = await db.collection("comments").findOne(
                { ...scope, id: `fb_cmt_${commentId}` }
              );
              const commentTs = v.verb === "edited" && !parsedCreated && existingCmt?.createdAt
                ? existingCmt.createdAt
                : (parsedCreated || fallbackTs);
              await db.collection("comments").updateOne(
                existingCmt?._id ? { ...scope, _id: existingCmt._id } : { ...scope, id: `fb_cmt_${commentId}` },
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
          }))) continue;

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

export async function processInstagramEvent(data) {
  if (data?.object !== "instagram" || !Array.isArray(data.entry)) return;
  const db = (await clientPromise).db("postfly");

  for (const entry of data.entry) {
    const accountId = entry?.id ? String(entry.id) : null;
    if (!accountId) continue;

    // Fan out to EVERY connected Instagram account matching this ID (multi-tenant isolation).
    const rawAccounts = await db.collection("accounts").find({
      platform: "instagram",
      connectionStatus: { $ne: "disconnected" },
      $or: [{ igUserId: accountId }, { providerAccountId: accountId }]
    }).toArray();
    const accounts = rawAccounts.map(decryptAccountTokens);

    for (const acc of accounts) {
      const tenantUserId = acc.userId || null;
      const tenantOrgId = acc.organizationId || null;
      if (!tenantUserId) continue;
      const scope = tenantOrgId ? { organizationId: tenantOrgId } : { userId: tenantUserId, organizationId: null };
      const ruleAccountIds = [accountId, acc.linkedPageId, acc._id?.toString()].filter(Boolean);

      if (Array.isArray(entry.messaging)) {
        for (const event of entry.messaging) {
          if (!event.message || event.message.is_echo || !event.sender?.id || String(event.sender.id) === accountId) continue;
          const mid = event.message.mid || `${event.sender.id}:${event.timestamp || ""}:${crypto.createHash("sha256").update(String(event.message.text || "")).digest("hex").slice(0, 16)}`;
          const dedupKey = `ig:dm:${tenantOrgId || tenantUserId}:${accountId}:${crypto.createHash("sha256").update(String(mid)).digest("hex").slice(0, 32)}`;
          if (!(await persistWebhookEvent(db, dedupKey, async () => {
            const msgTs = normalizeTimestamp(event.timestamp) || new Date().toISOString();
            await logWebhookEvent({
              platform: "instagram",
              eventType: "dm",
              organizationId: tenantOrgId,
              account: accountId,
              receivedAt: new Date().toISOString()
            });

            const accKey = acc._id?.toString() || accountId;
            const convScope = { ...scope, platform: "instagram", recipientId: event.sender.id, $or: [{ accountId: accKey }, { accountId }, { externalId: `ig_dm_${accountId}_${event.sender.id}` }] };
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
              existingConv?._id ? { ...scope, _id: existingConv._id } : { ...scope, externalId },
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
                    name: event.sender?.name || event.sender?.username || existingConv?.participant?.name || "Instagram User",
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
          }))) continue;

          if (event.message.text && messagingWindow(normalizeTimestamp(event.timestamp))) {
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
          if (isSelfComment) continue;
          if (!(await persistWebhookEvent(db, dedupKey, async () => {
            const commentTs = normalizeTimestamp(v.timestamp || entry.time) || new Date().toISOString();
            await logWebhookEvent({
              platform: "instagram",
              eventType: "comment",
              organizationId: tenantOrgId,
              account: accountId,
              receivedAt: new Date().toISOString()
            });

            const existingCmt = await db.collection("comments").findOne(
              { ...scope, id: `ig_cmt_${commentId}` }
            );
            await db.collection("comments").updateOne(
              existingCmt?._id ? { ...scope, _id: existingCmt._id } : { ...scope, id: `ig_cmt_${commentId}` },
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
          }))) continue;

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
