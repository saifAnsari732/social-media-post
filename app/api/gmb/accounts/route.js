import { NextResponse } from "next/server";
import { getAccounts, removeAccount } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { authorizedBusinessLocations } from "@/lib/googleBusiness.mjs";
import { refreshSocialAccessToken } from "@/lib/security/socialIntegration";
export const dynamic="force-dynamic";
const json=(body,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.READ});
  if (auth.error) return auth.error;
  const connected=(await getAccounts(auth.userId,auth.organizationId)).filter(a=>a.platform==="gmb");
  const accounts=[], locations=[], errors=[];
  for (const acc of connected) {
    const email=acc.providerAccountId || acc.name || "";
    let tokenStatus="unverified", count=0;
    try {
      const result=await authorizedBusinessLocations(acc,async account=>(await refreshSocialAccessToken(account,{includeToken:true})).accessToken);
      tokenStatus="active";
      for (const loc of result.locations) {
        const r=loc.raw, addr=r.storefrontAddress || {};
        locations.push({locationId:loc.locationId,accountId:loc.accountId,googleEmail:email,title:loc.title || "Location",
          storeCode:r.storeCode || "",category:r.categories?.primaryCategory?.displayName || "",
          city:addr.locality || "",address:[...(addr.addressLines || []),addr.locality,addr.administrativeArea,addr.postalCode].filter(Boolean).join(", "),
          phone:r.phoneNumbers?.primaryPhone || "",website:r.websiteUri || "",rating:null,reviewCount:null,verified:null,
          mapsUrl:r.metadata?.mapsUri || "",placeId:r.metadata?.placeId || "",regularHours:r.regularHours?.periods || []});
        count++;
      }
    } catch(error) { errors.push({account:email,message:error.message?.startsWith("Google Business") ? error.message : "Reconnect Google Business."}); }
    accounts.push({accountId:"accounts/"+String(acc._id),accountName:email,googleEmail:email,tokenStatus,
      connectedAt:acc.connectedAt,locationCount:count,dbId:String(acc._id),verified:null});
  }
  return json({accounts,locations,errors,totalAccounts:accounts.length,totalLocations:locations.length});
}
export async function DELETE(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.MANAGE_INTEGRATIONS});
  if (auth.error) return auth.error;
  const origin=new URL(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || req.url).origin;
  if (req.headers.get("origin")!==origin) return json({error:"Invalid origin."},403);
  const {dbId}=await req.json().catch(()=>({}));
  const accounts=await getAccounts(auth.userId,auth.organizationId);
  if (!accounts.some(a=>a.platform==="gmb" && String(a._id)===dbId)) return json({error:"Account not found."},404);
  await removeAccount(dbId,auth.userId);
  return json({success:true});
}
