import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { MetaOAuthService, CommentService, MessagingService, ConversationAssignmentService } from "@/lib/social/services.mjs";
import { collection, socialCache, account, enqueue, audit } from "@/lib/social/store.mjs";
import { graph, open, messagingWindow, metaPublishingPermissions } from "@/lib/social/meta.mjs";
import { saveMessage } from "@/lib/social/sync.mjs";
import { assertSafeExternalUrlWithDns } from "@/lib/security/crypto";
import { upsertAccount } from "@/lib/db";
import clientPromise from "@/lib/mongodb";
import { disconnectMetaDestination } from "@/lib/social/disconnect.mjs";
import { metaLeadFields } from "@/lib/metaLeadWebhook.mjs";
import { serverCache } from "@/lib/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const ident = x => typeof x === "string" && /^[\w.:-]{1,200}$/.test(x);

function publicOrigin(req) {
  const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  const fallback = new URL(req.url).origin;
  const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "") || "https";
  const fwdHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (fwdHost) {
    const candidate = `${proto}://${fwdHost}`;
    const allowed = new Set(
      (process.env.CORS_ALLOWED_ORIGINS || "")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean)
    );
    allowed.add(fallback);
    if (configured) { try { allowed.add(new URL(configured).origin); } catch {} }
    if (process.env.VERCEL_URL) allowed.add(`https://${process.env.VERCEL_URL}`);
    if (allowed.has(candidate)) return candidate;
  }
  if (configured) { try { return new URL(configured).origin; } catch {} }
  return fallback;
}

function mapSocialError(err) {
  const code = Number(err?.metaCode || 0);
  const msg = String(err?.message || "");
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || err?.unconfirmed) {
    return json({ error: "Delivery outcome uncertain (provider did not confirm). Check Meta before retrying to avoid duplicate sends.", unconfirmed: true }, err?.unconfirmed ? 502 : 504);
  }
  if (/standard 24-hour messaging window/i.test(msg)) return json({ error: msg }, 409);
  if (/HTTPS attachment URL required|Unsupported attachment|Invalid/i.test(msg)) return json({ error: msg }, 400);
  if (/Assignee is not an organization member/i.test(msg)) return json({ error: msg }, 400);
  if (/Conversation not found|Account unavailable/i.test(msg)) return json({ error: msg }, 404);
  if (/Required permissions were declined|permission/i.test(msg) || [10, 200, 294].includes(code)) {
    return json({ error: "Permission denied by Meta. Verify required permissions, Page tasks, and App Review access." }, 403);
  }
  if (code === 190 || /Reconnect account|OAuth state expired|Selection expired/i.test(msg)) {
    return json({ error: "Reconnect required: Meta access token or session expired." }, 401);
  }
  if ([4, 17, 32, 613].includes(code) || err?.httpStatus === 429) {
    return json({ error: "Temporarily unavailable: Meta rate limit reached. Wait and try again." }, 429);
  }
  return json({ error: "Social operation failed. Check configuration, permissions and connection status." }, 502);
}

