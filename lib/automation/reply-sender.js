import { getAccountById } from "../db";
import { resolveWorkspaceAI } from "../ai/workspace";
import { generateWithProvider } from "../ai/providers.mjs";
import { workspaceAccess } from "../billing/accessPolicy.mjs";
import clientPromise from "@/lib/mongodb";
import { version } from "../social/meta.mjs";

export async function sendReply(rule, recipientId, originalMessage, platform, eventType = "dm", targetAccount = null) {
  try {
    const db = (await clientPromise).db("postfly");
    const ruleOwner = rule.userId || rule.user || null;

    // Always prefer the exact originating account from the webhook when supplied.
    let account = targetAccount;
    if (!account && rule.account && rule.account !== "all") {
      account = await getAccountById(rule.account, { organizationId: rule.organizationId || null, userId: ruleOwner });
    }
    if (!account) throw new Error("Originating account not found");

    const organizationId = account.organizationId || null;
    if (rule.organizationId && rule.organizationId !== organizationId) return false;
    if (!rule.organizationId) {
      if (!ruleOwner || ruleOwner !== account.userId) return false;
      const creator = await db.collection("users").findOne({ userId: ruleOwner }, { projection: { organizationId: 1 } });
      const primary = creator?.organizationId || `org_${ruleOwner.replace(/^usr_/, "")}`;
      if (!creator || (organizationId && primary !== organizationId)) return false;
    }
    const org = organizationId ? await db.collection("organizations").findOne({ organizationId, status: /^active$/i }) : null;
    const ownerId = organizationId ? org?.ownerUserId : ruleOwner;
    const owner = ownerId && await db.collection("users").findOne({ userId: ownerId });
    if (!owner || /^(blocked|disabled|suspended|deleted)$/i.test(owner.status || "") || !workspaceAccess(owner).allowed)
      return false;

    let personalizedMessage;
    if (rule.dmReply?.useAI) {
      if (!organizationId || !rule.dmReply.systemPrompt) return false;
      const settings = await resolveWorkspaceAI(db, organizationId, "automation");
      const result = await generateWithProvider({
        ...settings,
        prompt: JSON.stringify({ instruction: rule.dmReply.systemPrompt,
          incomingMessage: String(originalMessage).slice(0, 8000), output: "Return only the reply text." }),
        signal: AbortSignal.timeout(15000)
      });
      personalizedMessage = result.text?.trim();
      if (!personalizedMessage) return false;
    } else {
      const messageTemplate = rule.dmReply?.messages?.[0]?.text || "Hello!";
      personalizedMessage = messageTemplate.replace(/\{\{first_name\}\}/gi, "there");
    }

    let success = false;
    const graphVersion = version();
    const authHeaders = {
      Authorization: `Bearer ${account.accessToken}`,
      "Content-Type": "application/json"
    };

    if (platform === "instagram") {
      if (eventType === "comment") {
        const res = await fetch(`https://graph.facebook.com/${graphVersion}/${recipientId}/replies`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ message: personalizedMessage }),
          signal: AbortSignal.timeout(15000)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.id) success = true;
        else console.error("IG Comment Reply Error:", data?.error?.code || res.status);
      } else {
        // For Facebook Login Page tokens, Instagram DMs must be sent via the linked Facebook Page node.
        const nodeId = account.linkedPageId || account.pageId || account.igUserId || account.providerAccountId;
        const res = await fetch(`https://graph.facebook.com/${graphVersion}/${nodeId}/messages`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            recipient: { id: recipientId },
            message: { text: personalizedMessage }
          }),
          signal: AbortSignal.timeout(15000)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.message_id) success = true;
        else console.error("IG DM Error:", data?.error?.code || res.status);
      }
    } else if (platform === "facebook") {
      if (eventType === "comment") {
        const res = await fetch(`https://graph.facebook.com/${graphVersion}/${recipientId}/comments`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ message: personalizedMessage }),
          signal: AbortSignal.timeout(15000)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.id) success = true;
        else console.error("FB Comment Reply Error:", data?.error?.code || res.status);
      } else {
        const nodeId = account.pageId || account.providerAccountId;
        const res = await fetch(`https://graph.facebook.com/${graphVersion}/${nodeId}/messages`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            recipient: { id: recipientId },
            message: { text: personalizedMessage },
            messaging_type: "RESPONSE"
          }),
          signal: AbortSignal.timeout(15000)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.message_id) success = true;
        else console.error("FB DM Error:", data?.error?.code || res.status);
      }
    }

    // Atomic stats increment prevents lost counts under concurrent webhooks.
    await db.collection("rules").updateOne(
      { _id: rule._id },
      {
        $inc: {
          "stats.totalTriggered": 1,
          ...(success ? { "stats.totalRepliesSent": 1 } : { "stats.totalFailed": 1 })
        },
        ...(success ? { $set: { "stats.lastTriggeredAt": new Date().toISOString() } } : {})
      }
    );

    return success;
  } catch (error) {
    console.error("Automation reply failed");
    return false;
  }
}
