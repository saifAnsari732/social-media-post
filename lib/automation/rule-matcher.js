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

export async function matchRule(accountId, platform, type, text, userId = null) {
  const client = await clientPromise;
  const db = client.db();

  try {
    const scopeClauses = [];
    if (accountId) {
      scopeClauses.push({ account: accountId });
      scopeClauses.push({ account: "all" });
      scopeClauses.push({ account: "" });
    }
    if (userId) {
      scopeClauses.push({ userId });
    }

    const filter = {
      status: "active",
      $and: [
        { $or: [{ type }, { type: "both" }] },
        { $or: [{ platform }, { platform: "both" }, { platform: "all" }] }
      ]
    };

    if (scopeClauses.length > 0) {
      filter.$and.push({ $or: scopeClauses });
    }

    const rules = await db.collection("rules").find(filter).toArray();
    if (!rules || rules.length === 0) return null;

    // Prefer tenant-scoped rules when userId is provided
    const scopedRules = userId
      ? rules.filter((r) => !r.userId || r.userId === userId)
      : rules;

    const matchedRules = scopedRules.filter((rule) => evaluateRuleMatch(rule, text));
    if (matchedRules.length === 0) return null;

    // Prioritize rules with explicit keywords over catch-all rules
    matchedRules.sort((a, b) => {
      const aLen = a.trigger?.keywords?.length || 0;
      const bLen = b.trigger?.keywords?.length || 0;
      return bLen - aLen;
    });

    return matchedRules[0];
  } catch (error) {
    console.error("Error matching rule:", error);
    return null;
  }
}
