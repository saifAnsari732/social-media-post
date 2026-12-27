/**
 * Google Business Profile Official Tool Catalog & Grounded Diagnostics
 * Zero hardcoded demo profiles or mock responses in production.
 * All write operations require explicit user approval and RBAC authorization.
 */

export const GMB_TOOL_REGISTRY = [
  // Discovery & Accounts
  { name: "sync_workspace", category: "Sync", access: "write", requiresApproval: false, description: "Sync connected Google accounts, locations, VoiceOfMerchant state, reviews, posts, and performance metrics." },
  { name: "search_existing_locations", category: "Creation", access: "read", requiresApproval: false, description: "Search Google Business listings via googleLocations:search to prevent duplicates and offer claim links." },
  { name: "list_categories", category: "Creation", access: "read", requiresApproval: false, description: "Fetch official Google Business categories for a country and language." },
  { name: "list_attributes", category: "Creation", access: "read", requiresApproval: false, description: "Fetch official category attributes from Business Information API." },
  { name: "validate_location_payload", category: "Creation", access: "read", requiresApproval: false, description: "Validate eligibility, storefront/service-area rules, and optional Google validateOnly preflight." },
  { name: "create_business_location", category: "Creation", access: "write", requiresApproval: true, description: "Create a legitimate Google Business Profile location with idempotent requestId protection." },

  // Verification
  { name: "get_verification_status", category: "Verification", access: "read", requiresApproval: false, description: "Retrieve VoiceOfMerchantState and active verifications from Google Verifications API." },
  { name: "fetch_verification_options", category: "Verification", access: "read", requiresApproval: false, description: "Fetch eligible Google verification methods (PHONE_CALL, SMS, EMAIL, ADDRESS, AUTO)." },
  { name: "start_verification", category: "Verification", access: "write", requiresApproval: true, description: "Initiate an eligible Google verification method." },
  { name: "complete_verification", category: "Verification", access: "write", requiresApproval: true, description: "Submit the real PIN received from Google to complete verification." },

  // Profile Management
  { name: "get_business_profile", category: "Profile", access: "read", requiresApproval: false, description: "Fetch full profile details and Google-suggested pending edits (getGoogleUpdated)." },
  { name: "update_business_profile", category: "Profile", access: "write", requiresApproval: true, description: "Patch authorized GBP fields using strict updateMask without overwriting unrelated fields." },
  { name: "update_location_attributes", category: "Profile", access: "write", requiresApproval: true, description: "Update supported Google location attributes with attributeMask." },
  { name: "list_media", category: "Media", access: "read", requiresApproval: false, description: "List photos and videos attached to a Google Business location." },
  { name: "upload_media", category: "Media", access: "write", requiresApproval: true, description: "Attach a hosted photo/video URL to a Google Business location." },
  { name: "delete_media", category: "Media", access: "write", requiresApproval: true, description: "Delete a media asset from a Google Business location." },

  // Posts
  { name: "list_posts", category: "Posts", access: "read", requiresApproval: false, description: "List synced and live Google Business Local Posts." },
  { name: "create_post", category: "Posts", access: "write", requiresApproval: true, description: "Publish a STANDARD, EVENT, OFFER, or ALERT post to a target Google Business location." },
  { name: "update_post", category: "Posts", access: "write", requiresApproval: true, description: "Edit an existing Google Business Local Post with updateMask." },
  { name: "delete_post", category: "Posts", access: "write", requiresApproval: true, description: "Delete an existing Google Business Local Post." },

  // Reviews
  { name: "list_reviews", category: "Reviews", access: "read", requiresApproval: false, description: "Fetch paginated reviews with rating, status, date, and recurring topic analysis." },
  { name: "publish_review_reply", category: "Reviews", access: "write", requiresApproval: true, description: "Publish or update an owner reply on a customer review (PUT /reply)." },
  { name: "delete_review_reply", category: "Reviews", access: "write", requiresApproval: true, description: "Delete an existing owner reply on a customer review (DELETE /reply)." },

  // Performance & Notifications
  { name: "get_performance", category: "Performance", access: "read", requiresApproval: false, description: "Fetch real Business Profile Performance metrics (Search/Maps impressions, calls, website clicks, directions) and search keywords." },
  { name: "get_notification_setting", category: "Notifications", access: "read", requiresApproval: false, description: "Read Google My Business Notifications Pub/Sub topic configuration." },
  { name: "update_notification_setting", category: "Notifications", access: "write", requiresApproval: true, description: "Configure Google My Business Pub/Sub notification settings." },

  // Q&A, Place Action Links, Bulk Publishing & Local SEO Audit
  { name: "list_questions", category: "Q&A", access: "read", requiresApproval: false, description: "List customer questions and owner answers for a Google Business location." },
  { name: "create_question", category: "Q&A", access: "write", requiresApproval: true, description: "Publish a proactive public FAQ question (and optional owner answer) to Google Q&A." },
  { name: "upsert_question_answer", category: "Q&A", access: "write", requiresApproval: true, description: "Publish or update an official owner answer to a Google Q&A question." },
  { name: "delete_question_answer", category: "Q&A", access: "write", requiresApproval: true, description: "Delete the owner answer on a Google Q&A question." },
  { name: "delete_question", category: "Q&A", access: "write", requiresApproval: true, description: "Delete an owner-created Google Q&A question." },
  { name: "draft_qa_answer", category: "Q&A", access: "read", requiresApproval: false, description: "Generate an editable AI draft answer for a Google Q&A customer question." },
  { name: "list_place_action_links", category: "Action Links", access: "read", requiresApproval: false, description: "List booking, appointment, order, and shopping Place Action links on a location." },
  { name: "create_place_action_link", category: "Action Links", access: "write", requiresApproval: true, description: "Add a direct booking or action link to Google Search & Maps." },
  { name: "delete_place_action_link", category: "Action Links", access: "write", requiresApproval: true, description: "Remove a Place Action link from a Google Business location." },
  { name: "bulk_create_posts", category: "Posts", access: "write", requiresApproval: true, description: "Publish a STANDARD, OFFER, or EVENT post across up to 25 authorized locations with per-location idempotency." },
  { name: "get_local_seo_audit", category: "SEO Audit", access: "read", requiresApproval: false, description: "Compute a deterministic Local SEO completeness and activity scorecard for a location." }
];

