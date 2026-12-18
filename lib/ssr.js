import { analyticsSummary } from "./analyticsSummary.mjs";
import { cookies } from "next/headers";
import { getAccounts, getPosts, getRules, getConversations, getUserById, getUserBillingHistory } from "@/lib/db";
import { isActiveSocialPlatform } from "@/lib/socialPlatforms.mjs";
import { SESSION_COOKIE_NAME, validateSessionFromCookie } from "@/lib/security/session";

export async function getServerUserId() {
  try {
    const cookieStore = cookies();
    const cookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const auth = cookie && await validateSessionFromCookie(cookie);
    if (!auth || (auth.mfaEnabled && !auth.mfaVerified) || auth.organizationId !== auth.user.organizationId) return null;
    return auth.userId;
  } catch {
    return null;
  }
}

export async function getSsrAccounts(userId) {
  if (!userId) return [];
  try {
    const dbAccounts = await getAccounts(userId);
    return JSON.parse(
      JSON.stringify(
        dbAccounts.filter(account=>isActiveSocialPlatform(account.platform)).map((a) => {
          let followers = a.followers || null;
          let followersFormatted = a.followersFormatted || null;
          if (!followersFormatted && a.followersCount !== undefined) {
            followers = a.followersCount;
            followersFormatted = a.followersCount > 1000 ? `${(a.followersCount / 1000).toFixed(1)}K` : `${a.followersCount}`;
          }
          const channelName =
            a.accountName ||
            a.name ||
            a.username ||
            a.raw?.name ||
            a.raw?.page?.name ||
            a.raw?.snippet?.title ||
            (a.platform ? `${a.platform.charAt(0).toUpperCase() + a.platform.slice(1)} Channel` : "Social Channel");
          const rawHandle =
            a.handle ||
            a.username ||
            (channelName ? channelName.toLowerCase().replace(/\s+/g, "") : a.platform);
          const formattedHandle = rawHandle?.startsWith("@") ? rawHandle : `@${rawHandle}`;
          return {
            _id: a._id?.toString?.() || a._id,
            platform: a.platform,
            name: channelName,
            accountName: channelName,
            username: rawHandle?.replace(/^@/, "") || "",
            handle: formattedHandle,
            category: a.category || (a.platform === "facebook" ? "Business & Brand Page" : a.platform === "instagram" ? "Business / Creator Profile" : "Social Profile"),
            avatar: a.avatar || a.picture || null,
            biography: a.biography || null,
            website: a.website || null,
            pageId: a.pageId || a.providerAccountId || null,
            isVerified: a.isVerified ?? null,
            location: a.location || null,
            operatingHours: a.operatingHours || null,
            followers,
            followersFormatted,
            connectedAt: a.connectedAt || null
          };
        })
      )
    );
  } catch (err) {
    console.error("[SSR] getSsrAccounts error:", err);
    return [];
  }
}

export async function getSsrPosts(userId) {
  if (!userId) return [];
  try {
    const [posts, accounts] = await Promise.all([getPosts(userId), getAccounts(userId)]);
    const accountMap = {};
    accounts.forEach((acc) => {
      const idStr = acc._id ? acc._id.toString() : "";
      const pId = acc.providerAccountId || "";
      const nameKey = (acc.name || "").toLowerCase().trim();
      const platKey = (acc.platform || "").toLowerCase().trim();
      const details = { id: idStr, name: acc.name || acc.platform || "Social Channel", platform: acc.platform || "general" };
      if (idStr) accountMap[idStr] = details;
      if (pId) accountMap[pId] = details;
      if (nameKey) accountMap[nameKey] = details;
      if (platKey && !accountMap[platKey]) accountMap[platKey] = details;
    });

    const enrichedPosts = posts.map((post) => {
      let channelDetails = (post.accountIds || []).map((id) => {
        const idStr = String(id).trim();
        const base = accountMap[idStr] || accounts.find((a) => a._id?.toString() === idStr || a.platform?.toLowerCase() === idStr.toLowerCase());
        const res = post.results ? (post.results[idStr] || (base?._id && post.results[base._id.toString()])) : null;
        return {
          id: idStr,
          name: base?.name || base?.platform || "Social Channel",
          platform: base?.platform || "general",
          success: res ? Boolean(res.success) : post.status === "Published",
          error: res?.error || null,
          postId: res?.id || res?.data?.id || null
        };
      }).filter(Boolean);

      if (post.results) {
        Object.entries(post.results).forEach(([accId, res]) => {
          if (!channelDetails.some((ch) => ch.id === accId)) {
            const base = accountMap[accId] || accounts.find((a) => a._id?.toString() === accId);
            channelDetails.push({
              id: accId,
              name: base?.name || base?.platform || "Social Channel",
              platform: base?.platform || "general",
              success: Boolean(res?.success),
              error: res?.error || null,
              postId: res?.id || res?.data?.id || null
            });
          }
        });
      }

      if (channelDetails.length === 0 && accounts.length > 0) {
        channelDetails = accounts.slice(0, 2).map((a) => ({
          name: a.name || a.platform,
          platform: a.platform,
          success: post.status === "Published",
          error: null
        }));
      }

      const totalChannels = channelDetails.length;
      const successCount = channelDetails.filter((ch) => ch.success).length;
      const failedCount = channelDetails.filter((ch) => ch.success === false).length;

      return {
        ...post,
        _id: post._id?.toString?.() || post._id,
        channelDetails,
        summary: {
          total: totalChannels,
          success: successCount,
          failed: failedCount,
          isPartial: successCount > 0 && failedCount > 0,
          isTotalFailure: totalChannels > 0 && successCount === 0
        }
      };
    });

    return JSON.parse(JSON.stringify(enrichedPosts));
  } catch (err) {
    console.error("[SSR] getSsrPosts error:", err);
    return [];
  }
}

export async function getSsrAnalytics(userId) {
  if (!userId) return null;
  try { const [accounts,posts,rules]=await Promise.all([getAccounts(userId),getPosts(userId),getRules(userId)]);
    return JSON.parse(JSON.stringify(analyticsSummary(accounts,posts,rules)));
  } catch { return null; }
}

export async function getSsrBilling(userId) {
  if (!userId) return null;
  try {
    const [user, billingHistory] = await Promise.all([getUserById(userId), getUserBillingHistory(userId)]);
    const history = billingHistory || [];
    const hasPaidHistory = history.some((b) => ["paid", "captured"].includes((b.status || "").toLowerCase()));
    const userPlanLower = (user?.plan || "").toLowerCase();
    const isPaidPlanName =
      (userPlanLower.includes("starter") || userPlanLower.includes("growth") || userPlanLower.includes("pro") || userPlanLower.includes("unlimited")) &&
      !userPlanLower.includes("trial");
    const isPaid = hasPaidHistory || isPaidPlanName;
    const activePlan = isPaid ? (user?.plan || "Active Paid Plan") : "5-Day Trial";

    return JSON.parse(
      JSON.stringify({
        currentPlan: activePlan,
        isPaid,
        history
      })
    );
  } catch (err) {
    console.error("[SSR] getSsrBilling error:", err);
    return null;
  }
}
