import { resolveWorkspaceAI } from "@/lib/ai/workspace";
import { generateWithProvider } from "@/lib/ai/providers.mjs";
import { analyzeReviewTopics, isSensitiveReview } from "@/lib/gmbSync.mjs";
import { buildBusinessConsistencyReport, buildLocationProfileCompleteness } from "./tools";

const POLICY_SYSTEM_GUARD = [
  "You are Postflyr's Google Business Profile Local Marketing Assistant.",
  "STRICT RULES:",
  "1. Use ONLY the authorized business facts, real reviews, and real Google performance metrics supplied in context. Never invent addresses, phone numbers, prices, credentials, or reviews.",
  "2. NEVER promise or guarantee Google Maps or Search ranking improvements.",
  "3. Keep measured metrics clearly separated from AI recommendations.",
  "4. For review replies: stay polite, concise, factual, never reveal private customer information (emails, phone numbers, account numbers, order IDs), and flag sensitive/legal/safety/billing complaints for human review.",
  "5. Never include URLs or HTML in Google Business Profile descriptions (max 750 characters).",
  "6. Never claim that a write action has already been executed — always present proposed changes for explicit user approval."
].join("\n");

function sanitizeLocationContext(location = {}) {
  return {
    locationId: location.locationId || "",
    title: location.title || "",
    primaryCategory: location.primaryCategory || location.category || "",
    additionalCategories: (location.additionalCategories || []).map((c) => c.displayName || c.name).filter(Boolean),
    description: location.description || "",
    formattedAddress: location.formattedAddress || location.address || "",
    city: location.storefrontAddress?.locality || location.city || "",
    regionCode: location.storefrontAddress?.regionCode || "",
    phone: location.primaryPhone || location.phone || "",
    website: location.websiteUri || location.website || "",
    verified: Boolean(location.verified),
    status: location.status || "unknown",
    averageRating: location.averageRating ?? null,
    totalReviewCount: location.totalReviewCount ?? 0,
    regularHoursCount: location.regularHours?.periods?.length || 0
  };
}

