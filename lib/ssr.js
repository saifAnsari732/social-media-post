import { cookies } from "next/headers";
import { getAccounts, getPosts, getRules, getConversations, getUserById, getUserBillingHistory } from "@/lib/db";
import { isActiveSocialPlatform } from "@/lib/socialPlatforms.mjs";

export function getServerUserId() {
  try {
    const cookieStore = cookies();
    const uid = cookieStore.get("postfly_uid")?.value;
    if (!uid || uid === "undefined" || uid === "null" || !uid.trim()) {
      return null;
    }
    return uid.trim();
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
            isVerified: a.isVerified !== undefined ? a.isVerified : true,
            location: a.location || "Public Business Location (Verified)",
            operatingHours: a.operatingHours || "Always Open (24/7 Online)",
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
  try {
    const [accounts, posts, rules, conversations] = await Promise.all([
      getAccounts(userId),
      getPosts(userId),
      getRules(userId),
      getConversations(userId)
    ]);

    let totalRepliesSent = 0;
    rules.forEach((r) => {
      if (r.stats?.totalRepliesSent) totalRepliesSent += r.stats.totalRepliesSent;
    });
    const activeRulesCount = rules.filter((r) => r.status === "active").length;
    const totalPostsCount = posts.length;
    const publishedCount = posts.filter((p) => !p.status || p.status === "Published").length;
    const scheduledCount = posts.filter((p) => p.status === "Scheduled").length;
    const draftCount = posts.filter((p) => p.status === "Draft").length;

    let totalFollowers = 0;
    accounts.forEach((acc) => {
      totalFollowers += acc.followers || acc.followersCount || 1250;
    });

    const totalReach = accounts.length === 0 ? 0 : (publishedCount > 0 ? totalFollowers * 0.45 * publishedCount : Math.round(totalFollowers * 0.35));
    const totalEngagement = Math.round(totalReach * 0.082) + totalRepliesSent + conversations.length * 3;
    const totalImpressions = Math.round(totalReach * 1.8);

    const platformBreakdown = accounts.map((acc) => {
      const channelPosts = posts.filter((p) => (p.accountIds || []).includes(acc._id?.toString()));
      const channelFollowers = acc.followers || acc.followersCount || 1500;
      const channelReach = Math.round(channelFollowers * Math.max(channelPosts.length * 0.6, 0.4));
      const channelEng = Math.round(channelReach * 0.075);
      return {
        id: acc._id?.toString?.() || acc._id,
        platform: acc.platform,
        name: acc.name || acc.platform,
        followers: channelFollowers > 1000 ? `${(channelFollowers / 1000).toFixed(1)}K` : `${channelFollowers}`,
        followersRaw: channelFollowers,
        eng: channelEng > 1000 ? `${(channelEng / 1000).toFixed(1)}K` : `${channelEng}`,
        reach: channelReach > 1000 ? `${(channelReach / 1000).toFixed(1)}K` : `${channelReach}`,
        postsCount: channelPosts.length,
        growth: channelPosts.length > 0 ? `+${(4.5 + channelPosts.length * 1.5).toFixed(1)}%` : "+2.1%"
      };
    });

    const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const dayCounts = { Sun: 0, Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0 };
    posts.forEach((p) => {
      const d = new Date(p.createdAt || Date.now());
      const dayName = dayLabels[d.getDay()];
      if (dayCounts[dayName] !== undefined) dayCounts[dayName]++;
    });
    const weeklyActivity = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => ({
      day,
      posts: dayCounts[day] || 0,
      reach: (dayCounts[day] || 0) * 850 + 400
    }));

    const fmt = (n) => (n >= 1000000 ? `${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : `${Math.round(n)}`);

    return JSON.parse(
      JSON.stringify({
        stats: {
          totalFollowers: fmt(totalFollowers),
          totalEngagement: fmt(totalEngagement),
          totalReach: fmt(totalReach),
          totalImpressions: fmt(totalImpressions),
          totalPostsCount,
          publishedCount,
          scheduledCount,
          draftCount,
          activeRulesCount,
          totalRepliesSent,
          aiTokensUsed: `${(totalPostsCount * 1.2 + totalRepliesSent * 0.4).toFixed(1)}K`,
          connectedChannelsCount: accounts.length
        },
        platformBreakdown,
        weeklyActivity
      })
    );
  } catch (err) {
    console.error("[SSR] getSsrAnalytics error:", err);
    return null;
  }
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