async function handle(req, { params }) {
  const path = params.path.join("/");
  const permission = path.startsWith("oauth") || ["select", "disconnect", "subscribe"].includes(path)
    ? PERMISSIONS.MANAGE_INTEGRATIONS : req.method === "GET" ? PERMISSIONS.READ : PERMISSIONS.UPDATE;
  const auth = await requireAuth(req, { permission, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  const tenant = auth.organizationId;
  if (!tenant) return json({ error: "Organization required" }, 403);
  try {
    const cache = await socialCache();
    const bucket = `social:rate:${tenant}:${auth.userId}:${Math.floor(Date.now() / 60000)}`;
    const count = await cache.incr(bucket);
    if (count === 1) await cache.expire(bucket, 120);
    if (count > 180) return json({ error: "Rate limit exceeded" }, 429);
    const url = new URL(req.url);
    const origin = publicOrigin(req);
    if (req.method === "GET") {
      if (path === "oauth/start") {
        const { state, url: oauthUrl } = await MetaOAuthService.start(auth, origin);
        const res = NextResponse.redirect(oauthUrl);
        res.cookies.set("social_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/social/oauth", maxAge: 600 });
        return res;
      }
      if (path === "oauth/callback") {
        const oauthErr = url.searchParams.get("error");
        const oauthErrDesc = url.searchParams.get("error_description");
        if (oauthErr) {
          const res = NextResponse.redirect(new URL(`/social?error=${encodeURIComponent(`OAuth denied: ${oauthErrDesc || oauthErr}`)}`, origin));
          res.cookies.set("social_oauth_state", "", { path: "/api/social/oauth", maxAge: 0 });
          return res;
        }
        const state = url.searchParams.get("state");
        if (!state || state !== req.cookies.get("social_oauth_state")?.value || !url.searchParams.get("code")) {
          const res = NextResponse.redirect(new URL(`/social?error=${encodeURIComponent("Invalid or expired OAuth callback. Please reconnect.")}`, origin));
          res.cookies.set("social_oauth_state", "", { path: "/api/social/oauth", maxAge: 0 });
          return res;
        }
        const ticket = await MetaOAuthService.finish(auth, state, url.searchParams.get("code"), origin);
        const res = NextResponse.redirect(new URL(`/social?ticket=${encodeURIComponent(ticket)}`, origin));
        res.cookies.set("social_oauth_state", "", { path: "/api/social/oauth", maxAge: 0 });
        return res;
      }
      if (path === "selection") {
        const info = await MetaOAuthService.selectionInfo(auth, url.searchParams.get("ticket"));
        return json(info);
      }
      if (path === "accounts") {
        const rows = await (await collection("social_accounts")).find({ tenant }, { projection: { _id: 0, platform: 1, id: 1, name: 1, page_id: 1, metadata: 1, status: 1 } }).sort({ name: 1 }).toArray();
        return json({ items: rows });
      }
      if (path === "team") {
        const client = await (await import("@/lib/mongodb")).default;
        const members = await client.db("postfly").collection("organization_memberships").find({ organizationId: tenant, status: /^active$/i }).toArray();
        const users = await client.db("postfly").collection("users").find({ userId: { $in: members.map(m => m.userId) } }, { projection: { _id: 0, userId: 1, name: 1 } }).toArray();
        return json({ items: users });
      }
      if (path === "local-posts") {
        const client = await (await import("@/lib/mongodb")).default;
        const db = client.db("postfly");
        const members = await db.collection("organization_memberships").find({ organizationId: tenant, status: /^active$/i }).toArray();
        const users = members.map(m => m.userId);
        const userDocs = await db.collection("users").find({ userId: { $in: users } }, { projection: { userId: 1, organizationId: 1 } }).toArray();
        const legacyOwners = userDocs.filter(u => (u.organizationId || `org_${u.userId.replace(/^usr_/, "")}`) === tenant).map(u => u.userId);
        const accounts = await db.collection("accounts").find({
          platform: { $in: ["facebook", "instagram"] },
          $or: [{ organizationId: tenant }, { userId: { $in: legacyOwners }, organizationId: { $exists: false } }]
        }).toArray();
        const platform = url.searchParams.get("platform");
        const ids = accounts.filter(a => !platform || a.platform === platform).flatMap(a => [String(a._id), String(a.providerAccountId || "")]).filter(Boolean);
        const allStatuses = ["Draft", "Scheduled", "Publishing", "Failed", "Partial", "Awaiting confirmation", "Unconfirmed", "Review required", "Canceled"];
        const andFilters = [
          { accountIds: { $in: ids } },
          { $or: [{ organizationId: tenant }, { userId: { $in: legacyOwners }, organizationId: { $exists: false } }] }
        ];
        const requested = url.searchParams.get("status");
        andFilters.push({ status: allStatuses.includes(requested) ? requested : { $in: allStatuses } });
        const search = (url.searchParams.get("q") || "").slice(0, 200);
        if (search) {
          const pattern = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          andFilters.push({ $or: [{ title: { $regex: pattern, $options: "i" } }, { description: { $regex: pattern, $options: "i" } }] });
        }
        const filter = { $and: andFilters };
        const from = url.searchParams.get("from"), to = url.searchParams.get("to");
        if (from && Number.isFinite(Date.parse(from)) || to && Number.isFinite(Date.parse(to))) {
          filter.createdAt = {};
          if (from && Number.isFinite(Date.parse(from))) filter.createdAt.$gte = new Date(from).toISOString();
          if (to && Number.isFinite(Date.parse(to))) filter.createdAt.$lt = new Date(Date.parse(to) + 86400000).toISOString();
        }
        const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get("offset")) || 0));
        const rows = await db.collection("posts").find(filter, { projection: { id: 1, title: 1, description: 1, mediaUrl: 1, status: 1, createdAt: 1, scheduledAt: 1, accountIds: 1 } })
          .sort({ createdAt: -1 }).skip(offset).limit(51).toArray();
        return json({ items: rows.slice(0, 50), next: rows.length > 50 ? offset + 50 : null });
      }
      const tables = {
        posts: ["social_posts", "published_at"],
        comments: ["social_comments", "created_at"],
        inbox: ["social_conversations", "updated_at"],
        logs: ["social_jobs", "updated_at"],
        activity: ["social_notifications", "created_at"]
      };
      if (tables[path]) {
        const [name, date] = tables[path];
        const filter = { tenant };
        const platform = url.searchParams.get("platform"), acc = url.searchParams.get("account"), status = url.searchParams.get("status");
        const search = (url.searchParams.get("q") || "").slice(0, 200);
        const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get("offset")) || 0));
        if (path !== "logs") {
          if (platform) filter.platform = platform;
          if (acc) filter.account = acc;
          if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.$or = ["data.message", "data.text", "data.caption", "data.name", "data.username"].map(k => ({ [k]: { $regex: escaped, $options: "i" } }));
          }
          if (path === "comments" && ["replied", "unreplied"].includes(status)) filter.replied = status === "replied";
          if (path === "comments" && url.searchParams.get("post")) filter.post_id = url.searchParams.get("post");
          if (path === "inbox" && ["open", "closed"].includes(status)) filter["data.status"] = status;
          if (path === "inbox" && url.searchParams.get("mine") === "1") filter["data.assignedTo"] = auth.userId;
          if (path === "inbox" && url.searchParams.get("unassigned") === "1") filter["data.assignedTo"] = null;
          for (const [param, op] of [["from", "$gte"], ["to", "$lt"]]) {
            const value = url.searchParams.get(param);
            if (value && Number.isFinite(Date.parse(value))) {
              filter[date] ||= {};
              filter[date][op] = new Date(Date.parse(value) + (param === "to" ? 86400000 : 0)).toISOString();
            }
          }
        } else if (status) filter.status = status;
        const rows = await (await collection(name)).find(filter, { projection: { _id: 0, token: 0 } }).sort({ [date]: -1 }).skip(offset).limit(51).toArray();
        return json({ items: rows.slice(0, 50), next: rows.length > 50 ? offset + 50 : null });
      }
      if (path === "messages") {
        const [platform, acc, id] = ["platform", "account", "id"].map(k => url.searchParams.get(k));
        if (![platform, acc, id].every(ident)) return json({ error: "Invalid conversation" }, 400);
        const items = (await (await collection("social_messages")).find({ tenant, platform, account: acc, conversation: id }, { projection: { _id: 0 } }).sort({ created_at: -1 }).limit(200).toArray()).reverse();
        let incomingAt = null, total = 0, responses = 0;
        for (const m of items) {
          if (m.data?.postback) continue;
          const t = new Date(m.created_at).getTime();
          if (!Number.isFinite(t)) continue;
          if (m.data.incoming) incomingAt ??= t;
          else if (incomingAt !== null && t >= incomingAt) { total += t - incomingAt; responses++; incomingAt = null; }
        }
        return json({ items, averageResponseSeconds: responses ? Math.round(total / responses / 1000) : null, measuredResponses: responses });
      }
    }
    if (req.method === "POST") {
      const b = await req.json().catch(() => null);
      if (!b || typeof b !== "object" || Array.isArray(b)) return json({ error: "Invalid request body" }, 400);
      if (path === "retry") {
        if (!ident(b.id)) return json({ error: "Invalid job" }, 400);
        const r = await (await collection("social_jobs")).updateOne({ tenant, id: b.id, status: "dead" }, {
          $set: { status: "pending", attempts: 0, error: null, available_at: new Date(), updated_at: new Date() }
        });
        if (!r.matchedCount) return json({ error: "Dead job not found" }, 404);
        await audit(tenant, auth.userId, "job.retried", { id: b.id });
        return json({ success: true });
      }
      if (path === "select") {
        if (!Array.isArray(b.selected) || !b.selected.every(x => typeof x === "string") || !ident(b.ticket)) return json({ error: "Invalid selection" }, 400);
        const result = await MetaOAuthService.select(auth, b.ticket, b.selected);
        const selectedAccounts = result?.accounts || [];
        const granted = result?.granted || [];
        let provisionedCount = 0;
        const publishingSkipped = [];
        const bridgeErrors = [];
        const formatFollowers = (n) => {
          const val = Number(n || 0);
          return val > 1000000 ? `${(val / 1000000).toFixed(1)}M` : val > 1000 ? `${(val / 1000).toFixed(1)}K` : `${val}`;
        };
        for (const c of selectedAccounts) {
          const perm = metaPublishingPermissions(c.platform, c.tasks, granted);
          if (perm.canPublish === false) {
            publishingSkipped.push({ platform: c.platform, name: c.name, missingPermissions: perm.missingPermissions });
            continue;
          }
          // Safely bridge eligible Meta Page / IG Professional accounts into the tenant's legacy publisher accounts collection.
          // upsertAccount scopes strictly by organizationId + platform + providerAccountId, preserving existing _id and historical posts.
          try {
            if (c.platform === "facebook") {
              await upsertAccount({
                platform: "facebook",
                providerAccountId: String(c.id),
                pageId: String(c.pageId || c.id),
                userId: auth.userId,
                organizationId: tenant,
                accessToken: c.token,
                refreshToken: null,
                name: c.name,
                category: c.category || null,
                avatar: c.avatar || null,
                followers: c.followers || 0,
                followersFormatted: formatFollowers(c.followers),
                tasks: Array.isArray(c.tasks) ? c.tasks : null,
                grantedScopes: granted,
                source: "social_oauth",
                connectedAt: new Date().toISOString(),
                raw: { page_id: String(c.pageId || c.id) }
              });
              provisionedCount++;
            } else if (c.platform === "instagram") {
              await upsertAccount({
                platform: "instagram",
                providerAccountId: String(c.id),
                igUserId: String(c.id),
                linkedPageId: String(c.pageId),
                linkedPageName: c.pageName || null,
                userId: auth.userId,
                organizationId: tenant,
                accessToken: c.token,
                name: c.displayName || c.name || "Instagram Account",
                username: c.username || null,
                avatar: c.avatar || null,
                biography: c.biography || null,
                website: c.website || null,
                followers: c.followers || 0,
                followersFormatted: formatFollowers(c.followers),
                tasks: Array.isArray(c.tasks) ? c.tasks : null,
                grantedScopes: granted,
                source: "social_oauth",
                connectedAt: new Date().toISOString(),
                raw: { page_id: String(c.pageId) }
              });
              provisionedCount++;
            }
          } catch (bridgeErr) {
            bridgeErrors.push({ platform: c.platform, id: c.id, name: c.name, error: "Could not sync to publisher accounts." });
          }
        }
        if (provisionedCount > 0) {
          serverCache.revalidateTag(`user:${auth.userId}`);
          serverCache.revalidateTag(`org:${tenant}`);
          serverCache.revalidateTag("accounts");
        }
        return json({ success: true, provisionedCount, publishingSkipped, bridgeErrors, truncated: Boolean(result?.truncated) });
      }
      if (!["facebook", "instagram"].includes(b.platform) || !ident(b.account)) return json({ error: "Invalid account" }, 400);
      if (path === "disconnect") {
        const removed = await disconnectMetaDestination((await clientPromise).db("postfly"), {
          organizationId: tenant, platform: b.platform, providerAccountId: b.account
        });
        if (!removed.social && !removed.publisher) return json({ error: "Account not found" }, 404);
        serverCache.revalidateTag(`user:${auth.userId}`);
        serverCache.revalidateTag(`org:${tenant}`);
        serverCache.revalidateTag("accounts");
        await audit(tenant, auth.userId, "account.disconnected", { platform: b.platform, id: b.account });
        return json({ success: true });
      }
      const a = await account(tenant, b.platform, b.account);
      if (path === "sync") {
        await enqueue(tenant, "sync", { platform: b.platform, account: b.account }, `sync:${b.platform}:${b.account}:${Math.floor(Date.now() / 30000)}`);
        return json({ queued: true });
      }
      if (path === "subscribe") {
        const pageToken = open(a.token);
        const existingFields = await metaLeadFields({ id: String(a.page_id), access_token: pageToken }, process.env.META_APP_ID, graph);
        const mergedFields = [...new Set([...existingFields, "feed", "messages", "messaging_postbacks"])];
        const r = await graph(`${a.page_id}/subscribed_apps`, pageToken, {
          method: "POST",
          params: { subscribed_fields: mergedFields.join(",") }
        });
        if (!r.success) throw new Error("Subscription failed");
        await audit(tenant, auth.userId, "account.subscribed", { platform: b.platform, id: b.account, subscribedFields: mergedFields });
        return json({ success: true, subscribedFields: mergedFields });
      }
      if (path === "comment") {
        if (!ident(b.id) || !["reply", "hide", "unhide", "delete"].includes(b.action)) return json({ error: "Invalid comment action" }, 400);
        const filter = { tenant, platform: b.platform, account: b.account, id: b.id };
        const comments = await collection("social_comments");
        if (!await comments.findOne(filter)) return json({ error: "Comment not found" }, 404);
        if (b.action === "reply") {
          if (typeof b.text !== "string" || !b.text.trim() || b.text.length > 2000) return json({ error: "Invalid reply" }, 400);
          const replyText = b.text.trim();
          const result = await CommentService.reply(a, b.id, replyText);
          if (!result.id) throw new Error("Reply not confirmed");
          const nowIso = new Date().toISOString();
          if (b.platform === "instagram") {
            await comments.updateOne(filter, {
              $set: { replied: true },
              $push: { "data.replies.data": { id: result.id, text: replyText, username: a.name, timestamp: nowIso } }
            });
          } else {
            await comments.updateOne(filter, {
              $set: { replied: true },
              $push: { "data.comments.data": { id: result.id, message: replyText, from: { id: a.page_id, name: a.name }, created_time: nowIso } }
            });
          }
          await audit(tenant, auth.userId, "comment.reply", { id: b.id, replyId: result.id });
          return json({ success: true, replyId: result.id });
        } else {
          await CommentService.moderate(a, b.id, b.action);
          if (b.action === "delete") await comments.deleteOne(filter);
          else {
            const hidden = b.action === "hide";
            await comments.updateOne(filter, { $set: b.platform === "instagram" ? { "data.hidden": hidden, "data.is_hidden": hidden } : { "data.is_hidden": hidden, "data.hidden": hidden } });
          }
        }
        await audit(tenant, auth.userId, `comment.${b.action}`, { id: b.id });
        return json({ success: true });
      }
      if (["send", "assignment"].includes(path)) {
        if (!ident(b.id)) return json({ error: "Invalid conversation" }, 400);
        const c = await (await collection("social_conversations")).findOne({ tenant, platform: b.platform, account: b.account, id: b.id });
        if (!c) return json({ error: "Conversation not found" }, 404);
        if (path === "assignment") {
          await ConversationAssignmentService.update(tenant, auth.userId, b.platform, b.account, b.id, b.changes || {});
        } else {
          if ((!b.attachment && (typeof b.text !== "string" || !b.text.trim())) || (b.text && (typeof b.text !== "string" || b.text.length > 2000)))
            return json({ error: "Invalid message" }, 400);
          if (!messagingWindow(c.last_incoming)) return json({ error: "Standard 24-hour messaging window is closed" }, 409);
          const attachment = MessagingService.validateAttachment(b.attachment);
          if (attachment) await assertSafeExternalUrlWithDns(attachment.url);
          const result = await MessagingService.send(a, c.recipient, b.text?.trim(), c.last_incoming, attachment);
          if (!result.message_id) {
            const unconfirmedErr = new Error("Delivery not confirmed");
            unconfirmedErr.unconfirmed = true;
            throw unconfirmedErr;
          }
          await saveMessage(
            a,
            c.recipient,
            {
              id: result.message_id,
              message: b.text?.trim(),
              ...(attachment ? { attachments: [attachment] } : {}),
              created_time: new Date().toISOString()
            },
            false
          );
          await audit(tenant, auth.userId, "message.sent", { conversation: b.id, messageId: result.message_id });
        }
        return json({ success: true });
      }
    }
    return json({ error: "Not found" }, 404);
  } catch (err) {
    return mapSocialError(err);
  }
}
export const GET = handle;
export const POST = handle;