function buildFallbackResponse(task, { location, review, performance, reviews = [], workspaceBrand, language = "English", topic = "", prompt = "" }) {
  const loc = sanitizeLocationContext(location);
  const title = loc.title || "Your Business";
  const city = loc.city ? ` in ${loc.city}` : "";
  const category = loc.primaryCategory || "local business";

  switch (task) {
    case "completeness": {
      const audit = buildLocationProfileCompleteness(location);
      return {
        summary: `${title} profile completeness is ${audit.score}/100 (${audit.completedCount}/${audit.totalChecks} checks passed).`,
        completeness: audit,
        suggestedNextActions: audit.missingRecommendations.map((m) => m.recommendation),
        requiresApproval: false
      };
    }
    case "consistency_check": {
      const report = buildBusinessConsistencyReport(location, workspaceBrand);
      return {
        summary: report.consistent
          ? `${title} passed all NAP and Google Business Profile consistency checks.`
          : `${title} has ${report.issues.length} consistency item(s) to review before publishing updates.`,
        consistency: report,
        requiresApproval: false
      };
    }
    case "description": {
      const draft = `${title} is a dedicated ${category.toLowerCase()}${city}. We focus on dependable service, transparent communication, and tailored solutions for every customer. Contact our team${loc.phone ? ` at ${loc.phone}` : ""} or visit during business hours to learn how we can help.`.slice(0, 750);
      return {
        summary: "Drafted a Google-compliant business description (under 750 chars, no URLs). Review and approve before updating GBP.",
        draftDescription: draft,
        characterCount: draft.length,
        requiresApproval: true,
        proposedAction: {
          action: "update_business_profile",
          locationId: loc.locationId,
          updateMask: ["profile.description"],
          patch: { profile: { description: draft } }
        }
      };
    }
    case "review_reply": {
      const reviewerName = review?.reviewer?.displayName || "there";
      const rating = Number(review?.rating || 0);
      const sensitive = isSensitiveReview(review || {});
      const draft = rating >= 4
        ? `Hi ${reviewerName}, thank you for taking the time to share your feedback about ${title}. We truly appreciate your support and look forward to welcoming you again soon.`
        : `Hi ${reviewerName}, thank you for sharing your feedback with ${title}. We take your experience seriously and would like to look into this directly—please reach out to our team${loc.phone ? ` at ${loc.phone}` : ""} so we can address your concerns offline.`;
      return {
        summary: sensitive.flagged
          ? "Drafted a respectful response. Human review is strongly recommended before publishing due to sensitive/low-star feedback."
          : "Drafted an editable owner reply grounded in the customer review. Approve before posting to Google.",
        draftReply: draft,
        flaggedForHumanReview: sensitive.flagged,
        flagReasons: sensitive.reasons,
        requiresApproval: true,
        proposedAction: {
          action: "publish_review_reply",
          locationId: loc.locationId,
          reviewId: review?.reviewId || "",
          comment: draft
        }
      };
    }
    case "qa_answer": {
      const qText = String(prompt || topic || "").trim();
      const contactHint = loc.phone ? ` at ${loc.phone}` : loc.website ? ` via ${loc.website}` : "";
      const draft = `Thanks for reaching out to ${title}${city}! Regarding "${qText.slice(0, 120)}", our team is happy to help directly${contactHint} during business hours with accurate details for your visit.`.slice(0, 1000);
      return {
        summary: "Drafted a factual owner Q&A answer grounded in your Google Business Profile details. Review and approve before posting publicly.",
        draftAnswer: draft,
        draftReply: draft,
        requiresApproval: true
      };
    }
    case "offer_event_draft": {
      const postType = /event/i.test(topic || prompt) ? "EVENT" : "OFFER";
      const summaryText = topic
        ? `${title}: ${topic}. Visit us${city} or get in touch for complete details and availability.`
        : `${title} seasonal highlight${city}. Contact our team to learn more about current availability and terms.`;
      return {
        summary: `Prepared a draft Google Business ${postType} post. Review dates, terms, and CTA before publishing.`,
        draftPost: {
          topicType: postType,
          title: (topic || `${title} Featured ${postType === "EVENT" ? "Event" : "Offer"}`).slice(0, 58),
          summary: summaryText.slice(0, 1500),
          callToAction: loc.website ? { actionType: "LEARN_MORE", url: loc.website } : { actionType: "CALL" }
        },
        requiresApproval: true,
        proposedAction: {
          action: "create_post",
          locationId: loc.locationId
        }
      };
    }
    case "performance_summary": {
      const totals = performance?.totals || {};
      const hasMetrics = Object.keys(totals).length > 0;
      return {
        summary: hasMetrics
          ? `Measured Google metrics for ${title}: ${totals.TOTAL_IMPRESSIONS ?? 0} total impressions (${totals.SEARCH_IMPRESSIONS ?? 0} Search, ${totals.MAPS_IMPRESSIONS ?? 0} Maps), ${totals.WEBSITE_CLICKS ?? 0} website clicks, ${totals.CALL_CLICKS ?? 0} calls, and ${totals.BUSINESS_DIRECTION_REQUESTS ?? 0} direction requests.`
          : `No synced Google Business Profile performance data is available yet for ${title}. Run a sync or verify Business Profile Performance API access.`,
        measuredMetrics: hasMetrics ? totals : null,
        recommendations: [
          "Keep business hours, categories, and service descriptions accurate.",
          "Publish helpful local updates, offers, or events on a steady cadence.",
          "Respond promptly and respectfully to unanswered customer reviews."
        ],
        disclaimer: "AI recommendations are operational best practices and do not guarantee changes in Google Search or Maps ranking.",
        requiresApproval: false
      };
    }
    default: {
      const reviewSummary = analyzeReviewTopics(reviews);
      const audit = buildLocationProfileCompleteness(location);
      return {
        summary: `${title} (${category}${city}) has a ${audit.score}/100 completeness score and ${reviewSummary.unansweredCount} unanswered review(s). Configure a workspace AI provider (OpenAI, Gemini, or Anthropic Claude) for richer generative copywriting.`,
        completeness: audit,
        reviewSummary,
        language,
        suggestedNextActions: [
          ...audit.missingRecommendations.slice(0, 3).map((m) => m.recommendation),
          ...(reviewSummary.unansweredCount > 0 ? [`Reply to ${reviewSummary.unansweredCount} unanswered Google review(s).`] : [])
        ],
        requiresApproval: false
      };
    }
  }
}

