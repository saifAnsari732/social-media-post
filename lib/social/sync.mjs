import { graphList, graph, open } from "./meta.mjs";
import crypto from "node:crypto";
import { collection, key, account, enqueue } from "./store.mjs";
import { InstagramService, FacebookService, CommentService } from "./services.mjs";

export function normalizeTimestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 0 && value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const str = String(value).trim();
  if (!str) return null;
  // Normalize Meta Graph "+0000" timezone offsets into standard ISO "+00:00"
  const normalized = str.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const d = new Date(normalized);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

async function validateToken(a) {
  const appId = process.env.META_APP_ID, secret = process.env.META_APP_SECRET;
  if (!appId || !secret) throw new Error("Meta credentials missing");
  const d = await graph("debug_token", `${appId}|${secret}`, { params: { input_token: open(a.token) } });
  if (!d.data?.is_valid || (d.data.expires_at && d.data.expires_at * 1000 < Date.now())) {
    await (await collection("social_accounts")).updateOne(
      { tenant: a.tenant, platform: a.platform, id: a.id },
      { $set: { status: "reconnect", updated_at: new Date() } }
    );
    const err = new Error("Reconnect account");
    err.metaCode = 190;
    throw err;
  }
}

async function recentPosts(a) {
  const cutoff = new Date(a.metadata.lastSyncAt).getTime() - 48 * 3600000;
  const fields = a.platform === "instagram"
    ? "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count"
    : "id,message,created_time,permalink_url,attachments,likes.limit(0).summary(true),comments.limit(0).summary(true)";
  let after, items = [];
  do {
    const d = await graph(`${a.id}/${a.platform === "instagram" ? "media" : "posts"}`, open(a.token), { params: { fields, limit: 100, after } });
    const page = d.data || [];
    items.push(...page);
    // Stop early only when every item on this page is older than the cutoff (avoids pinned posts terminating sync).
    if (page.length > 0 && page.every(p => {
      const ts = normalizeTimestamp(p.timestamp || p.created_time);
      return ts !== null && new Date(ts).getTime() < cutoff;
    })) {
      return { items, after: null };
    }
    const next = d.paging?.next && d.paging?.cursors?.after;
    if (!next || next === after) return { items, after: null };
    after = next;
  } while (items.length < 300);
  return { items, after };
}

export async function savePost(a, p) {
  const date = normalizeTimestamp(p.timestamp || p.created_time);
  await (await collection("social_posts")).updateOne(
    { _id: key(a.tenant, a.platform, a.id, p.id) },
    {
      $set: {
        tenant: a.tenant,
        platform: a.platform,
        account: a.id,
        id: p.id,
        data: p,
        published_at: date,
        updated_at: new Date().toISOString()
      }
    },
    { upsert: true }
  );
}

export async function saveComment(a, post, c, { authoritativeReplies = false, preserveReplies = false, preserveCreatedAt = false } = {}) {
  const normalizedTs = normalizeTimestamp(c.timestamp || c.created_time);
  const date = normalizedTs || new Date().toISOString();
  const existing = (preserveReplies || preserveCreatedAt)
    ? await (await collection("social_comments")).findOne({ _id: key(a.tenant, a.platform, a.id, c.id) })
    : null;
  const normalizedData = {
    ...(preserveReplies && existing?.data ? existing.data : {}),
    ...c,
    id: c.id,
    ...(c.text === undefined && c.message !== undefined ? { message: c.message } : {}),
    ...(c.username === undefined && c.from?.username ? { username: c.from.username } : {}),
    ...(normalizedTs ? { timestamp: c.timestamp ? normalizedTs : undefined, created_time: c.created_time ? normalizedTs : undefined } : {})
  };
  if (preserveReplies && existing?.data) {
    if (!Array.isArray(c.replies?.data) && existing.data.replies) normalizedData.replies = existing.data.replies;
    if (!Array.isArray(c.comments?.data) && existing.data.comments) normalizedData.comments = existing.data.comments;
  }
  if (normalizedData.timestamp === undefined) delete normalizedData.timestamp;
  if (normalizedData.created_time === undefined) delete normalizedData.created_time;

  const hasRemoteReplies = Boolean(
    (Array.isArray(c.replies?.data) && c.replies.data.length > 0) ||
    (Array.isArray(c.comments?.data) && c.comments.data.length > 0) ||
    Number(c.comment_count || 0) > 0
  );
  const finalCreatedAt = preserveCreatedAt && existing?.created_at ? existing.created_at : date;
  const updateDoc = {
    $set: {
      tenant: a.tenant,
      platform: a.platform,
      account: a.id,
      id: c.id,
      post_id: post,
      data: normalizedData,
      created_at: finalCreatedAt,
      ...(authoritativeReplies ? { replied: hasRemoteReplies } : {})
    }
  };
  if (!authoritativeReplies) {
    if (hasRemoteReplies) updateDoc.$max = { replied: true };
    else updateDoc.$setOnInsert = { replied: false };
  }
  await (await collection("social_comments")).updateOne(
    { _id: key(a.tenant, a.platform, a.id, c.id) },
    updateDoc,
    { upsert: true }
  );
}

