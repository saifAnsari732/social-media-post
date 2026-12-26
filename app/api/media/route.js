import { randomUUID } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import imagekit from "@/lib/imagekit";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { isTrustedAppOrigin } from "@/lib/security/origin";
import { verifiedMediaType } from "@/lib/mediaAsset.mjs";

export const dynamic = "force-dynamic";
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const configured = () => Boolean(process.env.IMAGEKIT_PRIVATE_KEY && (process.env.IMAGEKIT_PUBLIC_KEY || process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY));

async function context(req, write = false) {
  const auth = await requireAuth(req, { permission: write ? PERMISSIONS.CREATE : PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return { error: auth.error };
  if (write && !isTrustedAppOrigin(req)) return { error: reply({ error: "Invalid request origin." }, 403) };
  return { auth, db: (await clientPromise).db("postfly") };
}

export async function GET(req) {
  const c = await context(req);
  if (c.error) return c.error;
  const rawOffset = new URL(req.url).searchParams.get("offset") || "0";
  if (!/^\d{1,7}$/.test(rawOffset)) return reply({ error: "Invalid media offset." }, 400);
  const offset = Number(rawOffset);
  const [items, hidden] = await Promise.all([
    c.db.collection("media_assets").find({ organizationId: c.auth.organizationId }).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(201).toArray(),
    c.db.collection("media_hidden").find({ organizationId: c.auth.organizationId }).limit(5000).toArray()
  ]);
  const nextOffset = items.length > 200 ? offset + 200 : null;
  return reply({ items: items.slice(0, 200), nextOffset, hiddenUrls: hidden.map(x => x.url) });
}

export async function POST(req) {
  const c = await context(req, true);
  if (c.error) return c.error;
  if (!configured()) return reply({ error: "ImageKit storage is not configured." }, 503);
  const body = await req.json().catch(() => null);
  const organizationId = c.auth.organizationId;
  const intents = c.db.collection("media_upload_intents");
  if (body?.action === "prepare") {
    const minute = Math.floor(Date.now() / 60000);
    const counter = await c.db.collection("media_upload_limits").findOneAndUpdate(
      { _id: `${organizationId}:${minute}` }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((minute + 2) * 60000) } },
      { upsert: true, returnDocument: "after" });
    if (counter.count > 20) return reply({ error: "Too many upload requests. Try again shortly." }, 429);
    const uploadId = randomUUID();
    const folder = `/postflyr/${encodeURIComponent(organizationId)}/${uploadId}`;
    await intents.insertOne({ _id: uploadId, organizationId, userId: c.auth.userId, folder,
      expiresAt: new Date(Date.now() + 15 * 60000) });
    return reply({ ...imagekit.getAuthenticationParameters(), uploadId, folder,
      publicKey: process.env.IMAGEKIT_PUBLIC_KEY || process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY });
  }
  if (body?.action !== "register" || typeof body.uploadId !== "string" || typeof body.fileId !== "string" ||
      !/^[a-zA-Z0-9_-]{8,128}$/.test(body.fileId)) return reply({ error: "Invalid upload registration." }, 400);
  const intent = await intents.findOne({ _id: body.uploadId, organizationId, userId: c.auth.userId, expiresAt: { $gt: new Date() } });
  if (!intent) return reply({ error: "Upload authorization expired." }, 404);
  let file;
  try { file = await imagekit.getFileDetails(body.fileId); }
  catch { return reply({ error: "Could not verify the uploaded asset." }, 502); }
  const type = verifiedMediaType(file, body.fileId, intent.folder);
  if (!type) return reply({ error: "Uploaded asset failed validation." }, 400);
  const asset = { _id: `${organizationId}:${body.fileId}`, organizationId, fileId: body.fileId,
    name: String(file.name).slice(0, 200), url: file.url, type, size: file.size, createdAt: new Date(), createdBy: c.auth.userId };
  await c.db.collection("media_assets").updateOne({ _id: asset._id }, { $setOnInsert: asset }, { upsert: true });
  await intents.deleteOne({ _id: body.uploadId, organizationId });
  return reply({ item: asset }, 201);
}

export async function DELETE(req) {
  const c = await context(req, true);
  if (c.error) return c.error;
  const body = await req.json().catch(() => null);
  if (typeof body?.fileId !== "string") return reply({ error: "File ID required." }, 400);
  const scope = { organizationId: c.auth.organizationId, fileId: body.fileId };
  const asset = await c.db.collection("media_assets").findOne(scope);
  if (!asset) return reply({ error: "Asset not found." }, 404);
  await c.db.collection("media_hidden").updateOne({ _id: asset._id }, { $setOnInsert: { organizationId: scope.organizationId, url: asset.url } }, { upsert: true });
  const result = await c.db.collection("media_assets").deleteOne(scope);
  return result.deletedCount ? reply({ success: true }) : reply({ error: "Asset not found." }, 404);
}
