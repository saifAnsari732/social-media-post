import { randomUUID } from "node:crypto";

const adminRoles = new Set(["admin", "super_admin", "super admin", "platform_security_admin", "platform security admin", "support_admin", "support admin", "billing_admin", "billing admin"]);
const problem = (message, status = 409) => Object.assign(new Error(message), { status });

export async function clientDeletionPreview(db, userId, actorId) {
  if (typeof userId !== "string" || !userId || userId.length > 150) throw problem("Invalid client ID.", 400);
  if (userId === actorId) throw problem("You cannot delete your own account.", 403);
  const user = await db.collection("users").findOne({ userId });
  if (!user) throw problem("Client not found.", 404);
  if (adminRoles.has(String(user.role || "").trim().toLowerCase())) throw problem("Platform administrator accounts cannot be deleted here.", 403);
  const organizations = await db.collection("organizations").find({ ownerUserId: userId }).toArray();
  const ids = organizations.map(o => o.organizationId);
  const shared = await db.collection("organization_memberships").findOne({ organizationId: { $in: ids }, userId: { $ne: userId }, status: { $ne: "removed" } });
  if (shared) throw problem("An owned workspace has other members. Transfer ownership or remove its members before deleting this client.");
  const foreign = await db.collection("organization_memberships").findOne({ userId, organizationId: { $nin: ids }, status: { $ne: "removed" } });
  if (foreign) throw problem("Remove this client from other workspaces before deleting the account.");
  return { user, organizations };
}

// Durable progress survives Firebase/network failures. Only one request may run.
export async function deleteClient({ db, userId, actorId, confirmation, deleteFirebaseUser, deleteOrganization }) {
  if (confirmation !== `DELETE ${userId}`) throw problem("Type the exact deletion confirmation.", 400);
  if (userId === actorId) throw problem("You cannot delete your own account.", 403);
  const jobs = db.collection("client_deletions");
  const existing = await jobs.findOne({ _id: userId });
  if (existing?.status === "completed") return { deleted: true, alreadyCompleted: true };
  if (existing?.cleanupComplete && !await db.collection("users").findOne({ userId })) {
    await jobs.updateOne({ _id: userId }, { $set: { status: "completed", completedAt: new Date() } });
    return { deleted: true, alreadyCompleted: true };
  }
  const { user, organizations } = await clientDeletionPreview(db, userId, actorId);
  const now = new Date(), lease = randomUUID();
  await jobs.updateOne({ _id: userId }, { $setOnInsert: { status: "pending", createdAt: now, actorId } }, { upsert: true });
  const job = await jobs.findOneAndUpdate({ _id: userId, $or: [{ status: { $in: ["pending", "failed"] } }, { status: "running", leaseUntil: { $lt: now } }] },
    { $set: { status: "running", lease, leaseUntil: new Date(Date.now() + 600000), updatedAt: now } }, { returnDocument: "after" });
  if (!job) throw problem("Deletion is already running. Refresh the client list shortly.");
  const checkpoint = async fields => {
    const result = await jobs.updateOne({ _id: userId, lease, status: "running" }, { $set: { ...fields, updatedAt: new Date(), leaseUntil: new Date(Date.now() + 600000) } });
    if (!result.matchedCount) throw problem("Deletion lease expired. Retry from the client list.");
  };
  try {
    const locked = await db.collection("users").updateOne({ userId, role: user.role ?? { $exists: false } }, { $set: { status: "Blocked", deletionPending: true } });
    if (!locked.matchedCount) throw problem("Client permissions changed during preview. Refresh before deleting.");
    const ids = organizations.map(o => o.organizationId);
    await db.collection("organizations").updateMany({ organizationId: { $in: ids } }, { $set: { status: "Suspended", deletionPending: true } });
    await db.collection("workspace_invites").updateMany({ organizationId: { $in: ids }, status: { $in: ["pending", "accepting"] } }, { $set: { status: "cancelled" } });
    await db.collection("sessions").deleteMany({ userId });
    await db.collection("refresh_tokens").deleteMany({ userId });
    // Recheck after disabling workspaces to catch an invitation accepted during preview.
    await clientDeletionPreview(db, userId, actorId);
    if (user.firebaseUid && !job.firebaseDeleted) {
      try { await deleteFirebaseUser(user.firebaseUid); }
      catch (error) { if (error.code !== "auth/user-not-found") throw error; }
    }
    await checkpoint({ firebaseDeleted: true });
    for (const org of organizations) {
      await checkpoint({ currentOrganization: org.organizationId });
      await deleteOrganization(org.organizationId, { actorUserId: actorId, reason: "Confirmed Super Admin client deletion" });
    }
    // Legacy user-owned records must never match another explicit organization.
    for (const name of ["accounts", "posts", "comments", "conversations", "rules", "settings", "ad_accounts", "ad_campaigns"])
      await db.collection(name).deleteMany({ userId, organizationId: { $exists: false } });
    // A workspace created by an already in-flight request must not be orphaned.
    const remaining = await clientDeletionPreview(db, userId, actorId);
    if (remaining.organizations.length) throw problem("Workspace ownership changed during cleanup. Retry deletion to clean the remaining workspace.");
    await db.collection("organization_memberships").deleteMany({ userId });
    await checkpoint({ cleanupComplete: true });
    await db.collection("users").deleteOne({ userId, deletionPending: true });
    await checkpoint({ status: "completed", completedAt: new Date() });
    return { deleted: true, deletedOrganizations: organizations.length };
  } catch (error) {
    await jobs.updateOne({ _id: userId, lease, status: "running" }, { $set: { status: "failed", updatedAt: new Date() }, $unset: { leaseUntil: "" } });
    if (error.status) throw error;
    throw problem("Cleanup incomplete. The client remains blocked. Retry deletion to resume safely.", 503);
  }
}