export function buildLocationProfileCompleteness(location = {}) {
  const checks = [
    {
      key: "title",
      label: "Business name",
      passed: Boolean(String(location.title || "").trim()),
      weight: 10,
      recommendation: "Add your official real-world business name."
    },
    {
      key: "category",
      label: "Primary category",
      passed: Boolean(String(location.primaryCategory || location.category || "").trim()),
      weight: 15,
      recommendation: "Choose the most specific Google primary business category."
    },
    {
      key: "description",
      label: "Business description (≥100 chars)",
      passed: String(location.description || "").trim().length >= 100,
      weight: 15,
      recommendation: "Write a clear 250–750 character description covering your services and service area without URLs or promotional hype."
    },
    {
      key: "phone",
      label: "Primary phone number",
      passed: Boolean(String(location.primaryPhone || location.phone || "").trim()),
      weight: 10,
      recommendation: "Add a direct local business phone number customers can call."
    },
    {
      key: "website",
      label: "Website URL",
      passed: Boolean(String(location.websiteUri || location.website || "").trim()),
      weight: 10,
      recommendation: "Link your official HTTPS business website."
    },
    {
      key: "address_or_area",
      label: "Storefront address or service area",
      passed: Boolean(
        String(location.formattedAddress || location.address || "").trim() ||
        location.serviceArea?.places?.placeInfos?.length
      ),
      weight: 15,
      recommendation: "Provide either a verified storefront address or accurate service areas."
    },
    {
      key: "hours",
      label: "Regular business hours",
      passed: Boolean(
        location.regularHours?.periods?.length ||
        (Array.isArray(location.regularHours) && location.regularHours.length)
      ),
      weight: 15,
      recommendation: "Publish accurate weekly opening hours and holiday special hours."
    },
    {
      key: "verified",
      label: "Google VoiceOfMerchant verification",
      passed: Boolean(location.verified),
      weight: 10,
      recommendation: "Complete Google Business verification so your updates appear publicly on Search & Maps."
    }
  ];

  const score = checks.reduce((sum, item) => sum + (item.passed ? item.weight : 0), 0);
  const missing = checks.filter((c) => !c.passed);

  return {
    score,
    maxScore: 100,
    completedCount: checks.length - missing.length,
    totalChecks: checks.length,
    checks,
    missingRecommendations: missing.map((m) => ({ key: m.key, label: m.label, recommendation: m.recommendation }))
  };
}

