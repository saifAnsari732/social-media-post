import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getAccounts, updateRule, upsertConversation } from "@/lib/db";
import { matchRule } from "@/lib/automation/rule-matcher";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

async function getAuthUserId(req, permission = PERMISSIONS.READ) {
  const auth = await requireAuth(req, { permission });
  if (auth.error) return null;
  return auth.userId;
}

/**
 * Pull real live comments & nested replies from connected Instagram Business & Facebook Page accounts
 * via Meta Graph API v20.0. Zero dummy/mock comments are ever seeded.
 */
async function syncRealMetaComments(db, userId, accounts) {
  const syncWarnings = [];
  const metaAccounts = (accounts || []).filter(
    (a) =>
      (a.platform === "facebook" || a.platform === "instagram") &&
      a.accessToken &&
      (a.pageId || a.igUserId)
  );

  for (const acc of metaAccounts) {
    try {
      if (acc.platform === "instagram" && acc.igUserId) {
        const url = `https://graph.facebook.com/v20.0/${acc.igUserId}/media?fields=id,caption,media_url,thumbnail_url,comments.limit(15){id,text,username,timestamp,like_count,hidden,replies{id,text,username,timestamp}}&limit=8&access_token=${encodeURIComponent(acc.accessToken)}`;
        const res = await fetch(url);
        const json = await res.json();

        if (json?.error) {
          syncWarnings.push(`${acc.name || "Instagram"}: ${json.error.message}`);
          continue;
        }

        for (const media of json?.data || []) {
          for (const c of media.comments?.data || []) {
            const cmtId = `ig_cmt_${c.id}`;
            const replies = (c.replies?.data || []).map((r) => ({
              id: `ig_rep_${r.id}`,
              sender: r.username === acc.username ? "agent" : "user",
              text: r.text || "",
              timestamp: r.timestamp || new Date().toISOString(),
              isAutoReply: false
            }));

            await db.collection("comments").updateOne(
              { userId, id: cmtId },
              {
                $set: {
                  id: cmtId,
                  externalCommentId: c.id,
                  userId,
                  platform: "instagram",
                  accountName: acc.name || acc.username || "Instagram",
                  authorName: c.username || "Instagram User",
                  authorHandle: `@${c.username || "user"}`,
                  postTitle: (media.caption || "Instagram Post").slice(0, 64),
                  postThumbnail: media.thumbnail_url || media.media_url || "/images/hero-creator-3d.jpg",
                  text: c.text || "",
                  hidden: Boolean(c.hidden),
                  likeCount: c.like_count || 0,
                  replies,
                  syncedFromMeta: true,
                  createdAt: c.timestamp || new Date().toISOString()
                },
                $setOnInsert: {
                  status: replies.length > 0 ? "replied" : "unread",
                  liked: false
                }
              },
              { upsert: true }
            );
          }
        }
      } else if (acc.platform === "facebook" && acc.pageId) {
        const url = `https://graph.facebook.com/v20.0/${acc.pageId}/feed?fields=id,message,full_picture,comments.limit(15){id,message,from,created_time,like_count,is_hidden,comments{id,message,from,created_time}}&limit=8&access_token=${encodeURIComponent(acc.accessToken)}`;
        const res = await fetch(url);
        const json = await res.json();

        if (json?.error) {
          syncWarnings.push(`${acc.name || "Facebook"}: ${json.error.message}`);
          continue;
        }

        for (const post of json?.data || []) {
          for (const c of post.comments?.data || []) {
            const cmtId = `fb_cmt_${c.id}`;
            const replies = (c.comments?.data || []).map((r) => ({
              id: `fb_rep_${r.id}`,
              sender: String(r.from?.id) === String(acc.pageId) ? "agent" : "user",
              text: r.message || "",
              timestamp: r.created_time || new Date().toISOString(),
              isAutoReply: false
            }));

            await db.collection("comments").updateOne(
              { userId, id: cmtId },
              {
                $set: {
                  id: cmtId,
                  externalCommentId: c.id,
                  userId,
                  platform: "facebook",
                  accountName: acc.name || "Facebook Page",
                  authorName: c.from?.name || "Facebook User",
                  authorHandle: c.from?.name || "fb_user",
                  postTitle: (post.message || "Facebook Post").slice(0, 64),
                  postThumbnail: post.full_picture || "/images/automation-workflow-3d.jpg",
                  text: c.message || "",
                  hidden: Boolean(c.is_hidden),
                  likeCount: c.like_count || 0,
                  replies,
                  syncedFromMeta: true,
                  createdAt: c.created_time || new Date().toISOString()
                },
                $setOnInsert: {
                  status: replies.length > 0 ? "replied" : "unread",
                  liked: false
                }
              },
              { upsert: true }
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
    const userId = await getAuthUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized", comments: [] }, { status: 401 });
    }

    const client = await clientPromise;
    const db = client.db();

    const { searchParams } = new URL(req.url);
    const forceSync = searchParams.get("sync") === "1";

    const accounts = await getAccounts(userId);
    const metaAccounts = (accounts || []).filter(
      (a) => (a.platform === "facebook" || a.platform === "instagram") && a.accessToken
    );

    let syncWarnings = [];
    if (metaAccounts.length > 0 && (forceSync || !serverCache.get(`comments_synced:${userId}`))) {
      const syncResult = await syncRealMetaComments(db, userId, metaAccounts);
      syncWarnings = syncResult.syncWarnings;
      serverCache.set(`comments_synced:${userId}`, true, 25, [`user:${userId}`]);
    }

    const comments = await db.collection("comments").find({ userId }).toArray();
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
    console.error("GET /api/comments error:", error);
    return NextResponse.json({ error: "Failed to load comments", comments: [] }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const userId = await getAuthUserId(req);
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { action = "reply" } = body;
    if (action === "simulate_incoming" && process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Simulation is available only in development." }, { status: 403 });
    }
    const client = await clientPromise;
    const db = client.db();

    if (action === "reply") {
      const { commentId, text } = body;
      if (!commentId || !text?.trim()) {
        return NextResponse.json({ error: "commentId and text are required" }, { status: 400 });
      }

      const comment = await db.collection("comments").findOne({ userId, id: commentId });
      if (!comment) {
        return NextResponse.json({ error: "Comment not found" }, { status: 404 });
      }

      let deliveredViaApi = false;
      let apiError = null;

      if (comment.externalCommentId) {
        try {
          const accounts = await getAccounts(userId);
          const acc = accounts.find((a) => a.platform === comment.platform && a.accessToken);
          if (acc) {
            const endpoint =
              comment.platform === "instagram"
                ? `https://graph.facebook.com/v20.0/${comment.externalCommentId}/replies?access_token=${encodeURIComponent(acc.accessToken)}`
                : `https://graph.facebook.com/v20.0/${comment.externalCommentId}/comments?access_token=${encodeURIComponent(acc.accessToken)}`;
            const metaRes = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ message: text.trim() })
            });
            const metaData = await metaRes.json();
            if (metaData?.id) deliveredViaApi = true;
            else if (metaData?.error?.message) apiError = metaData.error.message;
          }
        } catch (err) {
          apiError = err.message;
        }
      }

      if (!deliveredViaApi) {
        return NextResponse.json({ error: apiError || "Meta could not publish this reply. Check the connected account and permissions." }, { status: 502 });
      }
      const newReply = {
        id: `rep_${Date.now()}`,
        sender: "agent",
        text: text.trim(),
        timestamp: new Date().toISOString(),
        isAutoReply: false,
        deliveredViaApi
      };

      const nextReplies = [...(comment.replies || []), newReply];
      await db.collection("comments").updateOne(
        { userId, id: commentId },
        { $set: { replies: nextReplies, status: "replied", updatedAt: newReply.timestamp } }
      );

      return NextResponse.json({
        success: true,
        reply: newReply,
        deliveredViaApi,
        apiError,
        comment: { ...comment, replies: nextReplies, status: "replied" }
      });
    }

    if (action === "send_dm") {
      const { commentId, dmText } = body;
      if (!commentId || !dmText?.trim()) {
        return NextResponse.json({ error: "commentId and dmText are required" }, { status: 400 });
      }

      const comment = await db.collection("comments").findOne({ userId, id: commentId });
      if (!comment) {
        return NextResponse.json({ error: "Comment not found" }, { status: 404 });
      }

      let deliveredViaApi = false;
      let apiError = null;

      // Attempt Meta Graph API Private Reply to comment if externalCommentId exists
      if (comment.externalCommentId) {
        try {
          const accounts = await getAccounts(userId);
          const acc = accounts.find((a) => a.platform === comment.platform && a.accessToken);
          const nodeId = acc?.platform === "instagram" ? acc.igUserId || acc.pageId : acc?.pageId;
          if (acc && nodeId) {
            const metaRes = await fetch(
              `https://graph.facebook.com/v20.0/${nodeId}/messages?access_token=${encodeURIComponent(acc.accessToken)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  recipient: { comment_id: comment.externalCommentId },
                  message: { text: dmText.trim() }
                })
              }
            );
            const metaData = await metaRes.json();
            if (metaData?.message_id) deliveredViaApi = true;
            else if (metaData?.error?.message) apiError = metaData.error.message;
          }
        } catch (err) {
          apiError = err.message;
        }
      }

      if (!deliveredViaApi) {
        return NextResponse.json({ error: apiError || "Meta could not send this private reply. Check the connected account and permissions." }, { status: 502 });
      }
      const externalId = `dm_from_${comment.id}`;
      const nowIso = new Date().toISOString();
      await upsertConversation({
        userId,
        externalId,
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
            sender: "user",
            text: `[Commented on "${comment.postTitle}"]: ${comment.text}`,
            timestamp: comment.createdAt || nowIso
          },
          {
            sender: "agent",
            text: dmText.trim(),
            timestamp: nowIso,
            deliveredViaApi
          }
        ]
      });

      serverCache.revalidateTag(`user:${userId}`);
      return NextResponse.json({ success: true, conversationExternalId: externalId, deliveredViaApi, apiError });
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

      const matchedRule = await matchRule(null, platform, "comment", text.trim(), userId);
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
            externalId: `auto_dm_${newComment.id}`,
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
                sender: "user",
                text: `[Comment Trigger "${matchedRule.name}"]: ${newComment.text}`,
                timestamp: nowIso
              },
              {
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
          await updateRule(
            matchedRule._id.toString(),
            {
              "stats.totalTriggered": (matchedRule.stats?.totalTriggered || 0) + 1,
              "stats.totalRepliesSent": (matchedRule.stats?.totalRepliesSent || 0) + 1,
              "stats.lastTriggeredAt": new Date().toISOString()
            },
            userId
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
    console.error("POST /api/comments error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const userId = await getAuthUserId(req);
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { commentId, status, liked, hidden } = body;
    if (!commentId) return NextResponse.json({ error: "commentId required" }, { status: 400 });

    const client = await clientPromise;
    const db = client.db();
    const comment = await db.collection("comments").findOne({ userId, id: commentId });

    // If hiding/unhiding a real Meta comment, sync hide state via Graph API
    if (hidden !== undefined && comment?.externalCommentId) {
      try {
        const accounts = await getAccounts(userId);
        const acc = accounts.find((a) => a.platform === comment.platform && a.accessToken);
        if (acc) {
          const url =
            comment.platform === "instagram"
              ? `https://graph.facebook.com/v20.0/${comment.externalCommentId}?hide=${Boolean(hidden)}&access_token=${encodeURIComponent(acc.accessToken)}`
              : `https://graph.facebook.com/v20.0/${comment.externalCommentId}?access_token=${encodeURIComponent(acc.accessToken)}`;
          await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: comment.platform === "facebook" ? JSON.stringify({ is_hidden: Boolean(hidden) }) : undefined
          });
        }
      } catch (err) {
        console.warn("Meta hide comment API skipped:", err.message);
      }
    }

    const updates = { updatedAt: new Date().toISOString() };
    if (status !== undefined) updates.status = status;
    if (liked !== undefined) updates.liked = Boolean(liked);
    if (hidden !== undefined) updates.hidden = Boolean(hidden);

    await db.collection("comments").updateOne({ userId, id: commentId }, { $set: updates });
    return NextResponse.json({ success: true, updates });
  } catch (error) {
    console.error("PATCH /api/comments error:", error);
    return NextResponse.json({ error: "Failed to update comment" }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const userId = await getAuthUserId(req);
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const commentId = searchParams.get("id");
    if (!commentId) return NextResponse.json({ error: "id required" }, { status: 400 });

    const client = await clientPromise;
    const db = client.db();
    await db.collection("comments").deleteOne({ userId, id: commentId });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/comments error:", error);
    return NextResponse.json({ error: "Failed to delete comment" }, { status: 500 });
  }
}
