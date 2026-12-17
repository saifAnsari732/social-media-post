import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { createOAuthState,consumeOAuthState } from "@/lib/security/socialIntegration";
import { encryptSecret,decryptSecret } from "@/lib/security/crypto";
import { adsCustomers,adsRequest,googleAdsToken,googleAdsScope } from "@/lib/googleAds.mjs";

export const dynamic = "force-dynamic";
const json = (body,status=200)=>NextResponse.json(body,{ status,headers:{"Cache-Control":"no-store"} });
const redirect = (origin,message)=>NextResponse.redirect(new URL(`/google-ads?message=${encodeURIComponent(message)}`,origin));

export async function GET(req,{params}) {
  const action = params.action;
  if (!["connect","callback","accounts","campaigns"].includes(action)) return json({error:"Not found"},404);
  const linking = ["connect","callback"].includes(action);
  try {
    const auth = await requireAuth(req,{ permission:linking ? PERMISSIONS.MANAGE_INTEGRATIONS : PERMISSIONS.READ });
    if (auth.error) return auth.error;
    if (!auth.organizationId) return json({error:"Workspace required."},403);
    const callback = process.env.GOOGLE_ADS_REDIRECT_URI;
    if (!process.env.DATABASE_URL || !process.env.GOOGLE_ADS_CLIENT_ID || !process.env.GOOGLE_ADS_CLIENT_SECRET ||
        !process.env.GOOGLE_ADS_DEVELOPER_TOKEN || !callback ||
        (process.env.NODE_ENV === "production" && !process.env.ENCRYPTION_MASTER_KEY && !process.env.TOKEN_ENCRYPTION_KEY)) {
      throw new Error("Google Ads server configuration is incomplete.");
    }
    const origin = new URL(callback).origin;
    const url = new URL(req.url);
    const filter = { organizationId:auth.organizationId,userId:auth.userId };
    const collection = (await clientPromise).db("postfly").collection("google_ads_connections");
    if (action === "connect") {
      const state = await createOAuthState({ ...filter,provider:"google_ads" });
      const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorize.search = new URLSearchParams({client_id:process.env.GOOGLE_ADS_CLIENT_ID,redirect_uri:callback,
        response_type:"code",scope:googleAdsScope,access_type:"offline",prompt:"consent",state:state.stateToken,
        code_challenge:state.codeChallenge,code_challenge_method:"S256"});
      const response = NextResponse.redirect(authorize);
      response.cookies.set("google_ads_oauth",state.stateToken,{ httpOnly:true,secure:origin.startsWith("https:"),sameSite:"lax",path:"/api/google-ads/callback",maxAge:600 });
      return response;
    }
    if (action === "callback") {
      const state = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      if (!code || !state || req.cookies.get("google_ads_oauth")?.value !== state) return redirect(origin,"Google Ads authorization was canceled or expired.");
      const verified = await consumeOAuthState(state,"google_ads");
      if (verified.organizationId !== auth.organizationId || verified.userId !== auth.userId) return json({error:"OAuth session mismatch."},403);
      const token = await googleAdsToken({grant_type:"authorization_code",code,redirect_uri:callback,code_verifier:verified.codeVerifier});
      if (!token.refresh_token) throw new Error("Google did not grant offline access. Reconnect and allow consent.");
      const accounts = await adsRequest("customers:listAccessibleCustomers",token.access_token);
      if (!accounts.resourceNames?.length) throw new Error("Google returned no accessible Ads customers.");
      await collection.updateOne({ _id:`${auth.organizationId}:${auth.userId}`,...filter },{
        $set:{refreshToken:encryptSecret(token.refresh_token),connectedAt:new Date()}
      },{upsert:true});
      const response = redirect(origin,"Google Ads connected.");
      response.cookies.set("google_ads_oauth","",{path:"/api/google-ads/callback",maxAge:0});
      return response;
    }
    const connection = await collection.findOne(filter);
    if (!connection) return json({connected:false,items:[]});
    const token = await googleAdsToken({grant_type:"refresh_token",refresh_token:decryptSecret(connection.refreshToken)});
    const customers = await adsCustomers(token.access_token);
    if (action === "accounts") {
      return json({connected:true,items:customers.map(({id,name,manager}) => ({id,name,manager}))});
    }
    const id = url.searchParams.get("customer");
    const customer = customers.find(account => account.id === id);
    if (!customer) return json({error:"Google Ads customer is not accessible."},403);
    if (customer.manager) return json({error:"Select a client account to view campaigns."},400);
    const data = await adsRequest(`customers/${id}/googleAds:search`,token.access_token,{
      query:"SELECT campaign.id, campaign.name, campaign.status, metrics.impressions, metrics.clicks, metrics.cost_micros, customer.currency_code FROM campaign WHERE segments.date DURING LAST_30_DAYS LIMIT 100"
    },customer.loginCustomerId);
    return json({connected:true,items:data.results || []});
  } catch (error) {
    const message = error.message?.startsWith("Google") ? error.message : "Google Ads request failed.";
    const callback = process.env.GOOGLE_ADS_REDIRECT_URI;
    if (linking && callback) {
      try { return redirect(new URL(callback).origin,message); } catch {}
    }
    return json({error:message},502);
  }
}