function buildTaskPrompt(task, { location, review, reviews, performance, workspaceBrand, language, topic, prompt }) {
  const loc = sanitizeLocationContext(location);
  const reviewStats = analyzeReviewTopics(reviews || []);
  const contextBlock = JSON.stringify(
    {
      location: loc,
      profileCompleteness: buildLocationProfileCompleteness(location),
      consistency: buildBusinessConsistencyReport(location, workspaceBrand),
      reviewStats,
      ...(review
        ? {
            targetReview: {
              reviewId: review.reviewId,
              reviewer: review.reviewer?.displayName || "Customer",
              rating: review.rating,
              comment: review.comment || "(No text comment; star rating only)",
              createTime: review.createTime,
              sensitiveFlag: isSensitiveReview(review)
            }
          }
        : {}),
      ...(performance?.totals ? { measuredPerformanceTotals: performance.totals, reportingDelayNote: performance.reportingDelayNote } : {}),
      language: language || "English",
      topic: topic || "",
      userRequest: prompt || ""
    },
    null,
    2
  );

  const taskInstructions = {
    description:
      'Generate a Google Business Profile description (<= 750 chars, zero URLs/HTML, strictly factual). Return JSON: {"summary": string, "draftDescription": string, "highlights": string[]}.',
    keywords:
      'Suggest 10–15 relevant local search keywords grounded in the business category and city (do NOT promise rankings). Return JSON: {"summary": string, "keywords": [{"keyword": string, "intent": "local"|"service"|"branded", "usageTip": string}]}.',
    categories:
      'Recommend primary and up to 5 secondary Google Business Profile categories matching the business facts. Return JSON: {"summary": string, "primaryRecommendation": string, "secondaryRecommendations": string[], "rationale": string}.',
    completeness:
      'Analyze the profile completeness audit and prioritize the top improvements. Return JSON: {"summary": string, "priorityImprovements": [{"field": string, "impact": "high"|"medium", "action": string}]}.',
    content_ideas:
      'Generate 6 practical Google Business Post ideas (mixing STANDARD, OFFER, EVENT) tailored to the location. Return JSON: {"summary": string, "ideas": [{"topicType": "STANDARD"|"OFFER"|"EVENT", "title": string, "angle": string, "suggestedCta": string}]}.',
    review_reply:
      'Draft a respectful, concise owner reply grounded ONLY in targetReview and location facts. Never reveal private info or invent facts. Return JSON: {"summary": string, "draftReply": string, "tone": string, "humanReviewNote": string}.',
    qa_answer:
      'Draft a clear, helpful, strictly factual owner answer to the Google Business Profile customer question in userRequest using ONLY verified location facts. Never invent hours, prices, or promises not in context. Return JSON: {"summary": string, "draftAnswer": string}.',
    monthly_calendar:
      'Create a 4-week GBP posting calendar (1–2 posts/week, 6 posts total) with editable drafts. Return JSON: {"summary": string, "calendar": [{"week": number, "topicType": "STANDARD"|"OFFER"|"EVENT", "title": string, "summary": string, "suggestedCta": string, "imageSuggestion": string}]}.',
    offer_event_draft:
      'Draft an editable GBP OFFER or EVENT post based on topic/userRequest. Return JSON: {"summary": string, "draftPost": {"topicType": "OFFER"|"EVENT"|"STANDARD", "title": string, "summary": string, "couponCodeSuggestion": string, "termsSuggestion": string, "ctaType": string, "imageSuggestion": string}}.',
    consistency_check:
      'Summarize NAP and policy consistency findings from the context and suggest exact edits for approval. Return JSON: {"summary": string, "findings": [{"field": string, "severity": string, "recommendation": string}]}.',
    localize:
      `Translate and culturally localize the business description and a sample GBP update into ${language || "English"} without inventing facts or adding URLs to the description. Return JSON: {"summary": string, "language": string, "localizedDescription": string, "localizedPostSummary": string}.`,
    performance_summary:
      'Summarize the measuredPerformanceTotals clearly SEPARATED from AI recommendations. Never promise ranking gains. Return JSON: {"summary": string, "measuredHighlights": string[], "recommendations": string[], "disclaimer": string}.',
    next_actions:
      'Suggest the highest-value next actions for managing this location cleanly. Return JSON: {"summary": string, "nextActions": [{"title": string, "reason": string, "screen": string}]}.',
    chat:
      'Answer the userRequest using ONLY the authorized GBP context. If the user asks to modify the profile, reply to a review, or publish a post, draft the exact payload and state clearly that explicit user approval is required before execution. Return JSON: {"summary": string, "answer": string, "proposedAction": object|null, "suggestedNextActions": string[]}.'
  };

  return `${POLICY_SYSTEM_GUARD}\n\nTASK:\n${taskInstructions[task] || taskInstructions.chat}\n\nAUTHORIZED CONTEXT:\n${contextBlock}`;
}

