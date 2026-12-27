import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts } from "@/lib/db";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import { metaLeadFields, metaConnectedLeadPages, subscribeMetaLeadPage } from "@/lib/metaLeadWebhook.mjs";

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
    const configured = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.META_WEBHOOK_VERIFY_TOKEN);
    const items = [];
    for (const page of pages.values()) {
      const link = links.find(l => l.pageId === page.id);
      const linked = link?.state === "subscribed" && page.sourceAccountIds.some(id => link.sourceAccountIds?.includes(id));
      let subscribed = false;
      if (linked) {
        try { subscribed = (await metaLeadFields(page, process.env.META_APP_ID)).includes("leadgen"); }
        catch { subscribed = null; }
      }
      items.push({ id: page.id, name: page.name, linked: Boolean(link), subscribed });
    }
    for (const link of links) if (!pages.has(link.pageId)) {
      items.push({ id: link.pageId, name: link.pageName, linked: true, unavailable: true, subscribed: null });
    }
    return reply({ configured, pages: items });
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

export async function DELETE(req) {
  const auth = await authorize(req);
  if (auth.error) return auth.error;
  if (!auth.organizationId || !isTrustedAppOrigin(req)) return reply({ error: "Invalid workspace or origin." }, 403);
  const input = await req.json().catch(() => null);
  if (typeof input?.pageId !== "string" || !/^\d+$/.test(input.pageId)) return reply({ error: "Select a Page." }, 400);
  // Meta's app subscription can be shared by other workspaces and the inbox.
  // Disconnect just this workspace's lead delivery.
  await (await clientPromise).db("postfly").collection("meta_lead_page_links").deleteOne({
    organizationId: auth.organizationId, pageId: input.pageId
  });
  return reply({ disconnected: true });
}
