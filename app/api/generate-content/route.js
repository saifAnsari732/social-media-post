import { guardAIRequest } from "@/lib/ai/requestGuard.mjs";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import clientPromise from "@/lib/mongodb";
import { businessProfile as validateBusinessProfile } from "@/lib/marketingIntelligence.mjs";
import { resolveWorkspaceAI } from "@/lib/ai/workspace";
import { generateWithProvider } from "@/lib/ai/providers.mjs";
import { parseAIImage } from "@/lib/ai/image.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";

export async function POST(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  if (!isTrustedAppOrigin(req)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const { topic, tone, length, type, hashtagCount, platform, brief, image } = (await req.json().catch(() => null)) || {};
    if (typeof topic !== "string" || !topic.trim() || topic.length > 12000)
      return NextResponse.json({ error: "A topic up to 12000 characters is required." }, { status: 400 });
    try { parseAIImage(image); } catch (e) { return NextResponse.json({ error: e.message }, { status: 400 }); }
    const cleanBrief = {};
    for (const field of ["objective", "audience", "language", "keywords", "offer"]) {
      if (brief?.[field] != null && (typeof brief[field] !== "string" || brief[field].length > 300))
        return NextResponse.json({ error: "Invalid creative brief." }, { status: 400 });
      if (brief?.[field]) cleanBrief[field] = brief[field];
    }
    const db = (await clientPromise).db("postfly");
    const profile = await db.collection("business_profiles").findOne({ organizationId: auth.organizationId, approved: true });
    const denied = await guardAIRequest(db, auth, "generation", req.headers);
    if (denied) return Response.json({ error: denied.error }, { status: denied.status });
    const ai = await resolveWorkspaceAI(db, auth.organizationId, "composer");
    const count = Number.isSafeInteger(hashtagCount) ? Math.min(30, Math.max(0, hashtagCount)) : 15;
    const prompt = JSON.stringify({
      instruction: type === "enhance_prompt" ? "Improve the topic. Return JSON with enhancedPrompt." :
        "Write editable social media copy for the selected channel. Return JSON with title, description (the ready-to-edit caption), hashtags (array of strings without #), hook, callToAction, keywords (array of strings), and altText (only for a supplied image). Use only approved facts. Follow platform limits. For YouTube give a searchable title, video description and keywords. For Google Business write a concise local post.",
      promptVersion: "composer-v3", topic, tone: typeof tone === "string" ? tone.slice(0, 100) : "engaging",
      length: typeof length === "string" ? length.slice(0, 32) : "long",
      hashtagCount: count, platform: typeof platform === "string" ? platform.slice(0, 100) : null,
      brief: cleanBrief, approvedBusinessContext: profile ? validateBusinessProfile(profile) : null
    });
    const result = await generateWithProvider({ ...ai, prompt, image, json: true, signal: req.signal });
    const v = result.structured;
    if (!v || typeof v !== "object") return NextResponse.json({ error: "AI returned an invalid response." }, { status: 502 });
    if (type === "enhance_prompt" ? typeof v.enhancedPrompt !== "string" :
      typeof v.title !== "string" || typeof v.description !== "string" || !Array.isArray(v.hashtags) || !v.hashtags.every(t => typeof t === "string"))
      return NextResponse.json({ error: "AI returned an incomplete response." }, { status: 502 });
    await db.collection("ai_provider_audit").insertOne({ organizationId: auth.organizationId, actor: auth.userId,
      action: "generate", provider: result.executedProvider, model: result.executedModel, promptVersion: "composer-v3", usage: result.usage, at: new Date() });
    return NextResponse.json(type === "enhance_prompt" ? { enhancedPrompt: v.enhancedPrompt.trim() } :
      { title: v.title, description: v.description,
        hook: typeof v.hook === "string" ? v.hook.slice(0, 300) : "",
        callToAction: typeof v.callToAction === "string" ? v.callToAction.slice(0, 300) : "",
        altText: image && typeof v.altText === "string" ? v.altText.slice(0, 1000) : "",
        keywords: Array.isArray(v.keywords) ? v.keywords.filter(k => typeof k === "string").slice(0, 20).map(k => k.slice(0, 100)) : [],
        hashtags: v.hashtags.slice(0, count).map(t => t.replace(/^#/, "").trim()).filter(Boolean) });
  } catch (err) {
    const status = /monthly AI request limit/i.test(err.message || "") ? 429 : /not configured|Configure an active/i.test(err.message || "") ? 503 : 502;
    return NextResponse.json({ error: status === 429 ? "Workspace monthly AI request limit reached." :
      status === 503 ? "Configure an AI provider in Settings." : "AI generation failed. Check provider settings." }, { status });
  }
}
