import crypto from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { enqueueMetaLeadBatch } from "@/lib/metaLeadQueue.mjs";
import { verifySignature } from "@/lib/social/meta.mjs";
import { collection, enqueue } from "@/lib/social/store.mjs";
import { processFacebookEvent, processInstagramEvent } from "@/lib/social/legacyMetaWebhook";

export const runtime = "nodejs";
export async function GET(req) {
  const p = new URL(req.url).searchParams;
  const expected = process.env.SOCIAL_WEBHOOK_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN;
  const supplied = p.get("hub.verify_token") || "";
  const equal = expected && Buffer.byteLength(expected) === Buffer.byteLength(supplied)
    && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
  return p.get("hub.mode") === "subscribe" && equal && p.has("hub.challenge")
    ? new Response(p.get("hub.challenge"), { headers: { "Content-Type": "text/plain" } }) : new Response("Forbidden", { status: 403 });
}
export async function POST(req) {
  const raw = Buffer.from(await req.arrayBuffer());
  if (!verifySignature(raw,req.headers.get("x-hub-signature-256"))) return new Response("Forbidden",{ status:403 });
  let data;
  try { data = JSON.parse(raw.toString()); } catch { return new Response("Invalid JSON",{ status:400 }); }
  if (!data || typeof data !== "object" || !["page","instagram"].includes(data.object) || !Array.isArray(data.entry)) return new Response("Invalid event",{ status:400 });
  try {
    for (const entry of data.entry) {
      if (!entry?.id) continue;
      const platform = data.object === "instagram" ? "instagram" : "facebook";
      const rows=await (await collection("social_accounts")).find({status:"connected",platform,
        $or:[{id:String(entry.id)},{page_id:String(entry.id)}]},{projection:{tenant:1,platform:1,id:1}}).toArray();
      const digest = crypto.createHash("sha256").update(JSON.stringify(entry)).digest("hex");
      for (const a of rows) await enqueue(a.tenant,"event",{ platform:a.platform,account:a.id,entry },
        `event:${a.tenant}:${a.platform}:${a.id}:${digest}`);
    }
    // Forward verified events to legacy inbox/comments/automation (deduplicated via webhookLease)
    if (data.object === "page") {
      await enqueueMetaLeadBatch((await clientPromise).db("postfly"), data);
      await processFacebookEvent(data);
    } else if (data.object === "instagram") {
      await processInstagramEvent(data);
    }
    return Response.json({ received:true });
  } catch { return new Response("Persistence unavailable",{ status:503 }); }
}
