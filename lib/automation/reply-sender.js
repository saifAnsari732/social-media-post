import { getAccountById } from "../db";
import { decryptSecret } from "../security/crypto";
import { GoogleGenAI } from "@google/genai";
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

    // Enforce tenant ownership so a rule can never reply using another tenant's account.
    if (ruleOwner && account.userId && account.userId !== ruleOwner) {
      if (!rule.organizationId || !account.organizationId || account.organizationId !== rule.organizationId) {
        throw new Error("Cross-tenant account mismatch blocked for automation reply.");
      }
    }

    let personalizedMessage = "Hello!";

    if (rule.dmReply?.useAI && rule.dmReply?.systemPrompt) {
      try {
        const settings = await db.collection("settings").findOne({ userId: account.userId });
        const apiKeyToUse = (settings?.geminiApiKey ? decryptSecret(settings.geminiApiKey) : null) || process.env.GEMINI_API_KEY;
        const ai = new GoogleGenAI({ apiKey: apiKeyToUse });

        let replyText = null;
        for (const m of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
          try {
            const response = await ai.models.generateContent({
              model: m,
              contents: `System Instructions: ${rule.dmReply.systemPrompt}\n\nUser Message: "${originalMessage}"\n\nGenerate a reply:`
            });
            if (response && response.text) {
              replyText = response.text;
              break;
            }
          } catch (mErr) {
            console.warn(`DM reply model ${m} failed:`, mErr.message);
          }
        }
        personalizedMessage = replyText || "Hello!";
      } catch (aiError) {
        console.error("Gemini AI Error:", aiError?.message);
        personalizedMessage = "Hello, we received your message and will follow up shortly!";
      }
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
    console.error("Error sending reply:", error?.message);
    return false;
  }
}
