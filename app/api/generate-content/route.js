import { NextResponse } from "next/server";
import { generateContent } from "@/lib/gemini";
import { getUserById, isUserTrialExpired } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import clientPromise from "@/lib/mongodb";
import { businessProfile as validateBusinessProfile } from "@/lib/marketingIntelligence.mjs";

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE });
    if (auth.error) return auth.error;

    const { topic, tone, length, type, hashtagCount } = await req.json();
    const userId = auth.userId;

    if (userId) {
      const user = await getUserById(userId);
      if (user && isUserTrialExpired(user)) {
        return NextResponse.json(
          { error: "Your 5-Day Free Trial has expired. AI generation is blocked until you upgrade to a plan.", isExpired: true },
          { status: 403 }
        );
      }
    }
    if (!topic) {
      return NextResponse.json({ error: "topic required" }, { status: 400 });
    }
    const db=(await clientPromise).db("postfly");
    const profile=await db.collection("business_profiles").findOne({organizationId:auth.organizationId,approved:true});
    const businessProfile=profile ? validateBusinessProfile(profile) : null;
    const content = await generateContent({ topic, tone, length, type, hashtagCount, userId, businessProfile });
    return NextResponse.json(content);
  } catch (err) {
    console.error("Gemini Generation Error:", err);
    const status = /not configured/i.test(err?.message || "") ? 503 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
