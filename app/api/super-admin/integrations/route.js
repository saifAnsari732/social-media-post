import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { googleAdsClient } from "@/lib/googleAds.mjs";
import { providerChecks } from "@/lib/providerConfig.mjs";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const auth = await requireAuth(req, { requireSuperAdmin: true, permission: PERMISSIONS.READ });
  if (auth.error) return auth.error;
  return Response.json(providerChecks(process.env, googleAdsClient()), { headers: { "Cache-Control": "private, no-store" } });
}
