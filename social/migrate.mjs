import clientPromise from "../lib/mongodb.js";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
const client=await clientPromise;
try {
  const db=client.db("postfly");
  // Safely deduplicate any pre-existing duplicate (organizationId, platform, providerAccountId) docs before unique index creation
  const dupGroups = await db.collection("accounts").aggregate([
    { $match: { organizationId: { $exists: true, $type: "string" }, providerAccountId: { $exists: true, $type: "string" } } },
    { $sort: { updatedAt: -1, tokenRefreshedAt: -1, connectedAt: -1, _id: -1 } },
    { $group: { _id: { organizationId: "$organizationId", platform: "$platform", providerAccountId: "$providerAccountId" }, ids: { $push: "$_id" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }
  ]).toArray();
  for (const g of dupGroups) {
    const staleIds = g.ids.slice(1);
    if (staleIds.length) {
      await db.collection("accounts").deleteMany({ _id: { $in: staleIds } });
    }
  }
  await Promise.all([
    db.collection("social_cache").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("social_accounts").createIndex({tenant:1,platform:1,id:1},{unique:true}),
    db.collection("social_accounts").createIndex({platform:1,page_id:1,status:1}),
    db.collection("social_jobs").createIndex({status:1,available_at:1}),
    db.collection("social_jobs").createIndex({status:1,leaseUntil:1}),
    db.collection("social_posts").createIndex({tenant:1,platform:1,account:1,published_at:-1}),
    db.collection("social_posts").createIndex({tenant:1,published_at:-1}),
    db.collection("social_comments").createIndex({tenant:1,platform:1,account:1,created_at:-1}),
    db.collection("social_conversations").createIndex({tenant:1,platform:1,account:1,updated_at:-1}),
    db.collection("social_messages").createIndex({tenant:1,platform:1,account:1,conversation:1,created_at:-1}),
    db.collection("business_profiles").createIndex({organizationId:1},{unique:true}),
    db.collection("marketing_controls").createIndex({organizationId:1},{unique:true}),
    db.collection("crm_leads").createIndex({organizationId:1,id:1},{unique:true}),
    db.collection("meta_lead_page_links").createIndex({pageId:1,state:1}),
    db.collection("meta_lead_jobs").createIndex({status:1,availableAt:1}),
    db.collection("meta_lead_jobs").createIndex({status:1,leaseUntil:1}),
    db.collection("meta_lead_jobs").createIndex({organizationId:1,createdAt:-1}),
    db.collection("crm_leads").createIndex({organizationId:1,updatedAt:-1,id:1}),
    db.collection("crm_leads").createIndex({organizationId:1,followUpAt:1,id:1}),
    db.collection("crm_leads").createIndex({organizationId:1,emailHash:1}),
    db.collection("auth_rate_limits").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("ai_request_limits").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("workspace_ai_settings").createIndex({organizationId:1},{unique:true}),
    db.collection("onboarding_progress").createIndex({organizationId:1,userId:1},{unique:true}),
    db.collection("workspace_ai_slots").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("media_assets").createIndex({organizationId:1,createdAt:-1}),
    db.collection("workspace_templates").createIndex({organizationId:1,createdAt:-1}),
    db.collection("media_upload_intents").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("media_upload_limits").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("media_hidden").createIndex({organizationId:1}),
    db.collection("crm_leads").createIndex({"pendingAutomation.id":1,automationLeaseUntil:1}),
    db.collection("lead_automation_rules").createIndex({organizationId:1,enabled:1,trigger:1}),
    db.collection("workspace_notifications").createIndex({organizationId:1,userId:1,createdAt:-1}),
    db.collection("users").createIndex({firebaseUid:1},{unique:true,partialFilterExpression:{firebaseUid:{$type:"string"}}}),
    db.collection("webhook_event_dedup").createIndex({createdAt:1},{expireAfterSeconds:2592000}),
    db.collection("razorpay_webhook_events").createIndex({eventId:1},{unique:true}),
    db.collection("gmb_locations").createIndex({organizationId:1,locationId:1},{unique:true}),
    db.collection("gmb_locations").createIndex({organizationId:1,accountDbId:1}),
    db.collection("gmb_locations").createIndex({organizationId:1,accountDbIds:1}),
    db.collection("gmb_reviews").createIndex({organizationId:1,locationId:1,reviewId:1},{unique:true}),
    db.collection("gmb_reviews").createIndex({organizationId:1,updateTime:-1}),
    db.collection("gmb_posts").createIndex({organizationId:1,locationId:1,postId:1},{unique:true}),
    db.collection("gmb_posts").createIndex({organizationId:1,createTime:-1}),
    db.collection("gmb_performance").createIndex({organizationId:1,locationId:1,periodKey:1},{unique:true}),
    db.collection("gmb_sync_jobs").createIndex({status:1,availableAt:1}),
    db.collection("gmb_sync_jobs").createIndex({status:1,leaseUntil:1}),
    db.collection("gmb_sync_jobs").createIndex({organizationId:1,dedupeKey:1}),
    db.collection("gmb_audit_logs").createIndex({organizationId:1,createdAt:-1}),
    db.collection("gmb_settings").createIndex({organizationId:1},{unique:true}),
    db.collection("gmb_idempotency").createIndex({organizationId:1,scope:1,key:1},{unique:true}),
    db.collection("gmb_idempotency").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("gmb_questions_cache").createIndex({organizationId:1,locationId:1},{unique:true}),
    db.collection("gmb_action_links_cache").createIndex({organizationId:1,locationId:1},{unique:true}),
    db.collection("content_safety_jobs").createIndex({organizationId:1,userId:1}),
    db.collection("content_safety_credits").createIndex({organizationId:1}),
    db.collection("marketing_campaign_plans").createIndex({organizationId:1,updatedAt:-1}),
    db.collection("marketing_credit_usage").createIndex({organizationId:1,period:1}),
    db.collection("marketing_daily_jobs").createIndex({organizationId:1,day:1}),
    db.collection("workspace_ai_usage").createIndex({organizationId:1,period:1}),
    db.collection("workspace_invites").createIndex({organizationId:1,status:1,expiresAt:1}),
    db.collection("accounts").createIndex(
      { organizationId: 1, platform: 1, providerAccountId: 1 },
      {
        unique: true,
        partialFilterExpression: {
          organizationId: { $exists: true, $type: "string" },
          providerAccountId: { $exists: true, $type: "string" }
        }
      }
    ),
    db.collection("settings").createIndex({organizationId:1})
  ]);
} finally { await client.close(); }
