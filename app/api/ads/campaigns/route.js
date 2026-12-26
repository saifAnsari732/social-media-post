import { isTrustedAppOrigin } from "@/lib/security/origin";
import { NextResponse } from "next/server";
import { getAdAccounts, getAdCampaigns, upsertAdCampaign, removeAdCampaign, getUserById } from "@/lib/db";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { graph, graphList } from "@/lib/social/meta.mjs";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!auth.organizationId) return NextResponse.json({error:"Workspace required."},{status:403});
    const { searchParams } = new URL(req.url);
    const accountId = searchParams.get("accountId");
    const userId = auth.userId;

    if (!accountId) {
      return NextResponse.json({ success: true, campaigns: [] });
    }

    const cleanAccountId = accountId.trim();
    const formattedAccountId = cleanAccountId.startsWith("act_") ? cleanAccountId : `act_${cleanAccountId}`;
    if (!/^act_\d+$/.test(formattedAccountId)) {
      return NextResponse.json({error:"Invalid Meta ad account."},{status:400});
    }

    let liveMetaCampaigns = [];
    let accessToken = null;

    // 1. Check if we have an access token for this ad account in DB
    try {
      const dbAccounts = await getAdAccounts(userId, auth.organizationId);
      const matchedAccount = dbAccounts.find(
        (a) => a.accountId === formattedAccountId || a.id === formattedAccountId || a.accountId === cleanAccountId
      );
      if (matchedAccount?.accessToken) {
        accessToken = matchedAccount.accessToken;
      }
    } catch (dbErr) {
      console.error("[Ads Campaigns GET] DB account lookup error:", dbErr);
    }
    if (!accessToken) return NextResponse.json({error:"Meta ad account is not connected."},{status:403});

    // 2. Fetch live campaigns from Meta Graph API if access token exists
    if (accessToken) {
      try {
        const discovery = await graphList(`${formattedAccountId}/campaigns`, accessToken, {
          fields:"id,name,objective,status,daily_budget,lifetime_budget,created_time,insights{spend,impressions,clicks,ctr,purchase_roas,actions}", limit:50
        });
        if (discovery.after) throw new Error("Meta campaign discovery exceeded the page limit.");
        const metaData = {data:discovery.items};
        if (metaData.data && Array.isArray(metaData.data)) {
          liveMetaCampaigns = metaData.data.map((c) => {
            const insights = c.insights?.data?.[0] || {};
            const actions = insights.actions || [];
            const purchaseObj = actions.find((a) => a.action_type === "purchase" || a.action_type === "omni_purchase");
            const purchases = purchaseObj ? Number(purchaseObj.value) : null;
            const roasArr = insights.purchase_roas || [];
            const roasVal = roasArr[0]?.value ? Number(roasArr[0].value).toFixed(1)+"x" : null;

            return {
              id: c.id,
              name: c.name,
              platform: null,
              objective: c.objective || null,
              status: c.status || null,
              dailyBudget: c.daily_budget ? Number(c.daily_budget) / 100 : null,
              spent: insights.spend != null ? Number(insights.spend) : null,
              impressions: insights.impressions != null ? Number(insights.impressions) : null,
              clicks: insights.clicks != null ? Number(insights.clicks) : null,
              ctr: insights.ctr != null ? Number(insights.ctr).toFixed(2)+"%" : null,
              purchases,
              roas: roasVal,
              isMetaLive: true
            };
          });
        }
      } catch (metaErr) {
        console.warn("[Ads Campaigns GET] Meta Graph API fetch failed", metaErr.name);
        return NextResponse.json({error:"Meta campaign sync failed. Check account permissions."},{status:502});
      }
    }

    // Persist verified provider IDs so subsequent edits can resolve the same workspace resource.
    await Promise.all(liveMetaCampaigns.map(c => upsertAdCampaign({ ...c,
      accountId: formattedAccountId, organizationId: auth.organizationId, userId
    })));
    // Only provider-returned campaigns are shown as live.
    const dbCampaigns = [];

    // Filter out any mock/seeded campaign IDs (e.g. starting with cmp_act_ or cmp_live_)
    const validDbCampaigns = (dbCampaigns || []).filter(
      (c) =>
        c.id &&
        !c.id.startsWith("cmp_act_") &&
        !c.id.startsWith("cmp_live_") &&
        !c.name.includes("Official Viral Reels & Video Catalog") &&
        !c.name.includes("High-Converting Retargeting & Add-To-Cart")
    );

    // Merge Meta Live + DB campaigns deduplicating by ID
    const seenIds = new Set();
    const mergedCampaigns = [];

    for (const c of [...liveMetaCampaigns, ...validDbCampaigns]) {
      const id = c.id || c._id;
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        mergedCampaigns.push({
          ...c,
          id
        });
      }
    }

    return NextResponse.json({
      success: true,
      accountId: formattedAccountId,
      campaigns: mergedCampaigns,
      isReal: true
    });
  } catch (err) {
    console.error("[Ads Campaigns GET] Error:", err);
    return NextResponse.json({ success: false, error: err.message, campaigns: [] }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!isTrustedAppOrigin(req)) {
      return NextResponse.json({error:"Invalid request origin."},{status:403});
    }
    const userId = auth.userId;
    const body = await req.json();
    const { accountId, name, objective, specialAdCategories, platform = "instagram" } = body;

    if (typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ success: false, error: "Campaign name is required" }, { status: 400 });
    }

    const cleanAccountId = typeof accountId === "string" ? accountId.trim() : "";
    const formattedAccountId = cleanAccountId.startsWith("act_") ? cleanAccountId : `act_${cleanAccountId}`;
    if (!/^act_\d+$/.test(formattedAccountId)) {
      return NextResponse.json({error:"Select a connected Meta ad account."},{status:400});
    }
    const accounts = await getAdAccounts(userId, auth.organizationId);
    const account = accounts.find(item => item.accountId === formattedAccountId && item.accessToken);
    if (!account) return NextResponse.json({error:"Meta ad account is not connected."},{status:403});
    const objectives = {
      "Awareness":"OUTCOME_AWARENESS", "Traffic":"OUTCOME_TRAFFIC",
      "Engagement":"OUTCOME_ENGAGEMENT", "Leads":"OUTCOME_LEADS",
      "App promotion":"OUTCOME_APP_PROMOTION", "Sales":"OUTCOME_SALES",
      "Conversions (Sales)":"OUTCOME_SALES"
    };
    const metaObjective = objectives[objective] || (Object.values(objectives).includes(objective) ? objective : null);
    if (!metaObjective) return NextResponse.json({error:"Select a supported Meta campaign objective."},{status:400});
    const categories = ["NONE","CREDIT","EMPLOYMENT","HOUSING","ISSUES_ELECTIONS_POLITICS","FINANCIAL_PRODUCTS_SERVICES"];
    if (!Array.isArray(specialAdCategories) || !specialAdCategories.length ||
        !specialAdCategories.every(category => categories.includes(category)) ||
        (specialAdCategories.includes("NONE") && specialAdCategories.length > 1)) {
      return NextResponse.json({error:"Select the applicable Meta special ad categories, or NONE."},{status:400});
    }
    const result = await graph(`${formattedAccountId}/campaigns`, account.accessToken, {
      method:"POST",
      params:{name:name.trim(),objective:metaObjective,status:"PAUSED",special_ad_categories:JSON.stringify(specialAdCategories)}
    });
    if (!result.id) throw new Error("Meta did not return a campaign ID.");
    const newId = result.id;

    const newCampaign = {
      id: newId,
      accountId: formattedAccountId,
      adAccountId: formattedAccountId,
      name: name.trim(),
      platform: platform || "instagram",
      objective: objective || "Conversions (Sales)",
      status: "PAUSED",
      dailyBudget: null,
      spent: null,
      impressions: null,
      clicks: null,
      ctr: null,
      purchases: null,
      roas: null,
      userId: userId || "current_user",
      organizationId: auth.organizationId,
      createdAt: new Date().toISOString()
    };

    await upsertAdCampaign(newCampaign);

    return NextResponse.json({
      success: true,
      campaign: newCampaign,
      message: `Campaign "${newCampaign.name}" created successfully!`
    });
  } catch (err) {
    console.error("[Ads Campaigns POST] Meta creation failed", err.name);
    return NextResponse.json({ success: false, error:"Meta campaign creation failed. Check account permissions and campaign requirements." }, { status: 502 });
  }
}

