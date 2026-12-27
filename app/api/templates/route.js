import { randomUUID, createHash } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { isTrustedAppOrigin } from "@/lib/security/origin";

export const dynamic = "force-dynamic";
const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const categories = new Set(["Promotion", "Business", "Marketing", "Announcement", "Festival", "Product", "Quotes"]);
const platforms = new Set(["Instagram", "Facebook", "LinkedIn", "YouTube", "Threads", "X", "Pinterest", "Google Business Profile"]);
const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);

async function context(req, permission, write = false) {
  const auth = await requireAuth(req, { permission, allowSecondaryWorkspace: true });
  if (auth.error) return { error: auth.error };
  if (write && !isTrustedAppOrigin(req)) return { error: reply({ error: "Invalid request origin." }, 403) };
  return { auth, collection: (await clientPromise).db("postfly").collection("workspace_templates") };
}

export async function GET(req) {
  const c = await context(req, PERMISSIONS.READ);
  if (c.error) return c.error;
  const raw = new URL(req.url).searchParams.get("offset") || "0";
  if (!/^\d{1,7}$/.test(raw)) return reply({ error: "Invalid offset." }, 400);
  const offset = Number(raw);
  const items = await c.collection.find({ organizationId: c.auth.organizationId }, { projection: { _id: 0, organizationId: 0 } })
    .sort({ createdAt: -1, _id: -1 }).skip(offset).limit(101).toArray();
  return reply({ items: items.slice(0, 100), nextOffset: items.length > 100 ? offset + 100 : null });
}

export async function POST(req) {
  const c = await context(req, PERMISSIONS.CREATE, true);
  if (c.error) return c.error;
  const b = await req.json().catch(() => null);
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const previewText = typeof b?.previewText === "string" ? b.previewText.trim() : "";
  const id = b?.id || randomUUID();
  if (!validId(id) || !name || name.length > 160 || !previewText || previewText.length > 4000 ||
      !categories.has(b.category) || !platforms.has(b.platform)) return reply({ error: "Invalid template details." }, 400);
  const organizationId = c.auth.organizationId;
  const item = { id, name, previewText, category: b.category, platform: b.platform,
    createdAt: new Date(), createdBy: c.auth.userId };
  const _id = createHash("sha256").update(JSON.stringify([organizationId, id])).digest("hex");
  const key = { _id, organizationId };
  await c.collection.updateOne(key, { $setOnInsert: { ...key, ...item } }, { upsert: true });
  const saved = await c.collection.findOne(key, { projection: { _id: 0, organizationId: 0 } });
  if (saved.name !== name || saved.previewText !== previewText || saved.category !== b.category || saved.platform !== b.platform)
    return reply({ error: "Template identifier already exists." }, 409);
  return reply({ item: saved }, 201);
}

export async function DELETE(req) {
  const c = await context(req, PERMISSIONS.DELETE, true);
  if (c.error) return c.error;
  const id = new URL(req.url).searchParams.get("id");
  if (!validId(id)) return reply({ error: "Invalid template identifier." }, 400);
  const result = await c.collection.deleteOne({ organizationId: c.auth.organizationId, id });
  return result.deletedCount ? reply({ success: true }) : reply({ error: "Template not found." }, 404);
}
