import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { requireAuth } from "@/lib/security/session";
import { hasPermission,PERMISSIONS } from "@/lib/security/rbac";
import { BRAND_ASSET_BYTES,BRAND_ASSET_SLOTS,createBrandAsset,parseBrandIdentity,publicBrandAssets } from "@/lib/contentSafetyBrand.mjs";
import { parseScanCreditPolicy,readScanCredits } from "@/lib/contentSafetyCredits.mjs";

const json = (data, status = 200) => NextResponse.json(data, { status, headers:{ "Cache-Control":"no-store" } });
export const dynamic = "force-dynamic";

export async function GET(req) {
  const auth = await requireAuth(req,{ permission:PERMISSIONS.READ,allowSecondaryWorkspace:true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error:"Organization required." },403);
  if (!process.env.DATABASE_URL) return json({ error:"Report storage unavailable." },503);
  const db = (await clientPromise).db("postfly");
  const filter = { organizationId:auth.organizationId };
  const slot = new URL(req.url).searchParams.get("asset");
  if (slot) {
    if (!Object.hasOwn(BRAND_ASSET_SLOTS,slot)) return json({ error:"Reference image not found." },404);
    const profile = await db.collection("content_safety_brands").findOne(filter,{ projection:{ [`assets.${slot}`]:1 } });
    const asset = profile?.assets?.[slot];
    if (!asset || !["image/jpeg","image/png","image/webp"].includes(asset.mimeType)) return json({ error:"Reference image not found." },404);
    return new Response(Buffer.from(asset.data,"base64"),{ headers:{
      "Content-Type":asset.mimeType,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
    } });
  }
  const assetProjection = Object.fromEntries(Object.keys(BRAND_ASSET_SLOTS).flatMap(slot=>[
    [`assets.${slot}.name`,1],[`assets.${slot}.uploadedAt`,1]
  ]));
  const [brand,reports,canManage] = await Promise.all([
    db.collection("content_safety_brands").findOne(filter,{ projection:{
      _id:0,name:1,guidelines:1,identity:1,requireApproval:1,specialistScanning:1,requireFullScan:1,scanCredits:1,...assetProjection
    } }),
    db.collection("content_safety_reports").find(filter,{ projection:{ _id:0, report:1, createdAt:1, review:1 } }).sort({ createdAt:-1 }).limit(30).toArray(),
    hasPermission(auth,PERMISSIONS.MANAGE_INTEGRATIONS)
  ]);
  const credits = await readScanCredits(db.collection("content_safety_credits"),auth.organizationId,parseScanCreditPolicy(brand?.scanCredits));
  return json({ brand:brand ? { ...brand,assets:publicBrandAssets(brand.assets) } : null,reports,canManage,credits });
}

export async function POST(req) {
  const auth = await requireAuth(req,{ permission:PERMISSIONS.MANAGE_INTEGRATIONS,allowSecondaryWorkspace:true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error:"Organization required." },403);
  if (!process.env.DATABASE_URL) return json({ error:"Brand storage unavailable." },503);
  if (Number(req.headers.get("Content-Length")) > BRAND_ASSET_BYTES + 8192)
    return json({ error:"Choose a reference image up to 512 KB." },413);
  if (!req.body || !req.headers.get("Content-Type")?.startsWith("multipart/form-data"))
    return json({ error:"Upload a reference image." },415);
  const reader = req.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value,done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > BRAND_ASSET_BYTES + 8192) {
        await reader.cancel();
        return json({ error:"Choose a reference image up to 512 KB." },413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const form = await new Response(Buffer.concat(chunks),{ headers:{ "Content-Type":req.headers.get("Content-Type") } }).formData().catch(()=>null);
  if (!form) return json({ error:"Could not read the reference image upload." },400);
  const slot = form.get("slot");
  let asset;
  try { asset = await createBrandAsset(slot,form.get("file")); }
  catch (error) { return json({ error:error.message },400); }
  const db = (await clientPromise).db("postfly");
  const organizationId = auth.organizationId;
  await db.collection("content_safety_brands").updateOne({ _id:organizationId,organizationId },{
    $set:{ [`assets.${slot}`]:asset,updatedAt:new Date(),updatedBy:auth.userId }
  },{ upsert:true });
  return json({ asset:publicBrandAssets({ [slot]:asset })[slot] },201);
}

export async function PUT(req) {
  const auth = await requireAuth(req,{ permission:PERMISSIONS.MANAGE_INTEGRATIONS,allowSecondaryWorkspace:true });
  if (auth.error) return auth.error;
  if (!auth.organizationId) return json({ error:"Organization required." },403);
  if (!process.env.DATABASE_URL) return json({ error:"Brand storage unavailable." },503);
  const data = await req.json().catch(() => null);
  const db = (await clientPromise).db("postfly");
  if (data?.action === "remove_asset") {
    if (!Object.hasOwn(BRAND_ASSET_SLOTS,data.slot)) return json({ error:"Choose a reference image type." },400);
    await db.collection("content_safety_brands").updateOne({ _id:auth.organizationId,organizationId:auth.organizationId },{
      $unset:{ [`assets.${data.slot}`]:"" },$set:{ updatedAt:new Date(),updatedBy:auth.userId }
    });
    return json({ saved:true });
  }
  if (data?.action === "review") {
    if (!/^[a-f0-9]{64}$/.test(data.fingerprint || "") || !["approved","changes_requested"].includes(data.decision) ||
      typeof data.reason !== "string" || !data.reason.trim() || data.reason.length > 1000) {
      return json({ error:"Choose a decision and enter a reason." },400);
    }
    const filter = { organizationId:auth.organizationId, fingerprint:data.fingerprint };
    if (data.decision === "approved") filter.$or = [{ "report.score":{ $gte:40 } },{ "report.score":null }];
    const review = { decision:data.decision,reason:data.reason.trim(),reviewedBy:auth.userId,reviewedAt:new Date() };
    const result = await db.collection("content_safety_reports").updateOne(filter,{ $set:{ review },$push:{ reviewHistory:review } });
    if (!result.matchedCount) return json({ error:"The report is unavailable or has critical findings." },409);
    return json({ saved:true,review });
  }
  if (typeof data?.name !== "string" || typeof data?.guidelines !== "string" || !data.name.trim() ||
      !data.guidelines.trim() || data.name.length > 150 || data.guidelines.length > 6000)
    return json({ error:"Enter a brand name and guidelines within the field limits." },400);
  let identity,scanCredits;
  try {
    identity = parseBrandIdentity(data.identity);
    if (data.scanCredits !== undefined) scanCredits = parseScanCreditPolicy(data.scanCredits);
  }
  catch (error) { return json({ error:error.message },400); }
  await db.collection("content_safety_brands").updateOne({ _id:auth.organizationId, organizationId:auth.organizationId },
    { $set:{ name:data.name.trim(),guidelines:data.guidelines.trim(),identity,requireApproval:data.requireApproval === true,
      specialistScanning:data.specialistScanning === true,
      requireFullScan:data.requireApproval === true && data.specialistScanning === true && data.requireFullScan === true,
      ...(scanCredits ? { scanCredits } : {}),
      updatedAt:new Date(),updatedBy:auth.userId } }, { upsert:true });
  return json({ saved:true });
}
