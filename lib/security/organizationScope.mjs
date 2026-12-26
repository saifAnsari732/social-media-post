// Legacy documents without an organization belong only to their creator's primary workspace.
export async function organizationScope(db, userId, organizationId) {
  if (!organizationId) throw new Error("Organization scope required.");
  if (!userId) return { organizationId };
  const user = await db.collection("users").findOne({ userId }, { projection: { organizationId: 1 } });
  const primary = user?.organizationId || (user ? `org_${userId.replace(/^usr_/, "")}` : null);
  return primary === organizationId
    ? { $or: [{ organizationId }, { userId, organizationId: { $exists: false } }] }
    : { organizationId };
}