export function buildBusinessConsistencyReport(location = {}, workspaceBrand = null) {
  const issues = [];
  const passed = [];

  const gbpTitle = String(location.title || "").trim();
  const gbpDesc = String(location.description || "").trim();
  const gbpWebsite = String(location.websiteUri || location.website || "").trim();
  const gbpPhone = String(location.primaryPhone || location.phone || "").trim();

  if (gbpDesc.length > 750) {
    issues.push({ severity: "high", field: "description", message: "Description exceeds Google's 750-character limit." });
  } else if (/(https?:\/\/|<\/?[a-z]+>)/i.test(gbpDesc)) {
    issues.push({ severity: "high", field: "description", message: "Description contains a URL or HTML tag, which violates Google Business Profile guidelines." });
  } else if (gbpDesc) {
    passed.push("Description complies with length and no-URL guidelines.");
  }

  if (gbpWebsite && !gbpWebsite.startsWith("https://")) {
    issues.push({ severity: "medium", field: "websiteUri", message: "Website does not use HTTPS. Updating to https:// improves customer trust." });
  } else if (gbpWebsite) {
    passed.push("Website uses HTTPS.");
  }

  if (!gbpPhone) {
    issues.push({ severity: "medium", field: "phoneNumbers", message: "No primary phone number configured on Google Business Profile." });
  } else {
    passed.push("Primary phone number is set.");
  }

  if (workspaceBrand) {
    const brandName = String(workspaceBrand.businessName || workspaceBrand.brandName || "").trim();
    const brandWebsite = String(workspaceBrand.website || "").trim();
    if (brandName && gbpTitle && !gbpTitle.toLowerCase().includes(brandName.toLowerCase()) && !brandName.toLowerCase().includes(gbpTitle.toLowerCase())) {
      issues.push({
        severity: "medium",
        field: "title",
        message: `GBP business name ("${gbpTitle}") differs from Postflyr workspace business name ("${brandName}"). Confirm NAP consistency.`
      });
    } else if (brandName) {
      passed.push("Business name aligns with workspace brand profile.");
    }

    if (brandWebsite && gbpWebsite) {
      try {
        const gHost = new URL(gbpWebsite).hostname.replace(/^www\./, "");
        const bHost = new URL(brandWebsite.startsWith("http") ? brandWebsite : `https://${brandWebsite}`).hostname.replace(/^www\./, "");
        if (gHost !== bHost) {
          issues.push({
            severity: "medium",
            field: "websiteUri",
            message: `GBP website host (${gHost}) differs from workspace website (${bHost}).`
          });
        } else {
          passed.push("Website domain matches workspace brand profile.");
        }
      } catch {}
    }
  }

  if (location.hasPendingEdits || location.metadata?.hasPendingEdits) {
    issues.push({
      severity: "info",
      field: "pendingEdits",
      message: "Google currently has pending edits or automated updates awaiting review."
    });
  }

  return {
    consistent: issues.filter((i) => i.severity !== "info").length === 0,
    issues,
    passed
  };
}