export async function saveMessage(a, recipient, m, incoming, name, opensWindow = incoming) {
  const normalizedTs = normalizeTimestamp(m.created_time);
  // Never invent current time for window eligibility on historical messages missing timestamps.
  const canOpenWindow = Boolean(opensWindow && normalizedTs);
  const date = normalizedTs || new Date().toISOString();
  const data = { ...(name ? { name } : {}), recipient };
  const scope = { tenant: a.tenant, platform: a.platform, account: a.id };
  const normalizedAttachments = Array.isArray(m.attachments)
    ? m.attachments
    : Array.isArray(m.attachments?.data)
      ? m.attachments.data
      : m.attachments
        ? [m.attachments]
        : undefined;
  const msgData = {
    ...m,
    ...(normalizedAttachments ? { attachments: normalizedAttachments } : {}),
    created_time: date,
    incoming
  };
  await (await collection("social_conversations")).updateOne(
    { _id: key(a.tenant, a.platform, a.id, recipient) },
    {
      $set: {
        ...scope,
        id: recipient,
        recipient,
        ...Object.fromEntries(Object.entries(data).map(([k, v]) => ["data." + k, v]))
      },
      $max: { updated_at: date, ...(canOpenWindow ? { last_incoming: date } : {}) }
    },
    { upsert: true }
  );
  await (await collection("social_messages")).updateOne(
    { _id: key(a.tenant, a.platform, a.id, recipient, m.id) },
    { $setOnInsert: { ...scope, conversation: recipient, id: m.id, data: msgData, created_at: date } },
    { upsert: true }
  );
}

export class SocialSyncService {
  static async sync(tenant, platform, id) {
    const a = await account(tenant, platform, id);
    await validateToken(a);
    let hasContinuation = false;
    let partialError = null;
    const syncStartedAt = new Date().toISOString();
    const posts = a.metadata?.lastSyncAt
      ? await recentPosts(a)
      : await (platform === "instagram" ? InstagramService : FacebookService).posts(a);
    for (const p of posts.items) {
      await savePost(a, p);
      try {
        const comments = await CommentService.list(a, p.id);
        for (const c of comments.items) {
          await saveComment(a, p.id, c, { authoritativeReplies: !comments.after });
        }
        if (comments.after) {
          hasContinuation = true;
          await enqueue(tenant, "comments", { platform, account: id, post: p.id, after: comments.after }, `comments:${platform}:${id}:${p.id}:${comments.after}`);
        }
      } catch (postErr) {
        if (Number(postErr?.metaCode) === 190) throw postErr;
        partialError = "Some post comments could not be synced; check post availability and permissions.";
      }
    }
    if (posts.after) {
      hasContinuation = true;
      await enqueue(tenant, "posts", { platform, account: id, after: posts.after }, `posts:${platform}:${id}:${posts.after}`);
    }
    let messagingWarning = null;
    try {
      const conversations = await graphList(`${a.page_id}/conversations`, open(a.token), {
        platform: platform === "instagram" ? "instagram" : "messenger",
        fields: "id,participants,updated_time",
        limit: 50
      });
      for (const c of conversations.items) {
        const paged = await this.conversation(a, c);
        if (paged) hasContinuation = true;
      }
      if (conversations.after) {
        hasContinuation = true;
        await enqueue(tenant, "conversations", { platform, account: id, after: conversations.after }, `conversations:${platform}:${id}:${conversations.after}`);
      }
    } catch (convErr) {
      if (Number(convErr?.metaCode) === 190) throw convErr;
      messagingWarning = "Conversations could not be synced; check messaging permissions.";
    }
    await (await collection("social_accounts")).updateOne(
      { tenant, platform, id },
      {
        $set: {
          "metadata.syncStartedAt": syncStartedAt,
          "metadata.lastSyncAttemptAt": syncStartedAt,
          "metadata.syncState": (hasContinuation || partialError) ? "partial" : "complete",
          // Only advance incremental cutoff when all pages finished without queued continuations or partial errors.
          ...(!hasContinuation && !partialError ? { "metadata.lastSyncAt": syncStartedAt } : {}),
          "metadata.syncError": partialError,
          "metadata.syncPartialError": Boolean(partialError),
          "metadata.messagingError": messagingWarning,
          updated_at: new Date()
        }
      }
    );
  }

