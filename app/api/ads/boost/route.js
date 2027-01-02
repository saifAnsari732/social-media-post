import { NextResponse } from "next/server";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts, upsertAdCampaign } from "@/lib/db";
import { graph } from "@/lib/social/meta.mjs";

export const dynamic = "force-dynamic";

const ALLOWED_OBJECTIVES = new Map([
  ["OUTCOME_ENGAGEMENT", { optimization_goal: "POST_ENGAGEMENT", billing_event: "IMPRESSIONS" }],
  ["OUTCOME_TRAFFIC", { optimization_goal: "LINK_CLICKS", billing_event: "IMPRESSIONS" }],
  ["OUTCOME_AWARENESS", { optimization_goal: "REACH", billing_event: "IMPRESSIONS" }],
]);

export async function POST(req) {
  try {
    const auth = await requireAuth(req, {
      permission: PERMISSIONS.MANAGE_INTEGRATIONS,
      allowSecondaryWorkspace: true,
    });
    if (auth.error) return auth.error;
    if (!auth.organizationId) {
      return NextResponse.json({ error: "Workspace required." }, { status: 403 });
    }
    if (!isTrustedAppOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const body = await req.json();
    const rawAccountId = String(body.accountId || "").trim();
    const accountId = rawAccountId.startsWith("act_") ? rawAccountId : `act_${rawAccountId}`;
    const platform = String(body.platform || "facebook").toLowerCase();
    const postId = String(body.postId || "").trim();
    const postName = String(body.name || "").trim().slice(0, 120);
    const objective = ALLOWED_OBJECTIVES.has(body.objective) ? body.objective : "OUTCOME_ENGAGEMENT";
    const dailyBudgetMajor = Number(body.dailyBudget);
    const durationDays = Math.min(90, Math.max(1, Math.round(Number(body.durationDays || 7))));
    const countries = Array.isArray(body.countries) && body.countries.length > 0
      ? body.countries.map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 10)
      : ["IN"];
    const confirmSpend = body.confirmSpend === true;
    const desiredStatus = body.activateImmediately === true && confirmSpend ? "ACTIVE" : "PAUSED";

    if (!/^act_\d+$/.test(accountId)) {
      return NextResponse.json({ error: "Select a valid Meta Ad Account (act_...)." }, { status: 400 });
    }
    if (!postId) {
      return NextResponse.json({ error: "Post ID is required to boost." }, { status: 400 });
    }
    if (!["facebook", "instagram"].includes(platform)) {
      return NextResponse.json({ error: "Only Facebook and Instagram posts can be boosted via Meta Ads." }, { status: 400 });
    }
    if (!Number.isFinite(dailyBudgetMajor) || dailyBudgetMajor < 100) {
      return NextResponse.json({ error: "Daily budget must be at least 100 in your ad account currency." }, { status: 400 });
    }

    const dbAccounts = await getAdAccounts(auth.userId, auth.organizationId);
    const matched = dbAccounts.find(
      (a) => a.accountId === accountId || a.id === accountId || a.accountId === rawAccountId
    );
    if (!matched?.accessToken) {
      return NextResponse.json({ error: "Meta Ad Account is not connected in this workspace." }, { status: 403 });
    }

    const accessToken = matched.accessToken;
    const goalConfig = ALLOWED_OBJECTIVES.get(objective);
    const now = new Date();
    const endTime = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const campaignLabel = postName || `Boost ${platform === "instagram" ? "Instagram" : "Facebook"} Post (${postId.slice(-8)})`;

    // 1. Create Meta Campaign
    const campaign = await graph(`${accountId}/campaigns`, {
      method: "POST",
      token: accessToken,
      body: {
        name: campaignLabel,
        objective,
        status: desiredStatus,
        special_ad_categories: [],
      },
    });
    if (!campaign?.id) {
      return NextResponse.json({ error: "Meta did not return a campaign ID." }, { status: 502 });
    }

    // 2. Create Meta Ad Set
    const adSet = await graph(`${accountId}/adsets`, {
      method: "POST",
      token: accessToken,
      body: {
        name: `${campaignLabel} — Ad Set`,
        campaign_id: campaign.id,
        daily_budget: Math.round(dailyBudgetMajor * 100),
        billing_event: goalConfig.billing_event,
        optimization_goal: goalConfig.optimization_goal,
        bid_strategy: "LOWEST_COST_WITHOUT_CAP",
        start_time: now.toISOString(),
        end_time: endTime.toISOString(),
        targeting: {
          geo_locations: { countries },
        },
        status: desiredStatus,
      },
    });

    // 3. Create Ad Creative from existing FB/IG post
    const creativeBody = platform === "instagram"
      ? {
          name: `${campaignLabel} — Creative`,
          source_instagram_media_id: postId,
        }
      : {
          name: `${campaignLabel} — Creative`,
          object_story_id: postId,
        };

    const creative = await graph(`${accountId}/adcreatives`, {
      method: "POST",
      token: accessToken,
      body: creativeBody,
    });

    // 4. Create Ad
    const ad = await graph(`${accountId}/ads`, {
      method: "POST",
      token: accessToken,
      body: {
        name: `${campaignLabel} — Ad`,
        adset_id: adSet.id,
        creative: { creative_id: creative.id },
        status: desiredStatus,
      },
    });

    // 5. Persist in workspace DB
    await upsertAdCampaign({
      id: campaign.id,
      name: campaignLabel,
      platform,
      objective,
      status: desiredStatus,
      dailyBudget: dailyBudgetMajor,
      durationDays,
      accountId,
      organizationId: auth.organizationId,
      userId: auth.userId,
      isMetaLive: true,
      boostSource: {
        platform,
        postId,
        adSetId: adSet?.id || null,
        creativeId: creative?.id || null,
        adId: ad?.id || null,
        countries,
        createdAt: now.toISOString(),
      },
    });

    return NextResponse.json({
      success: true,
      campaignId: campaign.id,
      adSetId: adSet?.id || null,
      creativeId: creative?.id || null,
      adId: ad?.id || null,
      status: desiredStatus,
      platform,
      accountId,
    });
  } catch (err) {
    const message = err?.message || "Failed to boost post via Meta Marketing API.";
    console.error("[Ads Boost POST]", message);
    return NextResponse.json(
      {
        success: false,
        error: message,
        hint: "Ensure your Meta Ad Account is connected and ads_management + Marketing API Access Tier are approved.",
      },
      { status: err?.status && err.status >= 400 && err.status < 600 ? err.status : 502 }
    );
  }
}
