import clientPromise from "@/lib/mongodb";
import {
  authorizedBusinessCall,
  createLocalPost,
  deleteLocalPost,
  validateLocalPostPayload
} from "@/lib/googleBusiness.mjs";
import {
  recordGmbAuditLog,
  refreshGoogleAccountToken,
  resolveAuthorizedGmbLocation
} from "@/lib/gmbSync.mjs";

/**
 * Publishes a Google Business Profile Local Post via official My Business v4 API.
 * Never reports success unless Google confirms the created resource name.
 * Marks network timeout / 5xx as unconfirmed so schedulers never blindly duplicate posts.
 */
export async function postToGmb({
  account,
  title = "",
  description = "",
  mediaUrl = "",
  isVideo = false,
  gmbOptions = {},
  organizationId = null,
  userId = null,
  requestFn = undefined,
  refreshFn = undefined
}) {
  const db = (await clientPromise).db("postfly");
  const orgId = organizationId || account?.organizationId || account?.userId || userId;
  const auth = { organizationId: orgId, userId: userId || account?.userId };

  let targetLocation = null;
  const locationId = gmbOptions?.locationIds?.[String(account._id)] || gmbOptions?.locationId;
  if (locationId) {
    const resolved = await resolveAuthorizedGmbLocation(db, auth, locationId, {
      requireWrite: true,
      preferredAccountDbId: String(account._id)
    });
    if (String(resolved.accountDoc._id) !== String(account._id))
      return { success: false, error: "This location belongs to a different Google Business connection." };
    targetLocation = resolved.locationDoc;
  } else {
    return { success: false, error: "Select a Google Business location before publishing." };
  }

  if (!targetLocation?.accountId || !targetLocation?.locationId) {
    return {
      success: false,
      error: "No synced Google Business Profile location found for this account. Open Google Business Profile and sync or select a location first."
    };
  }

  const summaryParts = [
    gmbOptions?.summary,
    !gmbOptions?.summary && title && description ? `${title}\n\n${description}` : null,
    !gmbOptions?.summary ? (description || title) : null
  ].filter(Boolean);
  const summary = String(summaryParts[0] || "").trim();

  const postPayload = {
    topicType: gmbOptions?.topicType || "STANDARD",
    languageCode: gmbOptions?.languageCode || "en",
    summary,
    ...(gmbOptions?.callToAction ? { callToAction: gmbOptions.callToAction } : {}),
    ...(gmbOptions?.event ? { event: gmbOptions.event } : {}),
    ...(gmbOptions?.offer ? { offer: gmbOptions.offer } : {}),
    ...(mediaUrl
      ? {
          media: [
            {
              mediaFormat: isVideo ? "VIDEO" : "PHOTO",
              sourceUrl: mediaUrl
            }
          ]
        }
      : {})
  };

  const validation = validateLocalPostPayload(postPayload);
  if (!validation.valid) {
    return { success: false, error: validation.errors[0], validationErrors: validation.errors };
  }

  const refresh = refreshFn || ((acc) => refreshGoogleAccountToken(acc, { db }));

  try {
    const { result } = await authorizedBusinessCall(account, refresh, (token) =>
      createLocalPost(token, targetLocation.accountId, targetLocation.locationId, postPayload, requestFn)
    );

    const created = result?.post;
    if (!created?.name) {
      const err = new Error("Google Business API did not confirm the created post resource. Check GBP before retrying.");
      err.unconfirmed = true;
      throw err;
    }

    const postId = String(created.name).split("/").pop();
    const nowIso = new Date().toISOString();
    await db.collection("gmb_posts").updateOne(
      { organizationId: orgId, locationId: targetLocation.locationId, postId },
      {
        $set: {
          organizationId: orgId,
          accountDbId: String(account._id),
          accountId: targetLocation.accountId,
          locationId: targetLocation.locationId,
          locationTitle: targetLocation.title || "",
          postId,
          name: created.name,
          topicType: created.topicType || postPayload.topicType,
          summary: created.summary || summary,
          languageCode: created.languageCode || postPayload.languageCode,
          callToAction: created.callToAction || postPayload.callToAction || null,
          event: created.event || postPayload.event || null,
          offer: created.offer || postPayload.offer || null,
          media: created.media || [],
          state: created.state || "LIVE",
          searchUrl: created.searchUrl || null,
          createTime: created.createTime || nowIso,
          updateTime: created.updateTime || nowIso,
          syncedAt: nowIso
        },
        $setOnInsert: { firstSeenAt: nowIso }
      },
      { upsert: true }
    );

    await recordGmbAuditLog(db, {
      organizationId: orgId,
      userId: auth.userId,
      action: "publish_local_post",
      locationId: targetLocation.locationId,
      accountId: targetLocation.accountId,
      status: "success",
      after: { postName: created.name, topicType: created.topicType, state: created.state }
    });

    return {
      success: true,
      id: created.name,
      postId,
      locationId: targetLocation.locationId,
      locationTitle: targetLocation.title,
      url: created.searchUrl || null,
      state: created.state || "LIVE",
      warnings: result?.warnings || []
    };
  } catch (err) {
    await recordGmbAuditLog(db, {
      organizationId: orgId,
      userId: auth.userId,
      action: "publish_local_post",
      locationId: targetLocation.locationId,
      accountId: targetLocation.accountId,
      status: err?.uncertainDelivery || err?.unconfirmed ? "unconfirmed" : "failed",
      error: err?.message
    });
    if (err?.uncertainDelivery || err?.unconfirmed) {
      const wrapped = new Error(
        "Google Business API did not respond before timeout. Verify whether the post appeared in Google Business Profile before retrying to avoid duplicates."
      );
      wrapped.unconfirmed = true;
      throw wrapped;
    }
    return { success: false, error: err?.message || "Failed to publish Google Business post." };
  }
}

export async function deleteGmbPost({ account, postName, requestFn = undefined, refreshFn = undefined }) {
  const db = (await clientPromise).db("postfly");
  const refresh = refreshFn || ((acc) => refreshGoogleAccountToken(acc, { db }));
  await authorizedBusinessCall(account, refresh, (token) => deleteLocalPost(token, postName, requestFn));
  await db.collection("gmb_posts").deleteOne({ name: postName });
  return { success: true, platform: "gmb", id: postName };
}