  static async finalizeIfComplete(tenant, platform, id, excludeJobId = null) {
    const jobs = await collection("social_jobs");
    const remaining = await jobs.countDocuments({
      tenant,
      kind: { $in: ["posts", "comments", "conversations", "messages"] },
      "payload.platform": platform,
      "payload.account": id,
      status: { $in: ["pending", "processing"] },
      ...(excludeJobId ? { id: { $ne: excludeJobId } } : {})
    });
    if (remaining > 0) return false;
    const accounts = await collection("social_accounts");
    const row = await accounts.findOne({ tenant, platform, id }, { projection: { metadata: 1 } });
    if (!row || row.metadata?.syncState !== "partial") return false;
    const syncStartRaw = row.metadata?.syncStartedAt || row.metadata?.lastSyncAttemptAt || null;
    const syncStartDate = syncStartRaw ? new Date(syncStartRaw) : null;
    const deadFilter = {
      tenant,
      kind: { $in: ["posts", "comments", "conversations", "messages"] },
      "payload.platform": platform,
      "payload.account": id,
      status: "dead",
      ...(syncStartDate && Number.isFinite(syncStartDate.getTime())
        ? {
            $or: [
              { created_at: { $gte: syncStartDate } },
              { created_at: { $exists: false }, updated_at: { $gte: syncStartDate } }
            ]
          }
        : {})
    };
    const deadCount = await jobs.countDocuments(deadFilter);
    const hasPartialErr = Boolean(row.metadata?.syncPartialError);
    const allClean = deadCount === 0 && !hasPartialErr;
    const completedAt = row.metadata?.syncStartedAt || row.metadata?.lastSyncAttemptAt || new Date().toISOString();
    await accounts.updateOne(
      { tenant, platform, id },
      {
        $set: {
          "metadata.syncState": allClean ? "complete" : "partial",
          ...(allClean ? { "metadata.lastSyncAt": completedAt, "metadata.syncError": null, "metadata.syncPartialError": false } : {}),
          updated_at: new Date()
        }
      }
    );
    return allClean;
  }

  static async conversation(a, c) {
    const participants = c.participants?.data || [];
    const self = new Set([a.id, a.page_id].map(String));
    const other = participants.find(p => !self.has(String(p.id)));
    if (!other) return false;
    const displayName = other.name || other.username || undefined;
    const messages = await graphList(`${c.id}/messages`, open(a.token), {
      fields: "id,message,from,to,created_time,attachments",
      limit: 50
    });
    for (const m of messages.items) {
      const incoming = Boolean(m.from?.id && !self.has(String(m.from.id)));
      await saveMessage(a, other.id, m, incoming, displayName, incoming);
    }
    if (messages.after) {
      await enqueue(
        a.tenant,
        "messages",
        { platform: a.platform, account: a.id, conversation: c.id, recipient: other.id, name: displayName, after: messages.after },
        `messages:${a.platform}:${a.id}:${c.id}:${messages.after}`
      );
      return true;
    }
    return false;
  }

  static async page(tenant, kind, p) {
    const a = await account(tenant, p.platform, p.account);
    if (kind === "messages") {
      const d = await graph(`${p.conversation}/messages`, open(a.token), {
        params: { after: p.after, limit: 50, fields: "id,message,from,to,created_time,attachments" }
      });
      const self = new Set([a.id, a.page_id].map(String));
      for (const m of d.data || []) {
        const incoming = Boolean(m.from?.id && !self.has(String(m.from.id)));
        await saveMessage(a, p.recipient, m, incoming, p.name, incoming);
      }
      const next = d.paging?.next && d.paging?.cursors?.after;
      if (next && next !== p.after) {
        await enqueue(tenant, kind, { ...p, after: next }, `messages:${p.platform}:${p.account}:${p.conversation}:${next}`);
      }
    } else if (kind === "comments") {
      const fields = a.platform === "instagram"
        ? "id,text,timestamp,username,hidden,replies{id,text,timestamp,username}"
        : "id,message,created_time,from,comment_count,is_hidden,comments{id,message,created_time,from}";
      const d = await graph(`${p.post}/comments`, open(a.token), { params: { after: p.after, limit: 100, fields } });
      const next = d.paging?.next && d.paging?.cursors?.after;
      const hasMore = Boolean(next && next !== p.after);
      for (const c of d.data || []) await saveComment(a, p.post, c, { authoritativeReplies: !hasMore });
      if (hasMore) {
        await enqueue(tenant, kind, { ...p, after: next }, `comments:${p.platform}:${p.account}:${p.post}:${next}`);
      }
    } else if (kind === "posts") {
      const fields = a.platform === "instagram"
        ? "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count"
        : "id,message,created_time,permalink_url,attachments,likes.limit(0).summary(true),comments.limit(0).summary(true)";
      const d = await graph(`${a.id}/${a.platform === "instagram" ? "media" : "posts"}`, open(a.token), {
        params: { fields, after: p.after, limit: 100 }
      });
      for (const post of d.data || []) {
        await savePost(a, post);
        await enqueue(tenant, "comments", { platform: p.platform, account: p.account, post: post.id, after: null }, `comments:${p.platform}:${p.account}:${post.id}:start`);
      }
      const next = d.paging?.next && d.paging?.cursors?.after;
      if (next && next !== p.after) {
        await enqueue(tenant, kind, { ...p, after: next }, `posts:${p.platform}:${p.account}:${next}`);
      }
    } else if (kind === "conversations") {
      const d = await graph(`${a.page_id}/conversations`, open(a.token), {
        params: {
          after: p.after,
          limit: 50,
          platform: a.platform === "instagram" ? "instagram" : "messenger",
          fields: "id,participants,updated_time"
        }
      });
      for (const c of d.data || []) await this.conversation(a, c);
      const next = d.paging?.next && d.paging?.cursors?.after;
      if (next && next !== p.after) {
        await enqueue(tenant, kind, { ...p, after: next }, `conversations:${p.platform}:${p.account}:${next}`);
      }
    }
  }
}

