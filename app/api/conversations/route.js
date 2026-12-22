import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getAccounts, getConversations, updateRule, upsertConversation } from "@/lib/db";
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
 * Pull real live DM conversations from connected Facebook Pages & Instagram Business accounts
 * via Meta Graph API v20.0 and upsert them into this tenant's conversations collection.
 */
async function syncRealMetaConversations(userId, accounts) {
  const syncWarnings = [];
  const metaAccounts = (accounts || []).filter(
    (a) =>
      (a.platform === "facebook" || a.platform === "instagram") &&
      a.accessToken &&
      (a.pageId || a.igUserId)
  );

  for (const acc of metaAccounts) {
    const isIg = acc.platform === "instagram";
    const nodeId = acc.pageId || acc.igUserId;
    if (!nodeId) continue;

    try {
      const platformParam = isIg ? "&platform=instagram" : "";
      const url = `https://graph.facebook.com/v20.0/${nodeId}/conversations?fields=id,updated_time,participants,messages.limit(15){id,message,from,created_time}${platformParam}&limit=20&access_token=${encodeURIComponent(acc.accessToken)}`;
      const res = await fetch(url);
      const data = await res.json();

      if (data?.error) {
        syncWarnings.push(`${acc.name || acc.platform}: ${data.error.message}`);
        continue;
      }

      const threads = Array.isArray(data?.data) ? data.data : [];
      const selfIds = new Set([acc.pageId, acc.igUserId, acc.accountId].filter(Boolean).map(String));

      for (const thread of threads) {
        const participants = thread.participants?.data || [];
        const customer =
          participants.find((p) => !selfIds.has(String(p.id))) ||
          participants[0] || { id: thread.id, name: `${acc.platform} User` };

        const rawMsgs = Array.isArray(thread.messages?.data) ? thread.messages.data : [];
        const formattedMessages = rawMsgs
          .slice()
          .reverse()
          .filter((m) => m.message)
          .map((m) => ({
            id: m.id,
            sender: selfIds.has(String(m.from?.id)) ? "agent" : "user",
            text: m.message,
            timestamp: m.created_time || thread.updated_time || new Date().toISOString()
          }));

        if (formattedMessages.length === 0) continue;

        const externalId = `meta_dm_${acc.platform}_${thread.id}`;
        const client = await clientPromise;
        const db = client.db();

        await db.collection("conversations").updateOne(
          { userId, externalId },
          {
            $set: {
              userId,
              externalId,
              metaThreadId: thread.id,
              accountId: acc._id?.toString() || acc.pageId || acc.igUserId,
              accountName: acc.name || acc.platform,
              recipientId: customer.id,
              platform: acc.platform,
              participant: {
                name: customer.name || customer.username || "Customer",
                username: customer.username || customer.id || "user"
              },
              messages: formattedMessages,
              lastMessageAt:
                thread.updated_time ||
                formattedMessages[formattedMessages.length - 1]?.timestamp ||
                new Date().toISOString(),
              syncedFromMeta: true,
              updatedAt: new Date().toISOString()
            },
            $setOnInsert: {
              status: "open",
              unreadCount: formattedMessages[formattedMessages.length - 1]?.sender === "user" ? 1 : 0,
              assignedTo: "Unassigned",
              tags: [],
              notes: "",
              createdAt: new Date().toISOString()
            }
          },
          { upsert: true }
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
    const userId = await getAuthUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized", conversations: [] }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const shouldSync = searchParams.get("sync") === "1" || searchParams.get("fresh") === "1";

    const accounts = await getAccounts(userId);
    const metaAccounts = (accounts || []).filter(
      (a) => (a.platform === "facebook" || a.platform === "instagram") && a.accessToken
    );

    let syncWarnings = [];
    if (metaAccounts.length > 0 && (shouldSync || !serverCache.get(`convos_synced:${userId}`))) {
      const syncResult = await syncRealMetaConversations(userId, metaAccounts);
      syncWarnings = syncResult.syncWarnings;
      serverCache.set(`convos_synced:${userId}`, true, 25, [`user:${userId}`]);
    }

    // The API inbox contains only Meta Page and Instagram DMs.
    // WhatsApp coexistence conversations remain in their own integration.
    const conversations = (await getConversations(userId)).filter(
      conversation => ["facebook", "instagram"].includes(String(conversation.platform || "").toLowerCase())
    );

    return NextResponse.json(
      {
        conversations,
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
    console.error("Error fetching conversations:", error);
    return NextResponse.json({ error: "Internal Server Error", conversations: [] }, { status: 500 });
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

    // Optional Rule Tester (explicitly triggered by user clicking "Test Incoming DM")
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
      const externalId = `test_dm_${platform}_${cleanHandle}_${userId}`;

      const incomingMsg = {
        sender: "user",
        text: text.trim(),
        timestamp: nowIso
      };

      const messagesToAppend = [incomingMsg];
      const matchedRule = await matchRule(null, platform, "dm", text.trim(), userId);
      let autoReplyMsg = null;

      if (matchedRule) {
        const template =
          matchedRule.dmReply?.messages?.[0]?.text ||
          `Hi ${participantName.split(" ")[0]}! Thanks for messaging us.`;
        const replyText = template.replace(/\{\{first_name\}\}/gi, participantName.split(" ")[0]);

        autoReplyMsg = {
          sender: "agent",
          text: replyText,
          timestamp: new Date(Date.now() + 500).toISOString(),
          isAutoReply: true,
          ruleName: matchedRule.name
        };
        messagesToAppend.push(autoReplyMsg);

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

      const updated = await upsertConversation({
        userId,
        externalId,
        platform,
        participant: {
          name: participantName.trim() || "Customer",
          username: cleanHandle
        },
        status: "open",
        unreadCount: autoReplyMsg ? 0 : 1,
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

    // Send real agent DM reply via Meta Graph API (when connected) + persist in DB
    const { conversationId, text, externalId, platform = "instagram", recipientId } = body;
    const convExternalId = externalId || conversationId;

    if (!text?.trim() || !convExternalId) {
      return NextResponse.json({ error: "Text and externalId are required" }, { status: 400 });
    }

    let deliveredViaApi = false;
    let apiError = null;

    if (recipientId && !String(convExternalId).startsWith("test_dm_")) {
      try {
        const accounts = await getAccounts(userId);
        const acc = accounts.find((a) => a.platform === platform && a.accessToken);
        if (acc) {
          const targetNode = platform === "instagram" ? acc.igUserId || acc.pageId : acc.pageId;
          if (targetNode) {
            const metaRes = await fetch(
              `https://graph.facebook.com/v20.0/${targetNode}/messages?access_token=${encodeURIComponent(acc.accessToken)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  recipient: { id: recipientId },
                  message: { text: text.trim() },
                  ...(platform === "facebook" ? { messaging_type: "RESPONSE" } : {})
                })
              }
            );
            const metaData = await metaRes.json();
            if (metaData?.message_id) {
              deliveredViaApi = true;
            } else if (metaData?.error?.message) {
              apiError = metaData.error.message;
            }
          }
        }
      } catch (metaErr) {
        apiError = metaErr.message;
      }
    }

    if (!deliveredViaApi) {
      return NextResponse.json({ error: apiError || "Meta could not deliver this message. Check the connected account and conversation." }, { status: 502 });
    }
    const newMessage = {
      sender: "agent",
      text: text.trim(),
      timestamp: new Date().toISOString(),
      deliveredViaApi
    };

    const updated = await upsertConversation({
      externalId: convExternalId,
      userId,
      unreadCount: 0,
      lastMessageAt: newMessage.timestamp,
      messages: [newMessage]
    });

    serverCache.revalidateTag(`user:${userId}`);

    return NextResponse.json({
      success: true,
      conversation: updated,
      message: newMessage,
      deliveredViaApi,
      apiError
    });
  } catch (error) {
    console.error("Error posting message:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const userId = await getAuthUserId(req);
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { externalId, status, notes, assignedTo, tags, unreadCount } = body;
    if (!externalId) {
      return NextResponse.json({ error: "externalId is required" }, { status: 400 });
    }

    const updates = { updatedAt: new Date().toISOString() };
    if (status !== undefined) updates.status = status;
    if (notes !== undefined) updates.notes = notes;
    if (assignedTo !== undefined) updates.assignedTo = assignedTo;
    if (Array.isArray(tags)) updates.tags = tags;
    if (unreadCount !== undefined) updates.unreadCount = unreadCount;

    const client = await clientPromise;
    const db = client.db();
    await db.collection("conversations").updateOne({ userId, externalId }, { $set: updates });

    serverCache.revalidateTag(`user:${userId}`);
    return NextResponse.json({ success: true, updates });
  } catch (error) {
    console.error("PATCH /api/conversations error:", error);
    return NextResponse.json({ error: "Failed to update conversation" }, { status: 500 });
  }
}
