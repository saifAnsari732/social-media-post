import clientPromise from "../lib/mongodb.js";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
const client=await clientPromise;
try {
  const db=client.db("postfly");
  await Promise.all([
    db.collection("social_cache").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("social_accounts").createIndex({tenant:1,platform:1,id:1},{unique:true}),
    db.collection("social_accounts").createIndex({platform:1,page_id:1,status:1}),
    db.collection("social_jobs").createIndex({status:1,available_at:1}),
    db.collection("social_jobs").createIndex({status:1,leaseUntil:1}),
    db.collection("social_posts").createIndex({tenant:1,platform:1,account:1,published_at:-1}),
    db.collection("social_comments").createIndex({tenant:1,platform:1,account:1,created_at:-1}),
    db.collection("social_conversations").createIndex({tenant:1,platform:1,account:1,updated_at:-1}),
    db.collection("social_messages").createIndex({tenant:1,platform:1,account:1,conversation:1,created_at:-1}),
    db.collection("business_profiles").createIndex({organizationId:1},{unique:true}),
    db.collection("marketing_controls").createIndex({organizationId:1},{unique:true}),
    db.collection("crm_leads").createIndex({organizationId:1,id:1},{unique:true}),
    db.collection("crm_leads").createIndex({organizationId:1,updatedAt:-1,id:1}),
    db.collection("crm_leads").createIndex({organizationId:1,followUpAt:1,id:1}),
    db.collection("crm_leads").createIndex({organizationId:1,emailHash:1}),
    db.collection("auth_rate_limits").createIndex({expiresAt:1},{expireAfterSeconds:0}),
    db.collection("crm_leads").createIndex({"pendingAutomation.id":1,automationLeaseUntil:1}),
    db.collection("lead_automation_rules").createIndex({organizationId:1,enabled:1,trigger:1}),
    db.collection("workspace_notifications").createIndex({organizationId:1,userId:1,createdAt:-1}),
    db.collection("users").createIndex({firebaseUid:1},{unique:true,partialFilterExpression:{firebaseUid:{$type:"string"}}})
  ]);
} finally { await client.close(); }
