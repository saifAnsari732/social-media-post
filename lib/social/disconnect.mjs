// A Meta connection is represented in both the social workspace and the legacy
// publisher. Disconnect both representations so a removed destination cannot publish.
export async function disconnectMetaDestination(db, { organizationId, platform, providerAccountId }) {
  if (!organizationId || !["facebook", "instagram"].includes(platform) ||
      typeof providerAccountId !== "string" || !providerAccountId) {
    throw new Error("A scoped Meta destination is required.");
  }
  const publisher = await db.collection("accounts").deleteMany({
    organizationId, platform, providerAccountId, source: "social_oauth"
  });
  const social = await db.collection("social_accounts").deleteOne({
    tenant: organizationId, platform, id: providerAccountId
  });
  return { publisher: publisher.deletedCount, social: social.deletedCount };
}
