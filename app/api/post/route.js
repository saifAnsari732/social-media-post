import { bindGmbLocations } from "@/lib/gmbPostTargets.mjs";
import { mediaUploadError, allowsTextOnly } from "@/lib/postMedia.mjs";
import { NextResponse } from "next/server";
import { getAccounts, addPost, getPosts, updatePost, deletePost, getPostById, getUserById } from "@/lib/db";
import { serverCache } from "@/lib/cache";
import { postToYouTube } from "@/lib/platforms/youtube";
import { postToFacebook } from "@/lib/platforms/facebook";
import { postToInstagram } from "@/lib/platforms/instagram";
import { postToTwitter } from "@/lib/platforms/twitter";
import { postToLinkedIn } from "@/lib/platforms/linkedin";
import { postToThreads } from "@/lib/platforms/threads";
import { postToPinterest } from "@/lib/platforms/pinterest";
import { postToGmb } from "@/lib/platforms/gmb";
import { deletePostFromPlatform } from "@/lib/platforms/deletePostFromPlatform";
import { formatImageKitUrl } from "@/lib/imagekit";
import clientPromise from "@/lib/mongodb";
import { digest,scanFingerprint,brandProjection,readMedia,publishingScanDecision,MAX_SCAN_BYTES } from "@/lib/contentSafety.mjs";
import { requireAuth, getWorkspaceBillingUser } from "@/lib/security/session";
import { workspaceAccess } from "@/lib/billing/accessPolicy.mjs";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { assertTenantOwnership } from "@/lib/security/tenant";
import { approvedMediaUrl } from "@/lib/contentSafety.mjs";
import { claimDuePost,dispatchAuthorized,futureDate,settleDispatch,publicationStatus } from "@/lib/scheduledPublishing.mjs";
import { randomUUID } from "node:crypto";
import { sanitizeAccountForClient } from "@/lib/security/socialIntegration";
import { hasRetiredDestination,isActiveSocialPlatform } from "@/lib/socialPlatforms.mjs";
import { assertSafeExternalUrlWithDns } from "@/lib/security/crypto";
import { listWorkspacePosts, findWorkspacePost } from "@/lib/security/workspacePosts";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const userId = auth.userId;

    const url = new URL(req.url);
    const forceFresh = url.searchParams.has("t") || url.searchParams.has("fresh");
    const cacheKey = `posts:${auth.organizationId}:${userId}`;

    if (!forceFresh) {
      const cachedPosts = serverCache.get(cacheKey);
      if (cachedPosts) {
        return NextResponse.json(cachedPosts, {
          headers: {
            "Cache-Control": "private, no-cache, no-store, must-revalidate",
            "X-Cache-Status": "HIT"
          }
        });
      }
    }

    const [posts, accounts] = await Promise.all([
      listWorkspacePosts(auth),
      getAccounts(userId, auth.organizationId)
    ]);
    
    // Map account details (name, platform) onto posts
    const accountMap = {};
    accounts.forEach(acc => {
      const idStr = acc._id ? acc._id.toString() : "";
      const pId = acc.providerAccountId || "";
      const nameKey = (acc.name || "").toLowerCase().trim();
      const platKey = (acc.platform || "").toLowerCase().trim();

      const details = {
        id: idStr,
        name: acc.name || acc.platform || "Social Channel",
        platform: acc.platform || "general"
      };

      if (idStr) accountMap[idStr] = details;
      if (pId) accountMap[pId] = details;
      if (nameKey) accountMap[nameKey] = details;
      if (platKey && !accountMap[platKey]) accountMap[platKey] = details;
    });

    const enrichedPosts = posts.map(post => {
      let channelDetails = (post.accountIds || []).map(id => {
        const idStr = String(id).trim();
        const base = accountMap[idStr] || accounts.find(a =>
          a._id?.toString() === idStr ||
          a.providerAccountId === idStr ||
          (a.name && a.name.toLowerCase().trim() === idStr.toLowerCase()) ||
          a.platform?.toLowerCase() === idStr.toLowerCase()
        );
        const name = base?.name || base?.platform || "Social Channel";
        const platform = base?.platform || "general";
        const res = post.results ? (post.results[idStr] || (base?._id && post.results[base._id.toString()])) : null;
        
        return {
          id: idStr,
          name,
          platform,
          success: res ? Boolean(res.success) : (post.status === "Published"),
          status:res?.status || null,
          error: res?.error || null,
          postId: res?.id || res?.data?.id || null
        };
      }).filter(Boolean);

      // If post has results object (e.g. { accId: { success: true } }), merge extra platform details
      if (post.results) {
        Object.entries(post.results).forEach(([accId, res]) => {
          if (!channelDetails.some(ch => ch.id === accId)) {
            const base = accountMap[accId] || accounts.find(a => a._id?.toString() === accId);
            channelDetails.push({
              id: accId,
              name: base?.name || base?.platform || "Social Channel",
              platform: base?.platform || "general",
              success: Boolean(res?.success),
              status:res?.status || null,
              error: res?.error || null,
              postId: res?.id || res?.data?.id || null
            });
          }
        });
      }


      const totalChannels = channelDetails.length;
      const successCount = channelDetails.filter(ch => ch.success).length;
      const failedCount = channelDetails.filter(ch => ch.error || (["Failed","Partial"].includes(post.status) && !ch.success)).length;

      const { dispatchToken, ...publicPost } = post;
      if (publicPost.status === "Awaiting confirmation" && channelDetails.some(channel=>channel.status === "pending" && !isActiveSocialPlatform(channel.platform))) {
        publicPost.status = "Unconfirmed";
        publicPost.dispatchError = "This destination is no longer integrated. Check the post directly on the original platform.";
      }
      return {
        ...publicPost,
        channelDetails,
        totalChannels,
        successCount,
        failedCount
      };
    });

    const responsePayload = { posts:enrichedPosts,accounts:accounts.filter(account=>isActiveSocialPlatform(account.platform)).map(sanitizeAccountForClient),cached:false };
    serverCache.set(cacheKey, responsePayload, 20, [`user:${userId}`, "posts"]);

    return NextResponse.json(responsePayload, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        "X-Cache-Status": "MISS"
      }
    });
  } catch (error) {
    console.error("Error fetching posts:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

async function executePlatformPublish({
  platform,
  account,
  isVideo,
  buffer,
  title,
  description,
  tags,
  youtubeFormat,
  youtubePrivacy,

  youtubeMadeForKids,
  youtubeCategory,
  facebookPlacement,
  mediaUrl,
  disableComments,
  instagramPlacement,
  instagramShareToFeed,
  gmbOptions,
  organizationId,
  userId
}) {
  switch (platform) {
    case "youtube":
      if (!isVideo) throw new Error("YouTube requires a video file");
      return await postToYouTube({
        accessToken: account.accessToken,
        refreshToken: account.refreshToken,
        accountId: account._id,
        account,
        platform: account.platform,
        providerAccountId: account.providerAccountId,
        name: account.name,
        videoBuffer: buffer,
        title,
        description,
        tags,
        youtubeFormat,
        privacyStatus: youtubePrivacy,
        madeForKids: youtubeMadeForKids,
        categoryId: youtubeCategory
      });

    case "facebook":
      return await postToFacebook({
        pageId: account.pageId || account.providerAccountId,
        pageAccessToken: account.accessToken,
        videoBuffer: buffer,
        mediaUrl: mediaUrl,
        title,
        description,
        isVideo,
        placement: facebookPlacement
      });

    case "instagram": {
      if (!mediaUrl) return { success:false,error:"Instagram requires hosted media." };
      return await postToInstagram({
        igUserId: account.igUserId || account.providerAccountId,
        accessToken: account.accessToken,
        mediaUrl,
        caption: `${title}\n\n${description}`,
        isVideo,
        disableComments,
        placement: instagramPlacement,
        shareToFeed: instagramShareToFeed
      });
    }

    case "twitter":
      return await postToTwitter({
        accessToken: account.accessToken,
        refreshToken: account.refreshToken,
        accountId: account._id,
        account,
        videoBuffer: buffer,
        mediaUrl: mediaUrl,
        text: `${title}\n\n${description}`,
        isVideo,
        mimeType: isVideo ? "video/mp4" : "image/jpeg",
        disableComments
      });

    case "linkedin": {
      const authorUrn =
        account.authorUrn ||
        account.orgUrn ||
        account.personUrn ||
        (account.isOrganization || account.accountType === "Company Page"
          ? `urn:li:organization:${account.linkedinOrgId || String(account.providerAccountId || "").replace(/^org_/, "")}`
          : `urn:li:person:${account.providerAccountId}`);

      return await postToLinkedIn({
        accessToken: account.accessToken,
        refreshToken: account.refreshToken,
        accountId: account._id,
        account,
        personUrn: authorUrn,
        authorUrn: authorUrn,
        videoBuffer: buffer,
        title,
        description,
        isVideo
      });
    }

    case "threads":
      return await postToThreads({
        threadsUserId: account.providerAccountId,
        accessToken: account.accessToken,
        text: `${title}\n\n${description}`,
        mediaUrl: mediaUrl,
        isVideo
      });

    case "pinterest":
      return await postToPinterest({
        accessToken: account.accessToken,
        refreshToken: account.refreshToken,
        accountId: account._id,
        account,
        title,
        description,
        mediaUrl: mediaUrl,
        boardId: account.boardId
      });

    case "gmb":
      return await postToGmb({
        account,
        title,
        description,
        mediaUrl,
        isVideo,
        gmbOptions,
        organizationId,
        userId
      });

    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

async function validateContentSafety(auth,{ file,mediaUrl,title,description,tags,accountIds }) {
  if (!auth.organizationId || !process.env.DATABASE_URL) return null;
  try {
    const db = (await clientPromise).db("postfly");
    const organizationId = auth.organizationId;
    const settings = await db.collection("content_safety_brands").findOne({ organizationId });
    if (!settings?.requireApproval) return null;
    if ((file?.size || 0) > MAX_SCAN_BYTES) return "Media exceeds the 10 MB scan limit.";
    const brand = Object.fromEntries(Object.keys(brandProjection).filter(key => key !== "_id" && key in settings).map(key => [key,settings[key]]));
    const bytes = file?.size ? Buffer.from(await file.arrayBuffer()) : mediaUrl ? await readMedia(mediaUrl) : null;
    const context = { title,description,tags,accountIds,brand,mediaFingerprint:bytes ? digest(bytes) : null };
    const collection = db.collection("content_safety_reports");
    const findMode = mode => collection.findOne({ organizationId,
      _id:digest(JSON.stringify([organizationId,scanFingerprint({ ...context,mode })])) });
    const [quick,full] = await Promise.all([findMode("quick"),settings.specialistScanning ? findMode("full") : null]);
    return publishingScanDecision({ quick,full,requireFull:settings.specialistScanning === true && settings.requireFullScan === true });
  } catch {
    return "Content safety approval could not be verified.";
  }
}

export async function POST(req) {
  const job = req.headers.get("x-postflyr-job");
  if (job === "schedule") {
    if (!dispatchAuthorized(req.headers.get("authorization"),process.env.SCHEDULE_DISPATCH_SECRET))
      return NextResponse.json({ error:"Unauthorized" },{ status:401 });
    if (!process.env.DATABASE_URL) return NextResponse.json({ error:"Dispatch storage unavailable." },{ status:503 });
    return dispatchScheduledPost(req);
  }
  return publishPost(req);
}

async function dispatchScheduledPost(req) {
  const db = (await clientPromise).db("postfly");
  const posts = db.collection("posts");
  const stale = await posts.updateMany(
    { status:"Publishing",dispatchStartedAt:{ $lt:new Date(Date.now()-30*60*1000) } },
    { $set:{ status:"Unconfirmed",dispatchError:"Publication outcome unknown. Check the destination platform before retrying." },$unset:{ dispatchToken:"" } }
  );
  if (stale.modifiedCount) serverCache.revalidateTag("posts");
  const post = await claimDuePost(posts);
  if (!post) return NextResponse.json({ claimed:false });
  const { organizationId } = post;
  const userId = post.scheduledBy || post.userId;
  const finish = async (status,reason) => {
    await settleDispatch(posts,post,status,reason);
    serverCache.delete(`posts:${userId}`);
    serverCache.revalidateTag(`user:${userId}`);
    serverCache.revalidateTag("posts");
    return NextResponse.json({ claimed:true,status });
  };
  try {
    const [user,member,organization] = await Promise.all([
      db.collection("users").findOne({ userId }),
      db.collection("organization_memberships").findOne({ userId,organizationId,status:/^active$/i }),
      db.collection("organizations").findOne({ organizationId,status:/^active$/i })
    ]);
    const auth = { userId,organizationId,user,organization,orgRole:member?.role };
    if (!user || !member || !organization || ["suspended","blocked","deleted"].includes(String(user.status).toLowerCase()) ||
      !await hasPermission(auth,PERMISSIONS.PUBLISH)) {
      return finish("Failed","The scheduled publisher no longer has workspace publishing access.");
    }
    if (!workspaceAccess(await getWorkspaceBillingUser(auth)).allowed) {
      return finish("Review required","Workspace subscription expired. Renew the plan before publishing.");
    }
    const response = await publishPost(new Request(req.url,{
      method:"POST",headers:{ "Content-Type":"application/json" },signal:req.signal,
      body:JSON.stringify({ ...post,postId:String(post._id),publishMode:"now" })
    }),{ auth,claimed:post });
    if (!response.ok) {
      const failure = await response.json();
      return finish(response.status === 409 ? "Review required" : "Failed",failure.error || "Dispatch could not proceed.");
    }
    const result = await response.json();
    return NextResponse.json({ claimed:true,status:result.status });
  } catch {
    return finish("Unconfirmed","Publication outcome unknown. Check the destination platform before retrying.");
  }
}

async function publishPost(req,{ auth:scheduledAuth,claimed } = {}) {
  let file = null;
  let title = "";
  let campaignName="";
  let description = "";
  let tags = [];
  let selectedAccountIds = [];
  let publishMode = "now";
  let scheduledAt = null;
  let mediaUrl = null;
  let mediaType = null;
  let disableComments = false;
  let postId = null;
  let youtubeFormat = "auto";
  let youtubePrivacy = "public";
  let youtubeMadeForKids = false;
  let youtubeCategory = "22";
  let instagramPlacement = "reels";
  let instagramShareToFeed = true;
  let facebookPlacement = "reels_video";
  let gmbOptions = null;
  const auth = scheduledAuth || await requireAuth(req, { permission: PERMISSIONS.PUBLISH, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  let userId = auth.userId;

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = await req.json();
    title = json.title || "";
    campaignName=String(json.campaignName || "").trim().slice(0,120);
    description = json.content || json.description || "";
    const rawTags = json.tags || [];
    tags = Array.isArray(rawTags)
      ? rawTags
      : String(rawTags).split(",").map(t => t.trim().replace(/^#/, '')).filter(Boolean);
    selectedAccountIds = json.accountIds || json.platforms || [];
    publishMode = json.publishMode || (json.scheduledAt ? "schedule" : "draft");
    postId = json.postId || null;
    scheduledAt = json.scheduledAt || null;
    disableComments = Boolean(json.disableComments);
    youtubeFormat = json.youtubeFormat || "auto";
    youtubePrivacy = json.youtubePrivacy || "public";
    youtubeMadeForKids = Boolean(json.youtubeMadeForKids);
    youtubeCategory = json.youtubeCategory || "22";
    instagramPlacement = json.instagramPlacement || "reels";
    instagramShareToFeed = json.instagramShareToFeed !== false;
    facebookPlacement = json.facebookPlacement || "reels_video";
    if (json.gmbOptions && typeof json.gmbOptions === "object") {
      gmbOptions = json.gmbOptions;
    }
    if (json.mediaUrl && typeof json.mediaUrl !== "string") return NextResponse.json({ error: "Invalid media URL." }, { status: 400 });
    if (json.mediaUrl) {
      mediaUrl = json.mediaUrl;
      mediaType = json.mediaType || (json.mediaUrl.includes("video") ? "video" : "image");
    }
  } else {
    const formData = await req.formData();
    file = formData.get("file");
    title = formData.get("title") || "";
    campaignName=String(formData.get("campaignName") || "").trim().slice(0,120);
    description = formData.get("description") || "";
    const tagsString = formData.get("tags") || "";
    tags = tagsString.split(",").map(t => t.trim()).filter(Boolean);
    try {
      selectedAccountIds = JSON.parse(formData.get("accountIds") || "[]");
    } catch {
      selectedAccountIds = [];
    }
    const mediaUrlFromForm = formData.get("mediaUrl") || "";
    const mediaTypeFromForm = formData.get("mediaType") || "";
    publishMode = formData.get("publishMode") || "now";
    scheduledAt = formData.get("scheduledAt") || null;
    postId = formData.get("postId") || null;
    disableComments = formData.get("disableComments") === "true";
    youtubeFormat = formData.get("youtubeFormat") || "auto";
    youtubePrivacy = formData.get("youtubePrivacy") || "public";
    youtubeMadeForKids = formData.get("youtubeMadeForKids") === "true";
    youtubeCategory = formData.get("youtubeCategory") || "22";
    instagramPlacement = formData.get("instagramPlacement") || "reels";
    instagramShareToFeed = formData.get("instagramShareToFeed") !== "false";
    facebookPlacement = formData.get("facebookPlacement") || "reels_video";
    const gmbOptionsRaw = formData.get("gmbOptions");
    if (gmbOptionsRaw) {
      try { gmbOptions = JSON.parse(String(gmbOptionsRaw)); } catch {}
    }
    if (mediaUrlFromForm && typeof mediaUrlFromForm !== "string") return NextResponse.json({ error: "Invalid media URL." }, { status: 400 });
    if (!file && mediaUrlFromForm) {
      mediaUrl = mediaUrlFromForm;
      mediaType = mediaTypeFromForm || (mediaUrlFromForm.includes("video") ? "video" : "image");
    }
  }

  if (!["now","schedule","draft"].includes(publishMode)) {
    return NextResponse.json({ error:"Invalid publishing mode." },{ status:400 });
  }
  if (!Array.isArray(selectedAccountIds) || (publishMode !== "draft" && selectedAccountIds.length === 0)) {
    return NextResponse.json({ error:"Select at least one publishing account." },{ status:400 });
  }
  selectedAccountIds = [...new Set(selectedAccountIds.map(String))];
  const uploadError = mediaUploadError(file, mediaUrl);
  if (uploadError) return NextResponse.json({ error: uploadError.error }, { status: uploadError.status });
  let existing = claimed;
  if (postId && !claimed) {
    existing = await findWorkspacePost(postId,auth);
    if (!existing) return NextResponse.json({ error:"Post not found" },{ status:404 });
    if (!["Draft","Scheduled","Failed","Review required"].includes(existing.status)) {
      return NextResponse.json({ error:"This post cannot be published again." },{ status:409 });
    }
  }
  const dispatchAt = publishMode === "schedule" ? futureDate(scheduledAt) : null;
  if (publishMode === "schedule" && process.env.NODE_ENV === "production" &&
      Buffer.byteLength(process.env.SCHEDULE_DISPATCH_SECRET || "") < 32)
    return NextResponse.json({ error:"Scheduled publishing worker is not configured. Save a draft until scheduling is available." },{ status:503 });
  if (publishMode === "schedule" && (!dispatchAt || !auth.organizationId || !process.env.DATABASE_URL))
    return NextResponse.json({ error:"Scheduling requires a workspace and a future time with a time zone." },{ status:400 });
  if (claimed && mediaUrl) {
    try { approvedMediaUrl(mediaUrl,process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT); }
    catch { return NextResponse.json({ error:"Scheduled posts require media hosted in the configured ImageKit library." },{ status:400 }); }
  }
  if (["now","schedule"].includes(publishMode)) {
    const scanError = await validateContentSafety(auth,{ file,mediaUrl,title,description,tags,accountIds:selectedAccountIds });
    if (scanError) return NextResponse.json({ error:scanError },{ status:409 });
  }
  const accounts = await getAccounts(userId, auth.organizationId);
  if (hasRetiredDestination(accounts,selectedAccountIds)) {
    return NextResponse.json({ error:"A selected destination is no longer supported. Edit the post and select an available channel." },{ status:409 });
  }
  const results = {};
  if (publishMode !== "draft" && selectedAccountIds.some(id=>!accounts.some(account=>String(account._id) === id)))
    return NextResponse.json({ error:"One or more selected channels are unavailable." },{ status:400 });

  if (publishMode !== "draft" && accounts.some(a => a.platform === "gmb" && selectedAccountIds.includes(String(a._id)))) {
    const db = (await clientPromise).db("postfly");
    try { gmbOptions = await bindGmbLocations(db, auth.organizationId, accounts, selectedAccountIds, gmbOptions); }
    catch { return NextResponse.json({ error: "Check the selected Google Business locations and your posting access." }, { status: 409 }); }
  }

  // Upload file or base64 to ImageKit to store clean CDN URL
  if (file && typeof file === "object" && file.size > 0) {
    const isVideoFile = file.type?.startsWith("video") || Boolean(file.name?.match(/\.(mp4|mov|webm|avi|m4v|mkv)$/i));
    mediaType = isVideoFile ? "video" : "image";
    try {
      const { default: imagekit } = await import("@/lib/imagekit");
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const ikRes = await new Promise((resolve, reject) => {
        imagekit.upload(
          {
            file: buffer,
            fileName: (file.name || `post_${Date.now()}`).replace(/[^a-zA-Z0-9_.-]/g, "_"),
            folder: isVideoFile ? "/social_posts/videos" : "/social_posts/images",
            useUniqueFileName: true
          },
          (err, res) => (err ? reject(err) : resolve(res))
        );
      });
      if (!ikRes?.url) throw new Error("Missing upload URL");
      mediaUrl = ikRes.url;
    } catch {
      return NextResponse.json({ error: "Media upload failed. The post was not saved or published. Please retry." }, { status: 502 });
    }
  } else if (mediaUrl && mediaUrl.startsWith("data:")) {
    try {
      const { default: imagekit } = await import("@/lib/imagekit");
      const ikRes = await new Promise((resolve, reject) => {
        imagekit.upload(
          {
            file: mediaUrl,
            fileName: `post_${Date.now()}`,
            folder: "/social_posts",
            useUniqueFileName: true
          },
          (err, res) => (err ? reject(err) : resolve(res))
        );
      });
      if (!ikRes?.url) throw new Error("Missing upload URL");
      mediaUrl = ikRes.url;
    } catch {
      return NextResponse.json({ error: "Media upload failed. The post was not saved or published. Please retry." }, { status: 502 });
    }
  }

  // If user is saving as draft or scheduling for future
  if (publishMode === "schedule" || publishMode === "draft") {
    if (dispatchAt && (mediaUrl || !allowsTextOnly(accounts, selectedAccountIds))) {
      try { approvedMediaUrl(mediaUrl,process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT); }
      catch { return NextResponse.json({ error:"Upload your media to ImageKit before scheduling." },{ status:400 }); }
    }
    const postData = {
      ...(existing?.id ? { id: existing.id } : { id: randomUUID() }),
      campaignName,
      userId: existing?.userId || userId,
      organizationId: auth.organizationId,
      title,
      description,
      tags,
      mediaUrl,
      mediaType,
      disableComments: !!disableComments,
      youtubeFormat,
      youtubePrivacy,
      youtubeMadeForKids: Boolean(youtubeMadeForKids),
      youtubeCategory,
      instagramPlacement,
      instagramShareToFeed: Boolean(instagramShareToFeed),
      facebookPlacement,
      ...(gmbOptions ? { gmbOptions } : {}),
      accountIds: selectedAccountIds,
      status: publishMode === "schedule" ? "Scheduled" : "Draft",
      ...(dispatchAt ? { scheduledAt:dispatchAt.toISOString(),scheduledDispatchAt:dispatchAt,scheduledBy:userId } : { scheduledDispatchAt:null,scheduledBy:null }),
      results,
      updatedAt: new Date().toISOString(),
      createdAt: existing?.createdAt || new Date().toISOString()
    };
    const savedPost = existing
      ? process.env.DATABASE_URL
        ? await (await clientPromise).db("postfly").collection("posts").findOneAndUpdate(
            { _id: existing._id, userId: existing.userId, status: existing.status, updatedAt: existing.updatedAt ?? null },
            { $set: postData },
            { returnDocument: "after" }
          )
        : await updatePost(String(existing._id || existing.id), postData, existing.userId)
      : await addPost(postData);
    if (existing && !savedPost) {
      return NextResponse.json({ error: "The post changed while you were editing it. Refresh and try again." }, { status: 409 });
    }

    // Invalidate server cache so GET /api/post returns new/updated post/draft instantly
    try {
      serverCache.delete(`posts:${auth.organizationId}:${userId}`);
      serverCache.delete(`posts:${userId || 'all'}`);
      serverCache.revalidateTag("posts");
      serverCache.revalidateTag(`user:${userId}`);
    } catch (e) {}

    return NextResponse.json({ success: true, post: savedPost, results });
  }

  if (!file && !mediaUrl && !allowsTextOnly(accounts, selectedAccountIds)) {
    return NextResponse.json({ error: "Media file is required for publishing" }, { status: 400 });
  }

  let buffer = null;
  let isVideo = mediaType === "video";
  if (file) {
    const arrayBuffer = await file.arrayBuffer();
    buffer = Buffer.from(arrayBuffer);
    isVideo = file.type?.startsWith("video");
  } else if (mediaUrl && (mediaUrl.startsWith("http://") || mediaUrl.startsWith("https://"))) {
    // Validate external media URL against SSRF before server-side fetch.
    let safeMediaUrl;
    try {
      safeMediaUrl = await assertSafeExternalUrlWithDns(mediaUrl);
    } catch (ssrfErr) {
      return NextResponse.json({ error: ssrfErr.message || "Invalid media URL." }, { status: 400 });
    }
    try {
      const mediaRes = await fetch(safeMediaUrl, { redirect: "error", signal: AbortSignal.timeout(20000) });
      if (!mediaRes.ok || !mediaRes.body) throw new Error("Media unavailable");
      const reader = mediaRes.body.getReader();
      const chunks = [];
      let bytes = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 100 * 1024 * 1024) {
            await reader.cancel();
            return NextResponse.json({ error: "Media exceeds the 100 MB limit." }, { status: 413 });
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      if (!bytes) throw new Error("Empty media");
      buffer = Buffer.concat(chunks, bytes);
      const fetchedContentType = mediaRes.headers.get("content-type") || "";
      if (fetchedContentType.startsWith("video/") || mediaType === "video" || safeMediaUrl.match(/\.(mp4|mov|webm|avi|m4v|mkv)/i)) {
        isVideo = true;
        mediaType = "video";
      }
    } catch {
      return NextResponse.json({ error: "The attached media could not be downloaded. Check the file and retry." }, { status: 502 });
    }
  }

  let dispatch = claimed;
  let publishCollection;
  if (process.env.DATABASE_URL) {
    publishCollection = (await clientPromise).db("postfly").collection("posts");
    if (!dispatch && existing) {
      dispatch = await publishCollection.findOneAndUpdate(
        { _id:existing._id,userId:existing.userId,status:existing.status,updatedAt:existing.updatedAt ?? null },
        { $set:{ status:"Publishing",dispatchToken:randomUUID(),dispatchStartedAt:new Date() } },
        { returnDocument:"after" }
      );
      if (!dispatch) return NextResponse.json({ error:"The post changed or it is already publishing." },{ status:409 });
    } else if (!dispatch) {
      const started = {
        id:randomUUID(),userId,organizationId:auth.organizationId,title,description,mediaUrl,mediaType,
        accountIds:selectedAccountIds,status:"Publishing",dispatchToken:randomUUID(),
        createdAt:new Date().toISOString(),dispatchStartedAt:new Date()
      };
      const inserted = await publishCollection.insertOne(started);
      dispatch = { ...started,_id:inserted.insertedId };
      serverCache.revalidateTag(`user:${userId}`);
    }
  }

  async function savePublication(data) {
    if (data.status === "Awaiting confirmation") {
      data = { ...data,organizationId:auth.organizationId,confirmationStartedAt:new Date(),confirmationDueAt:new Date() };
    }
    data={...data,campaignName,gmbOptions,organizationId:auth.organizationId,userId:existing?.userId || userId};
    if (!dispatch) return postId ? updatePost(postId,data,existing?.userId || userId) : addPost(data);
    const result = await publishCollection.findOneAndUpdate(
      { _id:dispatch._id,userId:dispatch.userId,status:"Publishing",dispatchToken:dispatch.dispatchToken },
      { $set:{ ...data,dispatchFinishedAt:new Date(),dispatchError:null },$unset:{ dispatchToken:"" } },
      { returnDocument:"after" }
    );
    if (!result) throw new Error("Publishing claim is no longer active.");
    return result;
  }

  const wantsStream = req.headers.get("x-stream-progress") === "true" || req.headers.get("accept")?.includes("application/x-ndjson");

  if (wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        function emit(data) {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
          } catch (e) {
            console.error("[Stream] enqueue error:", e);
          }
        }

        emit({
          type: "init",
          total: selectedAccountIds.length,
          accountIds: selectedAccountIds
        });

        let completedCount = 0;
        let failedCount = 0;

        for (let i = 0; i < selectedAccountIds.length; i++) {
          if (req.signal?.aborted) {
            console.log("[Publisher] Client canceled/aborted publishing.");
            emit({
              type: "aborted",
              message: "Publishing canceled by user",
              completedCount,
              failedCount,
              remainingCount: selectedAccountIds.length - (completedCount + failedCount)
            });
            break;
          }

          const accountId = selectedAccountIds[i];
          const account = accounts.find((a) => a._id.toString() === accountId);

          if (!account) {
            results[accountId] = { success: false, error: "Account not found" };
            failedCount++;
            emit({
              type: "channel_progress",
              accountId,
              status: "failed",
              error: "Account not found",
              completedCount,
              failedCount,
              remainingCount: selectedAccountIds.length - (completedCount + failedCount),
              total: selectedAccountIds.length
            });
            continue;
          }

          emit({
            type: "channel_start",
            accountId,
            accountName: account.name || account.platform,
            platform: account.platform,
            index: i + 1,
            total: selectedAccountIds.length
          });

          try {
            const platformRes = await executePlatformPublish({
              platform: account.platform,
              account,
              isVideo,
              buffer,
              title,
              description,
              tags,
              youtubeFormat,
              youtubePrivacy,

              youtubeMadeForKids,
              youtubeCategory,
              facebookPlacement,
              mediaUrl,
              disableComments,
              instagramPlacement,
              instagramShareToFeed,
              gmbOptions,
              organizationId: auth.organizationId,
              userId
            });
            results[accountId] = platformRes;
            if (platformRes.success || platformRes.status === "pending") completedCount++;
            else failedCount++;
            emit({
              type: "channel_progress",
              accountId,
              status:platformRes.status === "pending" ? "pending" : platformRes.success ? "success" : "failed",
              error:platformRes.error,
              result: platformRes,
              completedCount,
              failedCount,
              remainingCount: selectedAccountIds.length - (completedCount + failedCount),
              total: selectedAccountIds.length
            });
          } catch (err) {
            results[accountId] = { success: false, ...(err?.unconfirmed ? { status: "unconfirmed" } : {}), error: err.message };
            failedCount++;
            emit({
              type: "channel_progress",
              accountId,
              status: "failed",
              error: err.message,
              completedCount,
              failedCount,
              remainingCount: selectedAccountIds.length - (completedCount + failedCount),
              total: selectedAccountIds.length
            });
          }
        }

        const isAborted = Boolean(req.signal?.aborted);
        const postStatus = publicationStatus(results,selectedAccountIds,isAborted);

        let newPost = null;
        try {
          const postData = {
            userId,
            title,
            description,
            tags,
            mediaUrl,
            mediaType,
            disableComments: !!disableComments,
            youtubeFormat,
            youtubePrivacy,

            youtubeMadeForKids: Boolean(youtubeMadeForKids),
            youtubeCategory,
            instagramPlacement,
            instagramShareToFeed: Boolean(instagramShareToFeed),
            facebookPlacement,
            accountIds: selectedAccountIds,
            status: postStatus,
            results,
            createdAt: new Date().toISOString()
          };
          if (!postId && !dispatch) postData.id = randomUUID();
          newPost = await savePublication(postData);
          serverCache.revalidateTag(`user:${userId}`);
          serverCache.revalidateTag("posts");
        } catch (dbErr) {
          console.error("Failed to save post to db in streaming route:", dbErr);
        }

        emit({
          type: "complete",
          isAborted,
          success:Boolean(newPost) && ["Published","Partial"].includes(postStatus),
          status:newPost ? postStatus : "Unconfirmed",
          results,
          post: newPost
        });

        controller.close();
      }
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive"
      }
    });
  }

  // Non-streaming fallback
  for (const accountId of selectedAccountIds) {
    const account = accounts.find((a) => a._id.toString() === accountId);
    if (!account) {
      results[accountId] = { success: false, error: "Account not found" };
      continue;
    }

    try {
      results[accountId] = await executePlatformPublish({
        platform: account.platform,
        account,
        isVideo,
        buffer,
        title,
        description,
        tags,
        youtubeFormat,
        youtubePrivacy,

        youtubeMadeForKids,
        youtubeCategory,
        facebookPlacement,
        mediaUrl,
        disableComments,
        instagramPlacement,
        instagramShareToFeed,
        gmbOptions,
        organizationId: auth.organizationId,
        userId
      });
    } catch (err) {
      results[accountId] = { success: false, ...(err?.unconfirmed ? { status: "unconfirmed" } : {}), error: err.message };
    }
  }

  const postStatus = publicationStatus(results,selectedAccountIds);

  const postData = {
    userId,
    title,
    description,
    tags,
    mediaUrl,
    mediaType,
    disableComments: !!disableComments,
    youtubeFormat,
    youtubePrivacy,

    youtubeMadeForKids: Boolean(youtubeMadeForKids),
    youtubeCategory,
    instagramPlacement,
    instagramShareToFeed: Boolean(instagramShareToFeed),
    facebookPlacement,
    accountIds: selectedAccountIds,
    status: postStatus,
    results,
    createdAt: new Date().toISOString()
  };

  if (!postId && !dispatch) postData.id = randomUUID();
  await savePublication(postData);

  // Invalidate cache immediately on new post
  serverCache.revalidateTag(`user:${userId}`);
  serverCache.revalidateTag("posts");

  return NextResponse.json({ results,status:postStatus });
}

export async function PUT(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.UPDATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const userId = auth.userId;

    const body = await req.json();
    const { postId, action } = body;

    if (typeof postId!=="string" || !postId.trim()) return NextResponse.json({ error: "Post ID is required" }, { status: 400 });

    const existingPost = await findWorkspacePost(postId,auth);
    if (existingPost) {
      await assertTenantOwnership(auth, existingPost, "post", { ip: auth.ip, userAgent: auth.userAgent });
      if (existingPost.status === "Publishing") return NextResponse.json({ error:"The post is currently publishing." },{ status:409 });
    }

    if (action === "publish_now") {
      if (!existingPost) return NextResponse.json({ error:"Post not found" },{ status:404 });
      const headers = new Headers(req.headers);
      headers.set("Content-Type","application/json");
      headers.delete("content-length");
      headers.delete("x-stream-progress");
      const response = await POST(new Request(req.url,{
        method:"POST",headers,signal:req.signal,
        body:JSON.stringify({ ...existingPost,postId,publishMode:"now" })
      }));
      if (!response.ok) return response;
      const { results } = await response.json();
      const finalStatus = publicationStatus(results,existingPost.accountIds);
      const published = Object.values(results || {}).filter(result=>result.success).length;
      const pending = Object.values(results || {}).some(result=>result.status === "pending");
      const unconfirmed = finalStatus === "Unconfirmed";
      return NextResponse.json({
        success:published === existingPost.accountIds?.length && published > 0,
        results,status:finalStatus,
        ...(unconfirmed ? { unconfirmed: true, error: "Publication outcome is uncertain. Check the destination platform before retrying." } :
          !pending && published !== existingPost.accountIds?.length ? { error:published ? "Some accounts could not publish." : "No platform confirmed publication." } : {})
      },{ status:pending ? 202 : unconfirmed ? 504 : published ? 200 : 502 });
    }

    if (action === "update_draft") {
      const updatePayload = {
        updatedAt: new Date().toISOString()
      };
      if (body.gmbOptions !== undefined) {
        if (body.gmbOptions !== null && (typeof body.gmbOptions !== "object" || Array.isArray(body.gmbOptions)))
          return NextResponse.json({ error: "Invalid Google Business settings." }, { status: 400 });
        updatePayload.gmbOptions = body.gmbOptions;
      }
      if (body.title !== undefined) updatePayload.title = body.title;
      if (typeof body.campaignName==="string") updatePayload.campaignName=body.campaignName.trim().slice(0,120);
      if (body.description !== undefined) updatePayload.description = body.description;
      if (body.tags !== undefined) updatePayload.tags = body.tags;
      if (body.accountIds !== undefined) updatePayload.accountIds = body.accountIds;
      if (body.status !== undefined) {
        if (!["Draft","Scheduled"].includes(body.status)) return NextResponse.json({ error:"Invalid draft status" },{ status:400 });
        updatePayload.status = body.status;
      }
      if (body.scheduledAt !== undefined) updatePayload.scheduledAt = body.scheduledAt;
      if (body.mediaUrl !== undefined) updatePayload.mediaUrl = body.mediaUrl;
      if (body.mediaType !== undefined) updatePayload.mediaType = body.mediaType;
      if (body.disableComments !== undefined) updatePayload.disableComments = !!body.disableComments;
      if (body.youtubeFormat !== undefined) updatePayload.youtubeFormat = body.youtubeFormat;
      if (body.youtubePrivacy !== undefined) updatePayload.youtubePrivacy = body.youtubePrivacy;
      if (body.youtubeMadeForKids !== undefined) updatePayload.youtubeMadeForKids = Boolean(body.youtubeMadeForKids);
      if (body.youtubeCategory !== undefined) updatePayload.youtubeCategory = body.youtubeCategory;
      if (body.instagramPlacement !== undefined) updatePayload.instagramPlacement = body.instagramPlacement;
      if (body.instagramShareToFeed !== undefined) updatePayload.instagramShareToFeed = Boolean(body.instagramShareToFeed);
      if (body.facebookPlacement !== undefined) updatePayload.facebookPlacement = body.facebookPlacement;

      if (!existingPost) return NextResponse.json({ error:"Post not found" },{ status:404 });
      const pending = { ...existingPost,...updatePayload };
      if (pending.status === "Scheduled") {
        if (process.env.NODE_ENV === "production" && Buffer.byteLength(process.env.SCHEDULE_DISPATCH_SECRET || "") < 32)
          return NextResponse.json({ error:"Scheduled publishing worker is not configured. Save a draft until scheduling is available." },{ status:503 });
        if (!await hasPermission(auth,PERMISSIONS.PUBLISH))
          return NextResponse.json({error:"Publishing access is required to schedule posts."},{status:403});
        if (body.expectedSchedule !== undefined && body.expectedSchedule !== (existingPost.scheduledAt ?? null))
          return NextResponse.json({error:"The schedule has changed. Refresh the calendar."},{status:409});
        const dispatchAt = futureDate(pending.scheduledAt);
        if (!dispatchAt || !auth.organizationId || !process.env.DATABASE_URL)
          return NextResponse.json({ error:"Scheduling requires a workspace and a future time with a time zone." },{ status:400 });
        if (!Array.isArray(pending.accountIds) || !pending.accountIds.length)
          return NextResponse.json({ error:"Select at least one publishing account." },{ status:400 });
        const accounts = await getAccounts(userId,auth.organizationId);
        if (hasRetiredDestination(accounts,pending.accountIds))
          return NextResponse.json({ error:"A selected destination is no longer supported. Choose an available channel." },{ status:409 });
        if (pending.accountIds.some(id=>!accounts.some(account=>String(account._id) === String(id))))
          return NextResponse.json({ error:"One or more selected channels are unavailable." },{ status:400 });
        if (pending.mediaUrl || !allowsTextOnly(accounts, pending.accountIds)) {
          try { approvedMediaUrl(pending.mediaUrl,process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT); }
          catch { return NextResponse.json({ error:"Upload your media to ImageKit before scheduling." },{ status:400 }); }
        }
        const db = (await clientPromise).db("postfly");
        try { updatePayload.gmbOptions = await bindGmbLocations(db, auth.organizationId, accounts, pending.accountIds.map(String), pending.gmbOptions); }
        catch { return NextResponse.json({ error: "Check the selected Google Business locations and your posting access." }, { status: 409 }); }
        updatePayload.organizationId = auth.organizationId;
        updatePayload.scheduledBy = userId;
        updatePayload.scheduledDispatchAt = dispatchAt;
        updatePayload.scheduledAt = dispatchAt.toISOString();
        updatePayload.results = {};
        const scanError = await validateContentSafety(auth,pending);
        if (scanError) return NextResponse.json({ error:scanError },{ status:409 });
      } else if (pending.status === "Draft") {
        updatePayload.scheduledDispatchAt = null;
      }

      if (!["Draft","Scheduled","Failed","Review required"].includes(existingPost.status))
        return NextResponse.json({ error:"This post is no longer editable." },{ status:409 });
      const updated = process.env.DATABASE_URL
        ? await (await clientPromise).db("postfly").collection("posts").findOneAndUpdate(
          { _id:existingPost._id,userId:existingPost.userId,status:existingPost.status,updatedAt:existingPost.updatedAt ?? null },
          { $set:updatePayload },{ returnDocument:"after" })
        : await updatePost(postId,updatePayload,existingPost.userId);
      if (!updated) return NextResponse.json({ error:"The post changed while you were editing it." },{ status:409 });
      try {
        serverCache.delete(`posts:${auth.organizationId}:${userId}`);
        serverCache.delete(`posts:${userId || 'all'}`);
        serverCache.revalidateTag("posts");
        serverCache.revalidateTag(`user:${userId}`);
      } catch (e) {}

      return NextResponse.json({ success: true, post: updated });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("Error updating post:", error);
    return NextResponse.json({ error: error.statusCode === 403 ? error.message : "Internal Server Error" }, { status: error.statusCode || 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.DELETE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    const userId = auth.userId;

    const { searchParams } = new URL(req.url);
    const postId = searchParams.get("id");
    const deleteFromChannels = searchParams.get("deleteFromChannels") === "true";

    if (!postId) return NextResponse.json({ error: "Post ID is required" }, { status: 400 });

    const existingPost = await findWorkspacePost(postId,auth);
    if (existingPost) {
      await assertTenantOwnership(auth, existingPost, "post", { ip: auth.ip, userAgent: auth.userAgent });
    }
    if (!existingPost) return NextResponse.json({ error:"Post not found." },{ status:404 });
    if (["Publishing","Awaiting confirmation"].includes(existingPost.status)) return NextResponse.json({ error:"The post is currently publishing." },{ status:409 });

    const channelDeletes = {};

    if (deleteFromChannels) {
      try {
        const post = existingPost;
        if (post && post.results && typeof post.results === "object") {
          const accounts = await getAccounts(userId, auth.organizationId);
          const entries = Object.entries(post.results);

          for (const [accountId, result] of entries) {
            const account = accounts.find(
              (a) => a._id?.toString() === accountId || a.id === accountId
            );
            const remoteId = result?.id || result?.postId || (result?.url ? result.url : null);

            if (!account) {
              channelDeletes[accountId] = {
                success: false,
                error: "Channel account not found in your connected accounts"
              };
              continue;
            }

            if (!remoteId) {
              channelDeletes[accountId] = {
                platform: account.platform,
                accountName: account.name || account.platform,
                success: false,
                error: "No remote post ID found to delete"
              };
              continue;
            }

            try {
              const delRes = await deletePostFromPlatform({
                platform: account.platform,
                account,
                platformPostId: remoteId
              });
              channelDeletes[accountId] = {
                platform: account.platform,
                accountName: account.name || account.platform,
                success: true,
                ...delRes
              };
            } catch (platformErr) {
              console.warn(`[DeletePlatform] Failed to delete from ${account.platform}:`, platformErr.message);
              channelDeletes[accountId] = {
                platform: account.platform,
                accountName: account.name || account.platform,
                success: false,
                error: platformErr.message
              };
            }
          }
        }
      } catch (findErr) {
        console.warn("[DELETE] Error inspecting post for channel deletion:", findErr);
      }
    }

    if (process.env.DATABASE_URL) {
      const removed = await (await clientPromise).db("postfly").collection("posts").deleteOne({
        _id:existingPost._id,userId:existingPost.userId,status:existingPost.status,updatedAt:existingPost.updatedAt ?? null
      });
      if (!removed.deletedCount) return NextResponse.json({ error:"The post changed before it could be removed." },{ status:409 });
    } else {
      await deletePost(postId, existingPost.userId);
    }

    // Invalidate cache immediately on post deletion
    serverCache.revalidateTag(`user:${userId}`);
    serverCache.revalidateTag("posts");

    return NextResponse.json({ success: true, channelDeletes });
  } catch (error) {
    console.error("Error deleting post:", error);
    return NextResponse.json({ error: error.statusCode === 403 ? error.message : "Internal Server Error" }, { status: error.statusCode || 500 });
  }
}