export async function PUT(req) {
  return handleUpdate(req);
}

export async function PATCH(req) {
  return handleUpdate(req);
}

async function handleUpdate(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!isTrustedAppOrigin(req)) return NextResponse.json({error:"Invalid request origin."},{status:403});
    const userId = auth.userId;
    const body = await req.json();
    const targetId = body.id || body.campaignId;
    const { status, dailyBudget, name, objective, platform, accountId } = body;

    if (!targetId) {
      return NextResponse.json({ success: false, error: "Campaign ID is required" }, { status: 400 });
    }

    const existingList = await getAdCampaigns(accountId, userId, auth.organizationId);
    const existing = existingList.find((c) => c.id === targetId || c._id === targetId);
    if (!existing) return NextResponse.json({error:"Campaign not found."},{status:404});
    if (/^\d+$/.test(String(targetId))) {
      if (!isTrustedAppOrigin(req)) return NextResponse.json({error:"Invalid request origin."},{status:403});
      const accounts = await getAdAccounts(userId, auth.organizationId);
      const account = accounts.find(item => item.accountId === existing.accountId);
      if (!account?.accessToken) return NextResponse.json({error:"Reconnect the Meta ad account."},{status:403});
      if (dailyBudget !== undefined || objective || platform || accountId) {
        return NextResponse.json({error:"Only name and status can be changed for a live campaign here."},{status:400});
      }
      if (status && !["ACTIVE","PAUSED"].includes(status)) return NextResponse.json({error:"Invalid campaign status."},{status:400});
      await graph(String(targetId),account.accessToken,{
        method:"POST", params:{ ...(name ? {name:name.trim()} : {}), ...(status ? {status} : {}) }
      });
    }

    const updated = {
      ...(existing || { id: targetId }),
      id: targetId,
      userId: userId || "current_user"
    };

    if (status) updated.status = status;
    if (dailyBudget !== undefined) updated.dailyBudget = Number(dailyBudget);
    if (name) updated.name = name.trim();
    if (objective) updated.objective = objective.trim();
    if (platform) updated.platform = platform;
    if (accountId) {
      updated.accountId = accountId;
      updated.adAccountId = accountId;
    }

    await upsertAdCampaign(updated);

    return NextResponse.json({
      success: true,
      campaign: updated
    });
  } catch (err) {
    console.error("[Ads Campaigns UPDATE] Error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.DELETE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!isTrustedAppOrigin(req)) return NextResponse.json({error:"Invalid request origin."},{status:403});
    const userId = auth.userId;
    const body = await req.json();
    const targetId = body.id || body.campaignId;

    if (!targetId) {
      return NextResponse.json({ success: false, error: "Campaign ID is required" }, { status: 400 });
    }

    const campaigns = await getAdCampaigns(null,userId,auth.organizationId);
    const existing = campaigns.find(campaign => campaign.id === targetId);
    if (!existing) return NextResponse.json({error:"Campaign not found."},{status:404});
    if (/^\d+$/.test(String(targetId))) {
      if (!isTrustedAppOrigin(req)) return NextResponse.json({error:"Invalid request origin."},{status:403});
      const accounts = await getAdAccounts(userId,auth.organizationId);
      const account = accounts.find(item => item.accountId === existing.accountId);
      if (!account?.accessToken) return NextResponse.json({error:"Reconnect the Meta ad account."},{status:403});
      await graph(String(targetId),account.accessToken,{method:"DELETE"});
    }
    await removeAdCampaign(targetId, userId,auth.organizationId);

    return NextResponse.json({
      success: true,
      message: "Campaign deleted successfully."
    });
  } catch (err) {
    console.error("[Ads Campaigns DELETE] Error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
