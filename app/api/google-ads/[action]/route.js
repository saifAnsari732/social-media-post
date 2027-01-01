import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { createOAuthState,consumeOAuthState } from "@/lib/security/socialIntegration";
import { encryptSecret } from "@/lib/security/crypto";
import {
  adsRequest,
  businessProfileLocationLinkMutation,
  googleAdsClient,
  googleAdsToken,
  googleAdsScope,
  pausedSearchCampaign,
  leadFormAsset
} from "@/lib/googleAds.mjs";
import { getTenantGmbAccounts, recordGmbAuditLog, refreshGoogleAccountToken } from "@/lib/gmbSync.mjs";
import { authorizedBusinessCall } from "@/lib/googleBusiness.mjs";
import { getGoogleAdsConnection } from "@/lib/googleAdsConnection";
import { googleAdsFederationFor } from "@/lib/googleAdsFederation.mjs";
import { syncGoogleLeads } from "@/lib/adLeadSync";

export const dynamic = "force-dynamic";
const json = (body,status=200)=>NextResponse.json(body,{ status,headers:{"Cache-Control":"no-store"} });
const redirect = (origin,message)=>NextResponse.redirect(new URL(`/google-ads?message=${encodeURIComponent(message)}`,origin));

function resolveGoogleAdsCallback(req) {
  if (process.env.GOOGLE_ADS_REDIRECT_URI) return process.env.GOOGLE_ADS_REDIRECT_URI;
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  if (configured) {
    try { return `${new URL(configured).origin}/api/google-ads/callback`; } catch {}
  }
  const fallback = req?.nextUrl?.origin || "";
  if (fallback) return `${fallback}/api/google-ads/callback`;
  return "";
}

export async function GET(req,{params}) {
  if (!["connect","callback","accounts","campaigns","form-campaigns","gbp-links"].includes(params.action)) return json({error:"Not found"},404);
  return handle(req,params.action);
}

export async function POST(req,{params}) {
  if (!["create-campaign","create-lead-form","sync-leads","link-gbp"].includes(params.action)) return json({error:"Not found"},404);
  return handle(req,params.action);
}

export async function DELETE(req,{params}) {
  if (params.action !== "disconnect") return json({error:"Not found"},404);
  return handle(req,params.action);
}

