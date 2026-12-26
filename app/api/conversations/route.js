import { organizationScope } from "@/lib/security/organizationScope.mjs";
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getAccounts, getConversations, upsertConversation } from "@/lib/db";
import { matchRule } from "@/lib/automation/rule-matcher";
import { serverCache } from "@/lib/cache";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { isMetaInboxConversation } from "@/lib/metaInbox.mjs";
import { messagingWindow, version } from "@/lib/social/meta.mjs";
import { normalizeTimestamp } from "@/lib/social/sync.mjs";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

function mergeMessagesById(existing = [], incoming = []) {
  const byId = new Map();
  const unnamed = [];
  for (const m of existing) {
    if (m?.id) byId.set(String(m.id), m);
    else if (m) unnamed.push(m);
  }
  for (const m of incoming) {
    if (m?.id) byId.set(String(m.id), m);
    else if (m) unnamed.push(m);
  }
  const merged = [...byId.values(), ...unnamed];
  merged.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
  return merged;
}

/**
 * Pull live DM conversations from connected Facebook Pages & Instagram Business accounts
 * via Meta Graph API and merge them into this tenant's conversations collection.
 */
async function syncRealMetaConversations(userId, organizationId, accounts, workspaceScope) {
  const syncWarnings = [];
  const graphVersion = version();
  const metaAccounts = (accounts || []).filter(
    (a) =>
      (a.platform === "facebook" || a.platform === "instagram") &&
      a.accessToken &&
      (a.pageId || a.igUserId || a.providerAccountId)
  );
  const db = (await clientPromise).db("postfly");

  for (const acc of metaAccounts) {
    const isIg = acc.platform === "instagram";
    // For Facebook Login Page tokens, both FB and linked IG conversations live on the Facebook Page node.
    const nodeId = isIg ? (acc.linkedPageId || acc.pageId || acc.igUserId || acc.providerAccountId) : (acc.pageId || acc.providerAccountId);
    if (!nodeId) continue;

    try {
      const platformParam = isIg ? "&platform=instagram" : "";
      const url = `https://graph.facebook.com/${graphVersion}/${nodeId}/conversations?fields=id,updated_time,participants,messages.limit(25){id,message,from,created_time,attachments}${platformParam}&limit=25`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${acc.accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(15000)
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || data?.error) {
        syncWarnings.push(`${acc.name || acc.platform}: ${data?.error?.message || `HTTP ${res.status}`}`);
        continue;
      }

      const threads = Array.isArray(data?.data) ? data.data : [];
      const selfIds = new Set([acc.pageId, acc.linkedPageId, acc.igUserId, acc.providerAccountId, acc.accountId].filter(Boolean).map(String));

      for (const thread of threads) {
        const participants = thread.participants?.data || [];
        const customer =
          participants.find((p) => !selfIds.has(String(p.id))) ||
          participants[0] || { id: thread.id, name: `${acc.platform} User` };

        const rawMsgs = Array.isArray(thread.messages?.data) ? thread.messages.data : [];
        const formattedMessages = rawMsgs
          .slice()
          .reverse()
          .filter((m) => m.message || m.attachments?.data?.length)
          .map((m) => ({
            id: m.id,
            sender: selfIds.has(String(m.from?.id)) ? "agent" : "user",
            text: m.message || "[Media attachment]",
            ...(m.attachments?.data?.length ? { attachments: m.attachments.data } : {}),
            timestamp: normalizeTimestamp(m.created_time) || normalizeTimestamp(thread.updated_time) || null
          }))
          .filter((m) => Boolean(m.timestamp));

        if (formattedMessages.length === 0) continue;

        const defaultExternalId = `meta_dm_${acc.platform}_${thread.id}`;
        const tenantFilter = workspaceScope;
        // Reuse existing webhook-created thread for the same customer AND account so webhook + sync never duplicate or collide across pages.
        const accKey = acc._id?.toString() || acc.linkedPageId || acc.pageId || acc.igUserId;
        const pageOrIgKey = isIg ? (acc.igUserId || acc.providerAccountId) : (acc.pageId || acc.providerAccountId);
        const existing = await db.collection("conversations").findOne({
          $and: [
            tenantFilter,
            {
              $or: [
                { externalId: defaultExternalId },
                {
                  platform: acc.platform,
                  recipientId: customer.id,
                  $or: [
                    { accountId: accKey },
                    ...(pageOrIgKey ? [{ accountId: String(pageOrIgKey) }] : []),
                    ...(pageOrIgKey ? [{ externalId: `${isIg ? "ig" : "fb"}_dm_${pageOrIgKey}_${customer.id}` }] : [])
                  ]
                }
              ]
            }
          ]
        });
        const externalId = existing?.externalId || defaultExternalId;
        const mergedMessages = mergeMessagesById(existing?.messages || [], formattedMessages);
        const latestIncoming = [...mergedMessages]
          .reverse()
          .find((m) => m.sender === "user" && m.timestamp && !String(m.id || "").startsWith("cmt_"));
        const lastMessageAt = normalizeTimestamp(thread.updated_time) || mergedMessages[mergedMessages.length - 1]?.timestamp || new Date().toISOString();

        const targetFilter = existing?._id ? { _id: existing._id } : { organizationId, externalId };
        await db.collection("conversations").updateOne(
          targetFilter,
          {
            $set: {
              userId: existing?.userId || userId,
              organizationId: organizationId || existing?.organizationId || null,
              externalId,
              metaThreadId: thread.id,
              accountId: accKey,
              accountName: acc.name || acc.platform,
              recipientId: customer.id,
              platform: acc.platform,
              participant: {
                name: customer.name || customer.username || "Customer",
                username: customer.username || customer.id || "user"
              },
              messages: mergedMessages,
              syncedFromMeta: true,
              updatedAt: new Date().toISOString()
            },
            $max: {
              lastMessageAt,
              ...(latestIncoming ? { lastIncomingAt: latestIncoming.timestamp } : {})
            },
            $setOnInsert: {
              status: "open",
              unreadCount: mergedMessages[mergedMessages.length - 1]?.sender === "user" ? 1 : 0,
              assignedTo: "Unassigned",
              tags: [],
              notes: "",
              createdAt: new Date().toISOString()
            }
          },
          { upsert: !existing?._id }
        );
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
    const shouldSync = searchParams.get("sync") === "1" || searchParams.get("fresh") === "1";

    const accounts = await getAccounts(userId, organizationId);
    const metaAccounts = (accounts || []).filter(
      (a) => (a.platform === "facebook" || a.platform === "instagram") && a.accessToken
    );

    let syncWarnings = [];
    if (metaAccounts.length > 0 && (shouldSync || !serverCache.get(`convos_synced:${organizationId}:${userId}`))) {
      const syncResult = await syncRealMetaConversations(userId, organizationId, metaAccounts, workspaceScope);
      syncWarnings = syncResult.syncWarnings;
      serverCache.set(`convos_synced:${organizationId}:${userId}`, true, 25, [`user:${userId}`]);
    }

    const convScope = workspaceScope;
    const conversations = (await db.collection("conversations").find(convScope).sort({ lastMessageAt: -1 }).toArray()).filter(isMetaInboxConversation);
    let teamMembers = [];
    if (organizationId) {
      const memberships = await db.collection("organization_memberships").find({ organizationId, status: /^active$/i }).toArray();
      const memberIds = memberships.map((m) => m.userId).filter(Boolean);
      if (memberIds.length > 0) {
        const users = await db.collection("users").find({ userId: { $in: memberIds } }, { projection: { _id: 0, userId: 1, name: 1 } }).toArray();
        teamMembers = users.map((u) => ({ userId: u.userId, name: u.name || u.userId }));
      }
    }

    return NextResponse.json(
      {
        conversations,
        teamMembers,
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
    console.error("Error fetching conversations:", error?.message);
    return NextResponse.json({ error: "Internal Server Error", conversations: [] }, { status: 500 });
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

    if (action === "simulate_incoming") {
      const {
        platform = "instagram",
        participantName = "Test Customer",
        participantUsername = "test_customer",
        text = ""
      } = body;

      if (!text.trim()) {
        return NextResponse.json({ error: "Message text is required" }, { status: 400 });
      }

      const nowIso = new Date().toISOString();
      const cleanHandle = participantUsername.replace(/^@/, "").trim() || "customer";
      const externalId = `meta_dm_${platform}_test_${cleanHandle}_${userId}`;

      const incomingMsg = {
        id: `sim_in_${Date.now()}`,
        sender: "user",
        text: text.trim(),
        timestamp: nowIso
      };

      const messagesToAppend = [incomingMsg];
      const matchedRule = await matchRule(null, platform, "dm", text.trim(), userId, organizationId);
      let autoReplyMsg = null;

      if (matchedRule) {
        const template =
          matchedRule.dmReply?.messages?.[0]?.text ||
          `Hi ${participantName.split(" ")[0]}! Thanks for messaging us.`;
        const replyText = template.replace(/\{\{first_name\}\}/gi, participantName.split(" ")[0]);

        autoReplyMsg = {
          id: `sim_out_${Date.now()}`,
          sender: "agent",
          text: replyText,
          timestamp: new Date(Date.now() + 500).toISOString(),
          isAutoReply: true,
          ruleName: matchedRule.name
        };
        messagesToAppend.push(autoReplyMsg);

        if (matchedRule._id) {
          await db.collection("rules").updateOne(
            { _id: matchedRule._id },
            {
              $inc: { "stats.totalTriggered": 1, "stats.totalRepliesSent": 1 },
              $set: { "stats.lastTriggeredAt": nowIso }
            }
          );
        }
      }

      const updated = await upsertConversation({
        userId,
        organizationId,
        externalId,
        platform,
        syncedFromMeta: false,
        participant: {
          name: participantName.trim() || "Customer",
          username: cleanHandle
        },
        status: "open",
        unreadCount: autoReplyMsg ? 0 : 1,
        lastIncomingAt: nowIso,
        lastMessageAt: autoReplyMsg ? autoReplyMsg.timestamp : nowIso,
        messages: messagesToAppend
      });

      serverCache.revalidateTag(`user:${userId}`);
      return NextResponse.json({
        success: true,
        conversation: updated,
        matchedRule: matchedRule ? { id: matchedRule._id, name: matchedRule.name } : null,
        autoReplyMsg
      });
    }

    const { conversationId, text, externalId, platform = "instagram", recipientId } = body;
    const convExternalId = externalId || conversationId;

    if (!text?.trim() || !convExternalId) {
      return NextResponse.json({ error: "Text and externalId are required" }, { status: 400 });
    }

    const tenantConvFilter = { $and: [workspaceScope, { externalId: convExternalId }] };
    const conv = await db.collection("conversations").findOne(tenantConvFilter);
    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    // Enforce standard 24-hour customer service messaging window before calling Meta.
    // Comment-origin synthetic messages (e.g. meta_private_reply / cmt_*) do NOT open the 24h DM window.
    const lastIncoming =
      conv.lastIncomingAt ||
      (conv.source === "meta_private_reply"
        ? null
        : [...(conv.messages || [])].reverse().find((m) => m.sender === "user" && m.timestamp && !String(m.id || "").startsWith("cmt_"))?.timestamp) ||
      null;
    if (!messagingWindow(lastIncoming)) {
      return NextResponse.json(
        { error: "The standard 24-hour messaging window is closed. Wait for a new message from the customer before replying." },
        { status: 409 }
      );
    }

    if (recipientId && recipientId !== conv.recipientId) return NextResponse.json({ error: "Recipient does not match this conversation." }, { status: 400 });
    const targetRecipient = conv.recipientId;
    if (!targetRecipient) {
      return NextResponse.json({ error: "Conversation recipient is unavailable." }, { status: 400 });
    }

    // Select the exact originating account stored on the conversation.
    const accounts = await getAccounts(userId, organizationId);
    const activePlatform = conv.platform || platform;
    const acc =
      (conv.accountId && accounts.find((a) => String(a._id) === String(conv.accountId) || (a.platform === activePlatform && (a.pageId === conv.accountId || a.linkedPageId === conv.accountId || a.igUserId === conv.accountId)))) ||
      (conv.accountName && accounts.find((a) => a.platform === activePlatform && a.name === conv.accountName && a.accessToken)) ||
      null;
    if (!acc || !acc.accessToken) {
      return NextResponse.json({ error: "The connected account for this conversation is unavailable or needs reconnection." }, { status: 409 });
    }

    const targetNode = activePlatform === "instagram" ? (acc.linkedPageId || acc.pageId || acc.igUserId) : acc.pageId;
    if (!targetNode) {
      return NextResponse.json({ error: "Meta Page/Instagram destination ID is missing for this account." }, { status: 409 });
    }

    let metaMessageId = null;
    try {
      const metaRes = await fetch(`https://graph.facebook.com/${version()}/${targetNode}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${acc.accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          recipient: { id: targetRecipient },
          message: { text: text.trim() },
          ...(activePlatform === "facebook" ? { messaging_type: "RESPONSE" } : {})
        }),
        signal: AbortSignal.timeout(15000)
      });
      const metaData = await metaRes.json().catch(() => ({}));
      if (metaRes.ok && metaData?.message_id) {
        metaMessageId = metaData.message_id;
      } else {
        const code = Number(metaData?.error?.code || 0);
        const status = code === 190 ? 401 : [10, 200, 294].includes(code) ? 403 : metaRes.status === 429 ? 429 : 502;
        return NextResponse.json(
          { error: metaData?.error?.message || "Meta rejected this message. Check permissions and the messaging window." },
          { status }
        );
      }
    } catch (metaErr) {
      const uncertain = metaErr?.name === "TimeoutError" || metaErr?.name === "AbortError";
      return NextResponse.json(
        {
          error: uncertain
            ? "Message delivery outcome is uncertain (request timed out). Check the conversation in Meta before retrying."
            : "Meta could not deliver this message.",
          unconfirmed: uncertain
        },
        { status: uncertain ? 504 : 502 }
      );
    }

    const newMessage = {
      id: metaMessageId,
      sender: "agent",
      text: text.trim(),
      timestamp: new Date().toISOString(),
      deliveredViaApi: true
    };

    const updated = await upsertConversation({
      externalId: convExternalId,
      userId: conv.userId || userId,
      organizationId: organizationId || conv.organizationId || null,
      unreadCount: 0,
      lastMessageAt: newMessage.timestamp,
      messages: [newMessage]
    });

    serverCache.revalidateTag(`user:${userId}`);

    return NextResponse.json({
      success: true,
      conversation: updated,
      message: newMessage,
      deliveredViaApi: true
    });
  } catch (error) {
    console.error("Error posting message:", error?.message);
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
    const { externalId, status, notes, assignedTo, tags, unreadCount } = body;
    if (!externalId) {
      return NextResponse.json({ error: "externalId is required" }, { status: 400 });
    }

    const updates = { updatedAt: new Date().toISOString() };
    if (status !== undefined) {
      if (!["open", "resolved", "closed"].includes(status)) {
        return NextResponse.json({ error: "Invalid conversation status." }, { status: 400 });
      }
      updates.status = status;
    }
    if (notes !== undefined) updates.notes = String(notes).slice(0, 4000);
    if (assignedTo !== undefined) {
      const cleaned = assignedTo ? String(assignedTo).trim().slice(0, 120) : "";
      if (!cleaned || cleaned === "Unassigned") {
        updates.assignedTo = "Unassigned";
      } else if (organizationId) {
        const member = await db.collection("organization_memberships").findOne({
          organizationId,
          userId: cleaned,
          status: /^active$/i
        });
        if (!member) {
          return NextResponse.json({ error: "Assignee is not an active organization member." }, { status: 400 });
        }
        updates.assignedTo = cleaned;
      } else {
        updates.assignedTo = cleaned;
      }
    }
    if (Array.isArray(tags)) updates.tags = tags.slice(0, 20).map((t) => String(t).slice(0, 80));
    if (unreadCount !== undefined) updates.unreadCount = Math.max(0, Number(unreadCount) || 0);

    const result = await db.collection("conversations").updateOne(
      { $and: [workspaceScope, { externalId }] },
      { $set: updates }
    );
    if (!result.matchedCount) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });

    serverCache.revalidateTag(`user:${userId}`);
    return NextResponse.json({ success: true, updates });
  } catch (error) {
    console.error("PATCH /api/conversations error:", error?.message);
    return NextResponse.json({ error: "Failed to update conversation" }, { status: 500 });
  }
}