export async function processEvent(tenant, payload) {
  const a = await account(tenant, payload.platform, payload.account);
  const entry = payload.entry || {};
  const self = new Set([a.id, a.page_id].map(String));
  for (const e of entry.messaging || []) {
    if (!e.sender?.id || self.has(String(e.sender.id))) continue;
    const date = normalizeTimestamp(e.timestamp) || new Date().toISOString();
    if (e.postback) {
      const id = e.postback.mid || `postback:${e.sender.id}:${e.timestamp}:${e.postback.payload || ""}`;
      await saveMessage(a, e.sender.id, { id, message: e.postback.title || "Postback", postback: e.postback, created_time: date }, true, undefined, false);
      continue;
    }
    if (!e.message || e.message.is_echo || !e.message.mid) continue;
    await saveMessage(a, e.sender.id, { id: e.message.mid, message: e.message.text, attachments: e.message.attachments, created_time: date }, true, undefined, Boolean(normalizeTimestamp(e.timestamp)));
  }
  for (const change of entry.changes || []) {
    const v = change.value || {};
    if (change.field === "mentions") {
      const id = crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
      await (await collection("social_notifications")).updateOne(
        { _id: key(tenant, a.platform, a.id, id) },
        {
          $setOnInsert: {
            tenant,
            platform: a.platform,
            account: a.id,
            id,
            data: { type: "mention", ...v },
            created_at: new Date().toISOString()
          }
        },
        { upsert: true }
      );
    }
    if (change.field === "comments" && v.id && v.media?.id) {
      await saveComment(a, v.media.id, {
        ...v,
        id: v.id,
        username: v.username || v.from?.username,
        ...(v.timestamp ? { timestamp: normalizeTimestamp(v.timestamp) } : {})
      }, { preserveReplies: true, preserveCreatedAt: true });
      if (v.parent_id && v.parent_id !== v.id) {
        await (await collection("social_comments")).updateOne(
          { _id: key(tenant, a.platform, a.id, v.parent_id) },
          { $set: { replied: true } }
        );
      }
    }
    if (change.field === "feed" && v.item === "comment" && v.comment_id && v.post_id) {
      if (v.verb === "remove") {
        await (await collection("social_comments")).deleteOne({ tenant, platform: a.platform, account: a.id, id: v.comment_id });
      } else if (v.verb === "hide" || v.verb === "unhide") {
        const hidden = v.verb === "hide";
        await (await collection("social_comments")).updateOne(
          { tenant, platform: a.platform, account: a.id, id: v.comment_id },
          { $set: { "data.is_hidden": hidden, "data.hidden": hidden } }
        );
      } else if (v.verb === "add" || v.verb === "edited") {
        await saveComment(a, v.post_id, {
          ...v,
          id: v.comment_id,
          ...(v.created_time ? { created_time: normalizeTimestamp(v.created_time) } : {})
        }, { preserveReplies: true, preserveCreatedAt: v.verb === "edited" });
        if (v.verb === "add" && v.parent_id && v.parent_id !== v.post_id && v.parent_id !== v.comment_id) {
          await (await collection("social_comments")).updateOne(
            { _id: key(tenant, a.platform, a.id, v.parent_id) },
            { $set: { replied: true } }
          );
        }
      }
    }
  }
}