async function handle(req,action) {
  const linking = ["connect","callback"].includes(action);
  const writing = req.method === "POST" || req.method === "DELETE";
  try {
    const auth = await requireAuth(req,{ permission:linking || writing ? PERMISSIONS.MANAGE_INTEGRATIONS : PERMISSIONS.READ, allowSecondaryWorkspace:true });
    if (auth.error) return auth.error;
    if (!auth.organizationId) return json({error:"Workspace required."},403);
    const filter = { organizationId:auth.organizationId,userId:auth.userId };
    const federation = googleAdsFederationFor(filter);
    const callback = resolveGoogleAdsCallback(req);
    const { clientId, clientSecret } = googleAdsClient();
    const developerTokenStatus = process.env.GOOGLE_ADS_DEVELOPER_TOKEN ? "configured" : "cloud_project_mode";
    const adsConfigured = Boolean(
      process.env.DATABASE_URL &&
      (federation || (clientId && clientSecret)) &&
      callback &&
      !(process.env.NODE_ENV === "production" && !process.env.ENCRYPTION_MASTER_KEY && !process.env.TOKEN_ENCRYPTION_KEY)
    );
    if (!adsConfigured) {
      if (!linking && !writing) {
        return json({
          connected: false,
          configured: false,
          status: "not_configured",
          oauthConnected: false,
          apiAccessAvailable: false,
          customerAccessible: false,
          developerTokenStatus,
          reconnectRequired: false,
          items: [],
          inaccessibleCustomers: [],
          message: !clientId || !clientSecret
            ? "Google Ads OAuth client is not configured (set GOOGLE_ADS_CLIENT_ID and matching secret in environment variables)."
            : "Google Ads server configuration is incomplete."
        }, 200);
      }
      if (writing) return json({ error: "Connect and configure Google Ads first." }, 409);
      throw new Error("Google Ads server configuration is incomplete.");
    }
    const origin = new URL(callback).origin;
    if (writing && req.headers.get("origin") !== origin) return json({error:"Invalid request origin."},403);
    const url = new URL(req.url);
    const db = (await clientPromise).db("postfly");
    const collection = db.collection("google_ads_connections");
    if (action === "disconnect") {
      if (federation) return json({ error: "Service account Google Ads connections are managed via server configuration." }, 409);
      const existing = await collection.findOne(filter);
      if (existing?.refreshToken) {
        try {
          const { decryptSecret } = await import("@/lib/security/crypto");
          const rawToken = decryptSecret(existing.refreshToken);
          if (rawToken) {
            await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(rawToken)}`, {
              method: "POST",
              signal: AbortSignal.timeout(8000)
            }).catch(() => {});
          }
        } catch {}
      }
      await collection.deleteOne(filter);
      return json({ success: true, disconnected: true });
    }
    if (federation && linking) return redirect(origin,"This workspace uses a configured Google Ads service account.");
    if (action === "connect") {
      const state = await createOAuthState({ ...filter,provider:"google_ads" });
      const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorize.search = new URLSearchParams({client_id:clientId,redirect_uri:callback,
        response_type:"code",scope:googleAdsScope,access_type:"offline",prompt:"consent",state:state.stateToken,
        code_challenge:state.codeChallenge,code_challenge_method:"S256"});
      const response = NextResponse.redirect(authorize);
      response.cookies.set("google_ads_oauth",state.stateToken,{ httpOnly:true,secure:origin.startsWith("https:"),sameSite:"lax",path:"/api/google-ads/callback",maxAge:600 });
      return response;
    }
    if (action === "callback") {
      const oauthError = url.searchParams.get("error");
      if (oauthError) {
        const res = redirect(origin, oauthError === "access_denied"
          ? "Google Ads authorization was canceled."
          : `Google Ads authorization failed (${oauthError}).`);
        res.cookies.set("google_ads_oauth","",{path:"/api/google-ads/callback",maxAge:0});
        return res;
      }
      const state = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      if (!code || !state || req.cookies.get("google_ads_oauth")?.value !== state) return redirect(origin,"Google Ads authorization was canceled or expired.");
      const verified = await consumeOAuthState(state,"google_ads");
      if (verified.organizationId !== auth.organizationId || verified.userId !== auth.userId) return json({error:"OAuth session mismatch."},403);
      const token = await googleAdsToken({grant_type:"authorization_code",code,redirect_uri:callback,code_verifier:verified.codeVerifier});
      if (!token.refresh_token) throw new Error("Google did not grant offline access. Reconnect and allow consent.");
      await collection.updateOne({ _id:`${auth.organizationId}:${auth.userId}`,...filter },{
        $set:{refreshToken:encryptSecret(token.refresh_token),connectedAt:new Date()}
      },{upsert:true});
      let message = "Google Ads authorized. Checking customer access.";
      try {
        const accounts = await adsRequest("customers:listAccessibleCustomers",token.access_token);
        if (!accounts.resourceNames?.length) message = "Google authorization saved. No accessible Ads customers were returned.";
      } catch (error) {
        message = error.message?.startsWith("Google Ads") ? error.message : "Google authorization saved. Ads customer discovery is temporarily unavailable.";
      }
      const response = redirect(origin,message);
      response.cookies.set("google_ads_oauth","",{path:"/api/google-ads/callback",maxAge:0});
      return response;
    }
    let connection;
    try {
      connection = await getGoogleAdsConnection(db, filter);
    } catch (connErr) {
      if (action === "accounts") {
        const code = connErr?.code || "api_error";
        const isReconnect = code === "reconnect_required";
        const isDevRejected = code === "developer_token_rejected";
        const isProjDenied = code === "project_not_approved";
        return json({
          connected: false,
          configured: true,
          status: isReconnect
            ? "reconnect_required"
            : isDevRejected
              ? "developer_token_rejected"
              : isProjDenied
                ? "api_access_denied"
                : "temporarily_unavailable",
          oauthConnected: !federation && (isProjDenied || isDevRejected || code === "permission_denied"),
          apiAccessAvailable: false,
          customerAccessible: false,
          developerTokenStatus: isDevRejected ? "rejected" : developerTokenStatus,
          reconnectRequired: isReconnect,
          items: [],
          inaccessibleCustomers: [],
          message: connErr?.message || "Google Ads connection check failed."
        }, 200);
      }
      throw connErr;
    }
    if (!connection) {
      return writing
        ? json({error:"Connect Google Ads first."},409)
        : json({
            connected: false,
            configured: true,
            status: "not_connected",
            oauthConnected: false,
            apiAccessAvailable: false,
            customerAccessible: false,
            developerTokenStatus,
            reconnectRequired: false,
            items: [],
            inaccessibleCustomers: []
          });
    }
    const { accessToken, customers } = connection;
    if (action === "accounts") {
      const clientAccounts = customers.filter(c => !c.manager);
      return json({
        connected: true,
        configured: true,
        status: clientAccounts.length ? "connected" : "no_customers",
        mode: federation ? "service_account" : "oauth",
        oauthConnected: true,
        apiAccessAvailable: true,
        customerAccessible: clientAccounts.length > 0,
        developerTokenStatus,
        reconnectRequired: false,
        items: customers.map(({id,name,manager}) => ({id,name,manager})),
        inaccessibleCustomers: Array.isArray(customers.inaccessibleCustomers) ? customers.inaccessibleCustomers : [],
        message: clientAccounts.length
          ? null
          : "Google Ads OAuth is connected, but no enabled client Ads accounts were returned under this Google login."
      });
    }
    const input = writing ? await req.json().catch(() => null) : null;
    if (writing && !input) return json({error:"Invalid request body."},400);
    const id = writing ? input.customer : url.searchParams.get("customer");
    const customer = customers.find(account => account.id === id);
    if (!customer) return json({error:"Google Ads customer is not accessible."},403);
    if (customer.manager) return json({error:"Select a Google Ads client account."},400);
    if (action === "form-campaigns") {
      const items = [];
      let pageToken;
      do {
        const page = await adsRequest(`customers/${id}/googleAds:search`,accessToken,{
          query:"SELECT campaign.id, campaign.name, campaign.advertising_channel_type FROM campaign WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status != 'REMOVED'",
          ...(pageToken ? {pageToken} : {})
        },customer.loginCustomerId);
        items.push(...(page.results || []));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return json({items});
    }
    if (action === "create-lead-form") {
      let mutation;
      try {
        const { googleLeadWebhookDelivery } = await import("@/lib/googleLeadWebhook.mjs");
        mutation = leadFormAsset(id,input.campaign,{...input,
          webhookDelivery:googleLeadWebhookDelivery(auth.organizationId,id,
            process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_APP_URL)});
      }
      catch (error) { return json({error:error.message},400); }
      const campaign = await adsRequest(`customers/${id}/googleAds:search`,accessToken,{
        query:`SELECT campaign.id, campaign.advertising_channel_type FROM campaign WHERE campaign.id = ${input.campaign}`
      },customer.loginCustomerId);
      if (campaign.results?.[0]?.campaign?.advertisingChannelType !== "SEARCH") {
        return json({error:"Select an accessible Search campaign."},400);
      }
      await adsRequest(`customers/${id}/googleAds:mutate`,accessToken,mutation,customer.loginCustomerId);
      return json({success:true},201);
    }
    if (action === "create-campaign") {
      if (input.confirmNonPolitical !== true) return json({error:"Confirm that this campaign contains no EU political advertising."},400);
      let mutation;
      try {
        mutation = pausedSearchCampaign(id,input.name,input.dailyBudget,input.creative);
      } catch (error) {
        return json({error:error.message},400);
      }
      const result = await adsRequest(`customers/${id}/googleAds:mutate`,accessToken,mutation,customer.loginCustomerId);
      const campaign = result.mutateOperationResponses?.[1]?.campaignResult?.resourceName;
      if (typeof campaign !== "string" || !campaign.startsWith("customers/" + id + "/campaigns/")) {
        return json({error:"Google Ads did not confirm the new campaign. Check the customer account before retrying."},502);
      }
      return json({campaign},201);
    }
    if (action === "sync-leads") {
      const imported = await syncGoogleLeads(db, auth.organizationId, id, accessToken, customer.loginCustomerId);
      return json({imported});
    }
    if (action === "gbp-links") {
      const data = await adsRequest(`customers/${id}/googleAds:search`, accessToken, {
        query: "SELECT asset_set.resource_name, asset_set.id, asset_set.name, asset_set.type, asset_set.status, asset_set.location_set.business_profile_location_set.email_address, asset_set.location_set.business_profile_location_set.business_account_id FROM asset_set WHERE asset_set.type = 'LOCATION_SYNC' AND asset_set.status != 'REMOVED' LIMIT 50"
      }, customer.loginCustomerId);
      return json({
        connected: true,
        customer: { id: customer.id, name: customer.name },
        links: (data.results || []).map((row) => ({
          resourceName: row.assetSet?.resourceName || "",
          id: row.assetSet?.id || "",
          name: row.assetSet?.name || "",
          status: row.assetSet?.status || "ENABLED",
          emailAddress: row.assetSet?.locationSet?.businessProfileLocationSet?.emailAddress || "",
          businessAccountId: row.assetSet?.locationSet?.businessProfileLocationSet?.businessAccountId || ""
        }))
      });
    }
    if (action === "link-gbp") {
      const gmbAccounts = await getTenantGmbAccounts(db, auth);
      const targetGmb = gmbAccounts.find(
        (a) =>
          (input.gmbAccountDbId && String(a._id) === String(input.gmbAccountDbId)) ||
          (input.emailAddress && (a.googleProfile?.email || a.providerAccountId) === input.emailAddress)
      ) || gmbAccounts[0];
      if (!targetGmb) {
        return json({ error: "Connect a Google Business Profile account first before linking to Google Ads." }, 409);
      }

      const emailAddress = targetGmb.googleProfile?.email || targetGmb.providerAccountId || "";
      const preview = {
        customerId: customer.id,
        customerName: customer.name,
        businessProfileEmail: emailAddress,
        businessAccountId: input.businessAccountId || targetGmb.googleBusinessAccounts?.[0]?.name || "",
        businessNameFilter: input.businessNameFilter || "",
        labelFilters: Array.isArray(input.labelFilters) ? input.labelFilters : [],
        listingIdFilters: Array.isArray(input.listingIdFilters) ? input.listingIdFilters : [],
        requiredPermissions: [
          "Google Ads account admin/standard access (adwords scope)",
          "Google Business Profile Owner/Manager access (business.manage scope)",
          "Explicit user approval (no ad spend or campaign activation is triggered by linking locations)"
        ]
      };

      if (input.previewOnly === true) {
        return json({ preview, requiresApproval: true });
      }
      if (input.approved !== true) {
        return json({ error: "Explicit approval (approved: true) is required before linking Google Business locations to Google Ads.", preview }, 400);
      }

      const { token: gbpToken } = await authorizedBusinessCall(
        targetGmb,
        (acc) => refreshGoogleAccountToken(acc, { db }),
        async (tk) => tk
      );

      let mutation;
      try {
        mutation = businessProfileLocationLinkMutation(id, {
          emailAddress,
          accessToken: gbpToken,
          businessAccountId: preview.businessAccountId,
          businessNameFilter: preview.businessNameFilter,
          labelFilters: preview.labelFilters,
          listingIdFilters: preview.listingIdFilters,
          assetSetName: input.assetSetName
        });
      } catch (err) {
        return json({ error: err.message }, 400);
      }

      const result = await adsRequest(`customers/${id}/googleAds:mutate`, accessToken, mutation, customer.loginCustomerId);
      const assetSetResource = result.mutateOperationResponses?.[0]?.assetSetResult?.resourceName || null;
      await recordGmbAuditLog(db, {
        organizationId: auth.organizationId,
        userId: auth.userId,
        action: "google_ads_gbp_linked",
        status: "success",
        after: { customerId: id, emailAddress, assetSetResource }
      });
      return json({ success: true, assetSetResource, preview }, 201);
    }
    const data = await adsRequest(`customers/${id}/googleAds:search`,accessToken,{
      query:"SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, metrics.impressions, metrics.clicks, metrics.cost_micros, customer.currency_code FROM campaign WHERE segments.date DURING LAST_30_DAYS LIMIT 100"
    },customer.loginCustomerId);
    return json({connected:true,items:data.results || []});
  } catch (error) {
    const message = error.message?.startsWith("Google") ? error.message : "Google Ads request failed.";
    const callback = resolveGoogleAdsCallback(req);
    if (linking && callback) {
      try { return redirect(new URL(callback).origin,message); } catch {}
    }
    return json({error:message},502);
  }
}