export async function runGmbAssistant({
  db,
  organizationId,
  userId,
  task = "chat",
  location = {},
  review = null,
  reviews = [],
  performance = null,
  workspaceBrand = null,
  language = "English",
  topic = "",
  prompt = "",
  generateFn = generateWithProvider
}) {
  const aiConfig = await resolveWorkspaceAI(db, organizationId, "gmb").catch(() => null);
  const providerMeta = aiConfig
    ? {
        mode: aiConfig.mode,
        provider: aiConfig.provider,
        model: aiConfig.model
      }
    : { mode: "deterministic", provider: "built-in", model: "rule-based" };

  if (!aiConfig?.key) {
    const fallback = buildFallbackResponse(task, { location, review, reviews, performance, workspaceBrand, language, topic, prompt });
    return {
      success: true,
      task,
      aiProvider: providerMeta,
      usedFallback: true,
      ...fallback
    };
  }

  const fullPrompt = buildTaskPrompt(task, { location, review, reviews, performance, workspaceBrand, language, topic, prompt });

  try {
    const rawResult = await generateFn({
      provider: aiConfig.provider,
      model: aiConfig.model,
      key: aiConfig.key,
      baseUrl: aiConfig.baseUrl || null,
      execution: aiConfig.execution,
      fallback: aiConfig.fallback,
      prompt: fullPrompt,
      json: true
    });

    const parsed = rawResult?.structured || (typeof rawResult === "string" ? JSON.parse(rawResult) : { summary: rawResult?.text || "" });

    const writeTasks = new Set(["description", "review_reply", "qa_answer", "offer_event_draft"]);
    const sensitive = review ? isSensitiveReview(review) : { flagged: false, reasons: [] };

    return {
      success: true,
      task,
      aiProvider: { ...providerMeta, provider: rawResult?.executedProvider || providerMeta.provider,
        model: rawResult?.executedModel || providerMeta.model },
      providerFallbackUsed: Boolean(rawResult?.executedProvider && rawResult.executedProvider !== aiConfig.provider),
      usedFallback: false,
      ...parsed,
      ...(review ? { flaggedForHumanReview: sensitive.flagged, flagReasons: sensitive.reasons } : {}),
      requiresApproval: Boolean(writeTasks.has(task) || parsed?.proposedAction),
      disclaimer:
        parsed?.disclaimer ||
        "AI outputs are generated from authorized workspace data. Review and approve any changes before publishing to Google Business Profile."
    };
  } catch (err) {
    const fallback = buildFallbackResponse(task, { location, review, reviews, performance, workspaceBrand, language, topic, prompt });
    return {
      success: true,
      task,
      aiProvider: { ...providerMeta, fallbackReason: err?.message || "Provider temporarily unavailable" },
      usedFallback: true,
      ...fallback
    };
  }
}
