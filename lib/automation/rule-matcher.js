import { organizationScope } from "../security/organizationScope.mjs";
import clientPromise from "../mongodb";

export function evaluateRuleMatch(rule, text = "") {
  if (!rule || rule.status !== "active") return false;
  const trigger = rule.trigger || {};
  const keywords = Array.isArray(trigger.keywords)
    ? trigger.keywords.map((k) => String(k || "").trim()).filter(Boolean)
    : [];

  // If no keywords configured (any_message / any_comment), match every message
  if (keywords.length === 0) return true;

  const rawText = String(text || "");
  const lowerText = rawText.toLowerCase();
  const matchType = trigger.keywordMatchType || "any";

  if (matchType === "all") {
    return keywords.every((kw) =>
      trigger.caseSensitive ? rawText.includes(kw) : lowerText.includes(kw.toLowerCase())
    );
  }
  if (matchType === "exact") {
    return keywords.some((kw) =>
      trigger.caseSensitive ? rawText.trim() === kw : lowerText.trim() === kw.toLowerCase()
    );
  }
  // Default: "any"
  return keywords.some((kw) =>
    trigger.caseSensitive ? rawText.includes(kw) : lowerText.includes(kw.toLowerCase())
  );
}

export async function matchRule(accountId, platform, type, text, userId = null, organizationId = null) {
  // Fail closed without a tenant owner to prevent cross-tenant rule leakage.
  if (!userId) return null;

  const client = await clientPromise;
  const db = client.db("postfly");

  try {
    const tenantScope = organizationId
      ? await organizationScope(db, userId, organizationId)
      : { organizationId: null, $or: [{ userId }, { user: userId }] };

    if (tenantScope.$or) tenantScope.$or.push({ user: userId, organizationId: { $exists: false } });
    const accountIds = Array.isArray(accountId)
      ? accountId.filter(Boolean).map(String)
      : accountId
        ? [String(accountId)]
        : [];
    const accountScope = accountIds.length
      ? { $or: [{ account: { $in: accountIds } }, { account: "all" }, { account: "" }, { account: { $exists: false } }] }
      : {};

    const filter = {
      status: "active",
      $and: [
        tenantScope,
        { $or: [{ type }, { type: "both" }] },
        { $or: [{ platform }, { platform: "both" }, { platform: "all" }] },
        ...(accountIds.length ? [accountScope] : [])
      ]
    };

    const rules = await db.collection("rules").find(filter).toArray();
    if (!rules || rules.length === 0) return null;

    const matchedRules = rules.filter((rule) => evaluateRuleMatch(rule, text));
    if (matchedRules.length === 0) return null;

    // Prefer account-specific rules and explicit keyword rules over catch-alls.
    const accountIdSet = new Set(accountIds);
    matchedRules.sort((a, b) => {
      const aExactAcc = accountIdSet.has(String(a.account || "")) ? 1 : 0;
      const bExactAcc = accountIdSet.has(String(b.account || "")) ? 1 : 0;
      if (bExactAcc !== aExactAcc) return bExactAcc - aExactAcc;
      const aLen = a.trigger?.keywords?.length || 0;
      const bLen = b.trigger?.keywords?.length || 0;
      return bLen - aLen;
    });

    return matchedRules[0];
  } catch (error) {
    console.error("Error matching rule:", error?.message);
    return null;
  }
}
