import { organizationScope } from "@/lib/security/organizationScope.mjs";
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getAccounts, upsertConversation } from "@/lib/db";
import { matchRule } from "@/lib/automation/rule-matcher";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { version } from "@/lib/social/meta.mjs";
import { normalizeTimestamp } from "@/lib/social/sync.mjs";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

function mergeRepliesById(existing = [], incoming = []) {
  const byId = new Map();
  const unnamed = [];
  for (const r of existing) {
    if (r?.id) byId.set(String(r.id), r);
    else if (r) unnamed.push(r);
  }
  for (const r of incoming) {
    if (r?.id) {
      const prev = byId.get(String(r.id));
      byId.set(String(r.id), prev ? { ...prev, ...r, isAutoReply: prev.isAutoReply || r.isAutoReply, ruleName: prev.ruleName || r.ruleName, deliveredViaApi: prev.deliveredViaApi || r.deliveredViaApi } : r);
    } else if (r) unnamed.push(r);
  }
  return [...byId.values(), ...unnamed].sort(
    (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
  );
}

function pickOriginatingAccount(accounts, comment) {
  if (comment.accountId) {
    const exact = accounts.find((a) => String(a._id) === String(comment.accountId) || (a.platform === comment.platform && (a.pageId === comment.accountId || a.linkedPageId === comment.accountId || a.igUserId === comment.accountId)));
    if (exact && exact.accessToken) return exact;
  }
  if (comment.accountName) {
    const byName = accounts.find((a) => a.platform === comment.platform && a.name === comment.accountName && a.accessToken);
    if (byName) return byName;
  }
  // Only fall back when there is unambiguously a single connected account for that platform.
  const samePlatform = accounts.filter((a) => a.platform === comment.platform && a.accessToken);
  return samePlatform.length === 1 ? samePlatform[0] : null;
}

/**
 * Pull live comments & nested replies from connected Instagram Business & Facebook Page accounts.
 */
async function syncRealMetaComments(db, userId, organizationId, accounts, workspaceScope) {
  const syncWarnings = [];
  const graphVersion = version();
  const metaAccounts = (accounts || []).filter(
    (a) =>
      (a.platform === "facebook" || a.platform === "instagram") &&
      a.accessToken &&
      (a.pageId || a.igUserId)
  );

  for (const acc of metaAccounts) {
    try {
      const headers = { Authorization: `Bearer ${acc.accessToken}` };
      if (acc.platform === "instagram" && acc.igUserId) {
        const url = `https://graph.facebook.com/${graphVersion}/${acc.igUserId}/media?fields=id,caption,media_url,thumbnail_url,comments.limit(25){id,text,username,timestamp,like_count,hidden,replies{id,text,username,timestamp}}&limit=15`;
        const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15000) });
        const json = await res.json().catch(() => ({}));

        if (!res.ok || json?.error) {
          syncWarnings.push(`${acc.name || "Instagram"}: ${json?.error?.message || `HTTP ${res.status}`}`);
          continue;
        }

        for (const media of json?.data || []) {
          for (const c of media.comments?.data || []) {
            const cmtId = `ig_cmt_${c.id}`;
            const replies = (c.replies?.data || []).map((r) => ({
              id: `ig_rep_${r.id}`,
              sender: r.username && acc.username && r.username.replace(/^@/, "").toLowerCase() === acc.username.replace(/^@/, "").toLowerCase() ? "agent" : "user",
              text: r.text || "",
              timestamp: normalizeTimestamp(r.timestamp) || new Date().toISOString(),
              isAutoReply: false
            }));

            const cmtScope = { $and: [workspaceScope, { id: cmtId }] };
            const existing = await db.collection("comments").findOne(cmtScope);
            const mergedReplies = mergeRepliesById(existing?.replies || [], replies);
            const nextStatus = existing?.status === "resolved" ? "resolved" : mergedReplies.length > 0 ? "replied" : "unread";

            await db.collection("comments").updateOne(
              existing?._id ? { _id: existing._id } : { organizationId, id: cmtId },
              {
                $set: {
                  id: cmtId,
                  externalCommentId: c.id,
                  userId: existing?.userId || userId,
                  organizationId: organizationId || existing?.organizationId || null,
                  accountId: acc._id?.toString() || acc.igUserId,
                  platform: "instagram",
                  accountName: acc.name || acc.username || "Instagram",
                  authorName: c.username || "Instagram User",
                  authorHandle: `@${c.username || "user"}`,
                  postTitle: (media.caption || "Instagram Post").slice(0, 64),
                  postThumbnail: media.thumbnail_url || media.media_url || "/images/hero-creator-3d.jpg",
                  text: c.text || "",
                  hidden: Boolean(c.hidden),
                  likeCount: c.like_count || 0,
                  replies: mergedReplies,
                  status: nextStatus,
                  syncedFromMeta: true,
                  createdAt: normalizeTimestamp(c.timestamp) || existing?.createdAt || new Date().toISOString()
                },
                $setOnInsert: { liked: false }
              },
              { upsert: !existing?._id }
            );
          }
        }
      } else if (acc.platform === "facebook" && acc.pageId) {
        const url = `https://graph.facebook.com/${graphVersion}/${acc.pageId}/feed?fields=id,message,full_picture,comments.limit(25){id,message,from,created_time,like_count,is_hidden,comments{id,message,from,created_time}}&limit=15`;
        const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15000) });
        const json = await res.json().catch(() => ({}));

        if (!res.ok || json?.error) {
          syncWarnings.push(`${acc.name || "Facebook"}: ${json?.error?.message || `HTTP ${res.status}`}`);
          continue;
        }

        for (const post of json?.data || []) {
          for (const c of post.comments?.data || []) {
            const cmtId = `fb_cmt_${c.id}`;
            const replies = (c.comments?.data || []).map((r) => ({
              id: `fb_rep_${r.id}`,
              sender: String(r.from?.id) === String(acc.pageId) ? "agent" : "user",
              text: r.message || "",
              timestamp: normalizeTimestamp(r.created_time) || new Date().toISOString(),
              isAutoReply: false
            }));

            const cmtScope = { $and: [workspaceScope, { id: cmtId }] };
            const existing = await db.collection("comments").findOne(cmtScope);
            const mergedReplies = mergeRepliesById(existing?.replies || [], replies);
            const nextStatus = existing?.status === "resolved" ? "resolved" : mergedReplies.length > 0 ? "replied" : "unread";

            await db.collection("comments").updateOne(
              existing?._id ? { _id: existing._id } : { organizationId, id: cmtId },
              {
                $set: {
                  id: cmtId,
                  externalCommentId: c.id,
                  userId: existing?.userId || userId,
                  organizationId: organizationId || existing?.organizationId || null,
                  accountId: acc._id?.toString() || acc.pageId,
                  platform: "facebook",
                  accountName: acc.name || "Facebook Page",
                  authorName: c.from?.name || "Facebook User",
                  authorHandle: c.from?.name || "fb_user",
                  postTitle: (post.message || "Facebook Post").slice(0, 64),
                  postThumbnail: post.full_picture || "/images/automation-workflow-3d.jpg",
                  text: c.message || "",
                  hidden: Boolean(c.is_hidden),
                  likeCount: c.like_count || 0,
                  replies: mergedReplies,
                  status: nextStatus,
                  syncedFromMeta: true,
                  createdAt: normalizeTimestamp(c.created_time) || existing?.createdAt || new Date().toISOString()
                },
                $setOnInsert: { liked: false }
              },
              { upsert: !existing?._id }
            );
          }
        }
      }
    } catch (err) {
      syncWarnings.push(`${acc.name || acc.platform}: ${err.message}`);
    }
  }

  return { connectedChannelsCount: metaAccounts.length, syncWarnings };
}

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const { userId, organizationId } = auth;
    const db = (await clientPromise).db("postfly");
    const workspaceScope = await organizationScope(db, userId, organizationId);

    const { searchParams } = new URL(req.url);
    const forceSync = searchParams.get("sync") === "1";

    const accounts = await getAccounts(userId, organizationId);
    const metaAccounts = (accounts || []).filter(
      (a) => (a.platform === "facebook" || a.platform === "instagram") && a.accessToken
    );

    let syncWarnings = [];
    if (metaAccounts.length > 0 && (forceSync || !serverCache.get(`comments_synced:${organizationId}:${userId}`))) {
      const syncResult = await syncRealMetaComments(db, userId, organizationId, metaAccounts, workspaceScope);
      syncWarnings = syncResult.syncWarnings;
      serverCache.set(`comments_synced:${organizationId}:${userId}`, true, 25, [`user:${userId}`]);
    }

    const commentsScope = workspaceScope;
    const comments = await db.collection("comments").find(commentsScope).toArray();
    comments.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return NextResponse.json(
      {
        comments,
        connectedChannelsCount: metaAccounts.length,
        connectedAccounts: metaAccounts.map((a) => ({
          id: a._id?.toString() || a.pageId || a.igUserId,
          platform: a.platform,
          name: a.name || a.username || a.platform
        })),
        syncWarnings
      },
      { headers: { "Cache-Control": "private, no-cache, no-store, must-revalidate" } }
    );
  } catch (error) {
    console.error("GET /api/comments error:", error?.message);
    return NextResponse.json({ error: "Failed to load comments", comments: [] }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const { userId, organizationId } = auth;
    const db = (await clientPromise).db("postfly");
    const workspaceScope = await organizationScope(db, userId, organizationId);

    const body = await req.json();
    const { action = "reply" } = body;
    if (action === "simulate_incoming" && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Simulation is available only in development." }, { status: 403 });
    }
    const graphVersion = version();

    if (action === "reply") {
      const { commentId, text } = body;
      if (!commentId || !text?.trim()) {
        return NextResponse.json({ error: "commentId and text are required" }, { status: 400 });
      }

      const commentScope = { $and: [workspaceScope, { id: commentId }] };
      const comment = await db.collection("comments").findOne(commentScope);
      if (!comment) {
        return NextResponse.json({ error: "Comment not found" }, { status: 404 });
      }

      if (!comment.externalCommentId || !/^[\w.:-]+$/.test(String(comment.externalCommentId))) {
        return NextResponse.json({ error: "This comment is missing a valid Meta comment ID and cannot be replied to." }, { status: 409 });
      }

      const accounts = await getAccounts(userId, organizationId);
      const acc = pickOriginatingAccount(accounts, comment);
      if (!acc) {
        return NextResponse.json({ error: "Could not identify the originating connected account for this comment. Re-sync or reconnect the Page/Instagram account." }, { status: 409 });
      }

      let remoteReplyId = null;
      try {
        const endpoint =
          comment.platform === "instagram"
            ? `https://graph.facebook.com/${graphVersion}/${comment.externalCommentId}/replies`
            : `https://graph.facebook.com/${graphVersion}/${comment.externalCommentId}/comments`;
        const metaRes = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${acc.accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ message: text.trim() }),
          signal: AbortSignal.timeout(15000)
        });
        const metaData = await metaRes.json().catch(() => ({}));
        if (metaRes.ok && metaData?.id) remoteReplyId = metaData.id;
        else {
          const code = Number(metaData?.error?.code || 0);
          const status = code === 190 ? 401 : [10, 200, 294].includes(code) ? 403 : metaRes.status === 429 ? 429 : 502;
          return NextResponse.json({ error: metaData?.error?.message || "Meta could not publish this reply." }, { status });
        }
      } catch (err) {
        const uncertain = err?.name === "TimeoutError" || err?.name === "AbortError";
        return NextResponse.json(
          { error: uncertain ? "Reply outcome uncertain (timed out). Check Meta before retrying." : "Meta could not publish this reply.", unconfirmed: uncertain },
          { status: uncertain ? 504 : 502 }
        );
      }

      const prefix = comment.platform === "instagram" ? "ig_rep_" : "fb_rep_";
      const newReply = {
        id: `${prefix}${remoteReplyId}`,
        sender: "agent",
        text: text.trim(),
        timestamp: new Date().toISOString(),
        isAutoReply: false,
        deliveredViaApi: true
      };

      const nextReplies = [...(comment.replies || []), newReply];
      await db.collection("comments").updateOne(
        { _id: comment._id },
        { $push: { replies: newReply }, $set: { status: "replied", updatedAt: newReply.timestamp } }
      );

      return NextResponse.json({
        success: true,
        reply: newReply,
        deliveredViaApi: true,
        comment: { ...comment, replies: nextReplies, status: "replied" }
      });
    }

    if (action === "send_dm") {
      const { commentId, dmText } = body;
      if (!commentId || !dmText?.trim()) {
        return NextResponse.json({ error: "commentId and dmText are required" }, { status: 400 });
      }

      const commentScope = { $and: [workspaceScope, { id: commentId }] };
      const comment = await db.collection("comments").findOne(commentScope);
      if (!comment) {
        return NextResponse.json({ error: "Comment not found" }, { status: 404 });
      }
      if (!comment.externalCommentId || !/^[\w.:-]+$/.test(String(comment.externalCommentId))) {
        return NextResponse.json({ error: "This comment is missing a valid Meta comment ID." }, { status: 409 });
      }

      const accounts = await getAccounts(userId, organizationId);
      const acc = pickOriginatingAccount(accounts, comment);
      // For Facebook Login Page tokens, both FB and IG private replies go to the Facebook Page node.
      const nodeId = acc?.platform === "instagram" ? (acc.linkedPageId || acc.pageId || acc.igUserId) : acc?.pageId;
      if (!acc || !nodeId) {
        return NextResponse.json({ error: "Could not identify the originating connected account for this comment." }, { status: 409 });
      }

      let metaMsgId = null;
      try {
        const metaRes = await fetch(`https://graph.facebook.com/${graphVersion}/${nodeId}/messages`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${acc.accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            recipient: { comment_id: comment.externalCommentId },
            message: { text: dmText.trim() }
          }),
          signal: AbortSignal.timeout(15000)
        });
        const metaData = await metaRes.json().catch(() => ({}));
        if (metaRes.ok && metaData?.message_id) metaMsgId = metaData.message_id;
        else {
          const code = Number(metaData?.error?.code || 0);
          const status = code === 190 ? 401 : [10, 200, 294].includes(code) ? 403 : metaRes.status === 429 ? 429 : 502;
          return NextResponse.json(
            { error: metaData?.error?.message || "Meta could not send this private reply. Verify permissions and the 7-day private reply window." },
            { status }
          );
        }
      } catch (err) {
        const uncertain = err?.name === "TimeoutError" || err?.name === "AbortError";
        return NextResponse.json(
          { error: uncertain ? "Private reply outcome uncertain (timed out). Check Meta before retrying." : "Meta could not send this private reply.", unconfirmed: uncertain },
          { status: uncertain ? 504 : 502 }
        );
      }

      const externalId = `meta_dm_${comment.platform}_private_${comment.id}`;
      const nowIso = new Date().toISOString();
      await upsertConversation({
        userId,
        organizationId: organizationId || null,
        accountId: acc._id?.toString() || nodeId,
        accountName: acc.name || acc.platform,
        externalId,
        syncedFromMeta: true,
        source: "meta_private_reply",
        platform: comment.platform || "instagram",
        participant: {
          name: comment.authorName || "Customer",
          username: (comment.authorHandle || "user").replace(/^@/, "")
        },
        status: "open",
        unreadCount: 0,
        lastMessageAt: nowIso,
        messages: [
          {
            id: `cmt_${comment.id}`,
            sender: "user",
            text: `[Commented on "${comment.postTitle}"]: ${comment.text}`,
            timestamp: comment.createdAt || nowIso
          },
          {
            id: metaMsgId,
            sender: "agent",
            text: dmText.trim(),
            timestamp: nowIso,
            deliveredViaApi: true
          }
        ]
      });

      serverCache.revalidateTag(`user:${userId}`);
      return NextResponse.json({ success: true, conversationExternalId: externalId, deliveredViaApi: true });
    }

    if (action === "simulate_incoming") {
      const {
        platform = "instagram",
        authorName = "Test Commenter",
        authorHandle = "@test_commenter",
        postTitle = "Test Post",
        text = ""
      } = body;

      if (!text.trim()) {
        return NextResponse.json({ error: "Comment text is required" }, { status: 400 });
      }

      const nowIso = new Date().toISOString();
      const newComment = {
        id: `test_cmt_${Date.now()}`,
        userId,
        organizationId: organizationId || null,
        platform,
        authorName: authorName.trim() || "Commenter",
        authorHandle: authorHandle.startsWith("@") ? authorHandle : `@${authorHandle}`,
        postTitle: postTitle.trim() || "Test Post",
        postThumbnail: "/images/hero-creator-3d.jpg",
        text: text.trim(),
        status: "unread",
        liked: false,
        hidden: false,
        replies: [],
        createdAt: nowIso
      };

      const matchedRule = await matchRule(null, platform, "comment", text.trim(), userId, organizationId);
      let autoReplySent = null;
      let dmTriggered = false;

      if (matchedRule) {
        const templateMsg =
          matchedRule.dmReply?.messages?.[0]?.text ||
          `Thanks ${newComment.authorName}! We sent the details to your DM.`;
        const replyText = templateMsg.replace(/\{\{first_name\}\}/gi, newComment.authorName.split(" ")[0]);

        autoReplySent = {
          id: `rep_auto_${Date.now()}`,
          sender: "agent",
          text: replyText,
          timestamp: new Date().toISOString(),
          isAutoReply: true,
          ruleName: matchedRule.name
        };

        newComment.replies = [autoReplySent];
        newComment.status = "replied";

        if (matchedRule.type === "both") {
          dmTriggered = true;
          await upsertConversation({
            userId,
            organizationId,
            externalId: `meta_dm_${platform}_auto_${newComment.id}`,
            platform,
            participant: {
              name: newComment.authorName,
              username: newComment.authorHandle.replace(/^@/, "")
            },
            status: "open",
            unreadCount: 0,
            lastMessageAt: new Date().toISOString(),
            messages: [
              {
                id: `auto_in_${newComment.id}`,
                sender: "user",
                text: `[Comment Trigger "${matchedRule.name}"]: ${newComment.text}`,
                timestamp: nowIso
              },
              {
                id: `auto_out_${newComment.id}`,
                sender: "agent",
                text: replyText,
                timestamp: new Date().toISOString(),
                isAutoReply: true,
                ruleName: matchedRule.name
              }
            ]
          });
          serverCache.revalidateTag(`user:${userId}`);
        }

        if (matchedRule._id) {
          await db.collection("rules").updateOne(
            { _id: matchedRule._id },
            {
              $inc: { "stats.totalTriggered": 1, "stats.totalRepliesSent": 1 },
              $set: { "stats.lastTriggeredAt": new Date().toISOString() }
            }
          );
        }
      }

      await db.collection("comments").insertOne(newComment);

      return NextResponse.json({
        success: true,
        comment: newComment,
        matchedRule: matchedRule ? { id: matchedRule._id, name: matchedRule.name } : null,
        autoReplySent,
        dmTriggered
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/comments error:", error?.message);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const { userId, organizationId } = auth;
    const db = (await clientPromise).db("postfly");
    const workspaceScope = await organizationScope(db, userId, organizationId);

    const body = await req.json();
    const { commentId, status, liked, hidden } = body;
    if (!commentId) return NextResponse.json({ error: "commentId required" }, { status: 400 });

    const commentScope = { $and: [workspaceScope, { id: commentId }] };
    const comment = await db.collection("comments").findOne(commentScope);
    if (!comment) return NextResponse.json({ error: "Comment not found" }, { status: 404 });

    // Require confirmed Meta response before mutating local hidden state.
    if (hidden !== undefined && comment.externalCommentId) {
      if (!/^[\w.:-]+$/.test(String(comment.externalCommentId))) {
        return NextResponse.json({ error: "Invalid Meta comment ID." }, { status: 400 });
      }
      const accounts = await getAccounts(userId, organizationId);
      const acc = pickOriginatingAccount(accounts, comment);
      if (!acc) {
        return NextResponse.json({ error: "Could not identify the originating connected account for this comment." }, { status: 409 });
      }
      const metaUrl =
        comment.platform === "instagram"
          ? `https://graph.facebook.com/${version()}/${comment.externalCommentId}?hide=${Boolean(hidden)}`
          : `https://graph.facebook.com/${version()}/${comment.externalCommentId}`;
      let metaRes;
      try {
        metaRes = await fetch(metaUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${acc.accessToken}`,
            "Content-Type": "application/json"
          },
          body: comment.platform === "facebook" ? JSON.stringify({ is_hidden: Boolean(hidden) }) : undefined,
          signal: AbortSignal.timeout(15000)
        });
      } catch (err) {
        const uncertain = err?.name === "TimeoutError" || err?.name === "AbortError";
        return NextResponse.json(
          { error: uncertain ? "Comment visibility change timed out. Check Meta before retrying." : "Meta could not update comment visibility.", unconfirmed: uncertain },
          { status: uncertain ? 504 : 502 }
        );
      }
      const metaData = await metaRes.json().catch(() => ({}));
      if (!metaRes.ok || metaData?.error) {
        const code = Number(metaData?.error?.code || 0);
        const status = code === 190 ? 401 : [10, 200, 294].includes(code) ? 403 : metaRes.status === 429 ? 429 : 502;
        return NextResponse.json(
          { error: metaData?.error?.message || "Meta rejected the comment visibility change." },
          { status }
        );
      }
    }

    const updates = { updatedAt: new Date().toISOString() };
    if (status !== undefined) {
      if (!["unread", "pending", "replied", "resolved"].includes(status)) {
        return NextResponse.json({ error: "Invalid comment status." }, { status: 400 });
      }
      updates.status = status;
    }
    if (liked !== undefined) updates.liked = Boolean(liked);
    if (hidden !== undefined) updates.hidden = Boolean(hidden);

    await db.collection("comments").updateOne({ _id: comment._id }, { $set: updates });
    return NextResponse.json({ success: true, updates });
  } catch (error) {
    console.error("PATCH /api/comments error:", error?.message);
    return NextResponse.json({ error: "Failed to update comment" }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.DELETE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const { userId, organizationId } = auth;
    const db = (await clientPromise).db("postfly");
    const workspaceScope = await organizationScope(db, userId, organizationId);

    const { searchParams } = new URL(req.url);
    const commentId = searchParams.get("id");
    if (!commentId) return NextResponse.json({ error: "id required" }, { status: 400 });

    const commentScope = { $and: [workspaceScope, { id: commentId }] };
    const result = await db.collection("comments").deleteOne(commentScope);
    if (!result?.deletedCount) {
      return NextResponse.json({ error: "Comment not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, localOnly: true });
  } catch (error) {
    console.error("DELETE /api/comments error:", error?.message);
    return NextResponse.json({ error: "Failed to delete comment" }, { status: 500 });
  }
}
