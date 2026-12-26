import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts } from "@/lib/db";
import { graph, graphList } from "@/lib/social/meta.mjs";

export const dynamic = "force-dynamic";
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function connectedPages(auth) {
  const accounts = await getAdAccounts(auth.userId, auth.organizationId);
  const pages = new Map();
  for (const token of new Set(accounts.map(account => account.accessToken).filter(Boolean))) {
    const result = await graphList("me/accounts", token, { fields: "id,name,access_token", limit: 100 });
    if (result.after) throw new Error("Page list exceeds the supported limit.");
    for (const page of result.items) {
      if (/^\d+$/.test(page.id) && page.access_token) pages.set(page.id, page);
    }
  }
  return pages;
}

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  try {
    const pages = await connectedPages(auth);
    const pageId=new URL(req.url).searchParams.get("page");
    if (pageId) {
      const page=pages.get(pageId);
      if (!page) return json({error:"Page is not connected."},403);
      const forms=await graphList(page.id+"/leadgen_forms",page.access_token,{fields:"id,name,status",limit:100});
      if (forms.after) return json({error:"Too many forms to display."},400);
      return json({forms:forms.items});
    }
    return json({ pages: [...pages.values()].map(({ id, name }) => ({ id, name })) });
  } catch {
    return json({ error: "Could not load Meta Pages. Check Page permissions." }, 502);
  }
}

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error: "Workspace required." }, 403);
  const origin = req.headers.get("origin");
  const publicOrigin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!origin || origin !== new URL(publicOrigin).origin) return json({ error: "Invalid request origin." }, 403);
  const input = await req.json().catch(() => null);
  let privacy;
  try { privacy = new URL(input?.privacyUrl); } catch {}
  if (!input || !/^\d+$/.test(input.page) || typeof input.name !== "string" || !input.name.trim() ||
      input.name.length > 100 || privacy?.protocol !== "https:" || privacy.username || privacy.password) {
    return json({ error: "Select a Page and enter a form name and HTTPS privacy policy URL." }, 400);
  }
  try {
    const page = (await connectedPages(auth)).get(input.page);
    if (!page) return json({ error: "Page is not connected." }, 403);
    const result = await graph(`${page.id}/leadgen_forms`, page.access_token, {
      method: "POST",
      params: {
        name: input.name.trim(),
        privacy_policy: JSON.stringify({ url: privacy.href, link_text: "Privacy policy" }),
        questions: JSON.stringify(["FULL_NAME", "EMAIL", "PHONE"].map(type => ({ type })))
      }
    });
    if (!result.id) throw new Error("No form ID returned.");
    return json({ id: result.id }, 201);
  } catch {
    return json({ error: "Meta could not create the form. Check Page lead permissions and form requirements." }, 502);
  }
}
