import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts } from "@/lib/db";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import { metaConnectedLeadPages, subscribeMetaLeadPage } from "@/lib/metaLeadWebhook.mjs";

export const dynamic = "force-dynamic";
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
async function authorize(req) {
  return requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
}
export async function GET(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  if (!auth.organizationId) return reply({ error: "Workspace required." }, 403);
  try {
    const pages = await metaConnectedLeadPages(await getAdAccounts(auth.userId, auth.organizationId));
    const db = (await clientPromise).db("postfly");
    const links = await db.collection("meta_lead_page_links").find({ organizationId: auth.organizationId }).toArray();
    return reply({ configured: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.META_WEBHOOK_VERIFY_TOKEN),
      pages: [...pages.values()].map(p => ({ id: p.id, name: p.name, subscribed: links.some(l => l.pageId === p.id && l.state === "subscribed") })) });
  } catch { return reply({ error: "Could not verify connected Meta Pages." }, 502); }
}
export async function POST(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  if (!auth.organizationId || !isTrustedAppOrigin(req)) return reply({ error: "Invalid workspace or origin." }, 403);
  if (!process.env.META_APP_ID || !process.env.META_APP_SECRET || !process.env.META_WEBHOOK_VERIFY_TOKEN)
    return reply({ error: "Configure the Meta app webhook and verification token first." }, 503);
  const input = await req.json().catch(() => null);
  if (!/^\d+$/.test(input?.pageId || "")) return reply({ error: "Select a Page." }, 400);
  try {
    const pages = await metaConnectedLeadPages(await getAdAccounts(auth.userId, auth.organizationId));
    const page = pages.get(input.pageId);
    if (!page) return reply({ error: "Page is not connected to this workspace." }, 403);
    await subscribeMetaLeadPage((await clientPromise).db("postfly"), auth.organizationId, page, process.env.META_APP_ID);
    return reply({ subscribed: true });
  } catch { return reply({ error: "Meta subscription failed. Check Page permissions and existing webhook settings." }, 502); }
}
