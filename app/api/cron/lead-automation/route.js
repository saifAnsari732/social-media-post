import { timingSafeEqual } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { processLeadAutomation } from "@/lib/leadAutomation.mjs";
export const dynamic="force-dynamic";
export const maxDuration=120;
export async function GET(req) {
  const expected=process.env.CRON_SECRET ? Buffer.from("Bearer "+process.env.CRON_SECRET) : null;
  const supplied=Buffer.from(req.headers.get("authorization") || "");
  if (!expected || expected.length!==supplied.length || !timingSafeEqual(expected,supplied))
    return Response.json({error:"Unauthorized."},{status:401});
  const db=(await clientPromise).db("postfly");
  return Response.json({processed:await processLeadAutomation(db,Date.now()+90000)});
}
