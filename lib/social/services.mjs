import { graph, graphList, discoverMetaPages, metaPublishingPermissions, open, seal, oauthScopes, version, random, messagingWindow } from "./meta.mjs";
import { collection, socialCache, account, enqueue, audit, key } from "./store.mjs";
import { assertSafeExternalUrl } from "../security/crypto.js";

export class MetaOAuthService {
  static redirect(origin = null) {
    if (process.env.SOCIAL_META_REDIRECT_URI) return process.env.SOCIAL_META_REDIRECT_URI;
    const base = origin || process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
    if (base) {
      try {
        return `${new URL(base).origin}/api/social/oauth/callback`;
      } catch {}
    }
    throw new Error("Social OAuth redirect is not configured");
  }
  static async start(auth, origin = null) {
    if (!process.env.META_APP_ID || !process.env.META_APP_SECRET) throw new Error("Meta app is not configured");
    const state = random();
    const redirectUri = this.redirect(origin);
    const cache = await socialCache();
    await cache.set(`social:oauth:${state}`, JSON.stringify({ tenant: auth.organizationId, user: auth.userId, redirectUri }), { EX: 600 });
    const url = new URL(`https://www.facebook.com/${version()}/dialog/oauth`);
    url.search = new URLSearchParams({
      client_id: process.env.META_APP_ID,
      redirect_uri: redirectUri,
      state,
      auth_type: "rerequest",
      scope: oauthScopes().join(",")
    });
    return { state, url: url.toString() };
  }
  static async finish(auth, state, code, origin = null) {
    const cache = await socialCache();
    const stored = await cache.getDel(`social:oauth:${state}`);
    if (!stored) throw new Error("OAuth state expired");
    const context = JSON.parse(stored);
    if (context.tenant !== auth.organizationId || context.user !== auth.userId) throw new Error("OAuth session mismatch");
    const redirectUri = context.redirectUri || this.redirect(origin);
    const short = await graph("oauth/access_token", null, { params: {
      client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET,
      redirect_uri: redirectUri, code
    }});
    const long = await graph("oauth/access_token", null, { params: {
      grant_type: "fb_exchange_token", client_id: process.env.META_APP_ID,
      client_secret: process.env.META_APP_SECRET, fb_exchange_token: short.access_token
    }});
    const permissions = await graphList("me/permissions", long.access_token);
    const granted = permissions.items.filter(x => x.status === "granted").map(x => x.permission);
    if (!granted.includes("pages_show_list")) throw new Error("Page access permission was declined");
    const baseFields = "id,name,access_token,tasks,fan_count,category,picture";
    const igFields = "instagram_business_account{id,username,name,profile_picture_url,followers_count,biography,website}";
    const includeIg = granted.includes("instagram_basic");
    let discovered = await discoverMetaPages(long.access_token, {
      fields: includeIg ? `${baseFields},${igFields}` : baseFields
    });
    const hasPermErr =
      (discovered.errorCodes || []).some((c) => c === 10 || c === 200) ||
      (discovered.warnings || []).some((w) => /\(#(?:10|200)\)|permission|instagram_business_account/i.test(w));
    if (includeIg && hasPermErr && (discovered.pages.length === 0 || (discovered.strategyCounts?.accounts || 0) === 0)) {
      const retry = await discoverMetaPages(long.access_token, { fields: baseFields });
      const merged = new Map();
      for (const p of retry.pages || []) merged.set(String(p.id), p);
      for (const p of discovered.pages || []) {
        const pid = String(p.id);
        const prev = merged.get(pid);
        merged.set(pid, prev ? { ...prev, ...p, access_token: p.access_token || prev.access_token } : p);
      }
      discovered = {
        ...retry,
        pages: Array.from(merged.values()),
        truncated: Boolean(discovered.truncated || retry.truncated)
      };
    }
    const skippedNoTokenCount = discovered.pages.filter(p => !p.access_token).length;
    const candidates = discovered.pages.filter(p => p.access_token).flatMap(p => {
      const fbPerm = metaPublishingPermissions("facebook", p.tasks, granted);
      const fbEntry = {
        platform: "facebook",
        id: String(p.id),
        name: p.name,
        pageId: String(p.id),
        token: p.access_token,
        tasks: p.tasks || null,
        category: p.category || null,
        avatar: p.picture?.data?.url || null,
        followers: p.fan_count || 0,
        canPublish: fbPerm.canPublish,
        missingPublishingPermissions: fbPerm.missingPermissions
      };
      if (!p.instagram_business_account?.id) return [fbEntry];
      const ig = p.instagram_business_account;
      const igPerm = metaPublishingPermissions("instagram", p.tasks, granted);
      return [
        fbEntry,
        {
          platform: "instagram",
          id: String(ig.id),
          name: ig.username || ig.name || String(ig.id),
          displayName: ig.name || ig.username || String(ig.id),
          username: ig.username || null,
          pageId: String(p.id),
          pageName: p.name || null,
          token: p.access_token,
          avatar: ig.profile_picture_url || null,
          biography: ig.biography || null,
          website: ig.website || null,
          followers: ig.followers_count || 0,
          tasks: p.tasks || null,
          canPublish: igPerm.canPublish,
          missingPublishingPermissions: igPerm.missingPermissions
        }
      ];
    });
    const ticket = random();
    await cache.set(`social:selection:${ticket}`, seal({ ...context, candidates, granted, truncated: discovered.truncated, skippedNoTokenCount }), { EX: 600 });
    return ticket;
  }
  static async select(auth, ticket, selected) {
    const cache = await socialCache();
    const encrypted = await cache.getDel(`social:selection:${ticket}`);
    if (!encrypted) throw new Error("Selection expired");
    const data = open(encrypted);
    if (data.tenant !== auth.organizationId || data.user !== auth.userId) throw new Error("Selection session mismatch");
    const chosen = data.candidates.filter(c => selected.includes(`${c.platform}:${c.id}`));
    if (!chosen.length || chosen.length !== new Set(selected).size) throw new Error("Invalid account selection");
    for (const c of chosen) {
      const required = c.platform === "instagram" ? ["instagram_basic"] : ["pages_read_engagement"];
      if (required.some(p => !data.granted.includes(p))) throw new Error("Required permissions were declined");
      const { token, ...metadata } = c;
      await (await collection("social_accounts")).updateOne({_id:key(auth.organizationId,c.platform,c.id)},{$set:{
        tenant:auth.organizationId,platform:c.platform,id:c.id,name:c.name,page_id:c.pageId,token:seal(token),
        metadata:{...metadata,granted:data.granted},status:"connected",updated_at:new Date()
      }},{upsert:true});
      await enqueue(auth.organizationId, "sync", { platform: c.platform, account: c.id });
      await audit(auth.organizationId, auth.userId, "account.connected", { platform: c.platform, id: c.id });
    }
    return { accounts: chosen, granted: data.granted, truncated: Boolean(data.truncated) };
  }
  static async candidates(auth, ticket) {
    const encrypted = await (await socialCache()).get(`social:selection:${ticket}`);
    if (!encrypted) throw new Error("Selection expired");
    const data = open(encrypted);
    if (data.tenant !== auth.organizationId || data.user !== auth.userId) throw new Error("Selection session mismatch");
    return data.candidates.map(({ token, ...safe }) => safe);
  }
  static async selectionInfo(auth, ticket) {
    const encrypted = await (await socialCache()).get(`social:selection:${ticket}`);
    if (!encrypted) throw new Error("Selection expired");
    const data = open(encrypted);
    if (data.tenant !== auth.organizationId || data.user !== auth.userId) throw new Error("Selection session mismatch");
    return {
      accounts: data.candidates.map(({ token, ...safe }) => safe),
      truncated: Boolean(data.truncated),
      skippedNoTokenCount: Number(data.skippedNoTokenCount || 0)
    };
  }
}
export class InstagramService {
  static posts(a) { return graphList(`${a.id}/media`, open(a.token), { fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count", limit: 100 }); }
}
export class FacebookService {
  static posts(a) { return graphList(`${a.id}/posts`, open(a.token), { fields: "id,message,created_time,permalink_url,attachments,likes.limit(0).summary(true),comments.limit(0).summary(true)", limit: 100 }); }
}
export class CommentService {
  static list(a, post) {
    return graphList(`${post}/comments`, open(a.token), { fields: a.platform === "instagram"
      ? "id,text,timestamp,username,hidden,replies{id,text,timestamp,username}" : "id,message,created_time,from,comment_count,is_hidden,comments{id,message,created_time,from}", limit: 100 });
  }
  static async reply(a, id, text) {
    return graph(`${id}/${a.platform === "instagram" ? "replies" : "comments"}`, open(a.token), { method: "POST", body: { message: text } });
  }
  static async moderate(a, id, action) {
    if (action === "delete") return graph(id, open(a.token), { method: "DELETE" });
    if (action !== "hide" && action !== "unhide") throw new Error("Unsupported moderation action");
    const hidden = action === "hide";
    return graph(id, open(a.token), { method: "POST", body: a.platform === "instagram" ? { hide: hidden } : { is_hidden: hidden } });
  }
}
export class MessagingService {
  static async send(a, recipient, text, lastIncoming, attachment) {
    if (!messagingWindow(lastIncoming)) throw new Error("The standard 24-hour messaging window is closed");
    return graph(`${a.page_id}/messages`, open(a.token), { method: "POST", body: {
      recipient: { id: recipient }, message: attachment ? { attachment:{ type:attachment.type,payload:{ url:attachment.url } } } : { text },
      ...(a.platform === "facebook" ? { messaging_type: "RESPONSE" } : {})
    }});
  }
  static validateAttachment(value) {
    if (!value) return null;
    if (!["image","video","audio","file"].includes(value.type)) throw new Error("Unsupported attachment");
    const url = new URL(assertSafeExternalUrl(value.url));
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("HTTPS attachment URL required");
    return { type:value.type,url:url.toString() };
  }
}
export class ConversationAssignmentService {
  static async update(tenant, actor, platform, accountId, id, changes) {
    const allowed = {};
    if (["open","closed"].includes(changes.status)) allowed.status = changes.status;
    if (["low","normal","high"].includes(changes.priority)) allowed.priority = changes.priority;
    if (Array.isArray(changes.tags)) allowed.tags = changes.tags.slice(0, 20).map(x => String(x).slice(0,80));
    if (typeof changes.note === "string") allowed.note = changes.note.slice(0,4000);
    if (changes.assignedTo !== undefined) {
      if (changes.assignedTo) {
        const client = await (await import("../mongodb.js")).default;
        const member = await client.db("postfly").collection("organization_memberships").findOne({
          organizationId: tenant, userId: changes.assignedTo, status: /^active$/i
        });
        if (!member) throw new Error("Assignee is not an organization member");
      }
      allowed.assignedTo = changes.assignedTo || null;
    }
    const note = allowed.note;
    delete allowed.note;
    const nowIso = new Date().toISOString();
    if (note) allowed.lastNoteAt = nowIso;
    const set=Object.fromEntries(Object.entries(allowed).map(([k,v])=>["data."+k,v]));
    const result=await (await collection("social_conversations")).updateOne({tenant,platform,account:accountId,id},{
      $set:{...set,updated_at:nowIso},...(note ? {$push:{"data.notes":{text:note,author:actor,at:nowIso}}} : {})
    });
    if (!result.matchedCount) throw new Error("Conversation not found");
    await audit(tenant, actor, "conversation.updated", { platform, accountId, id, fields: Object.keys(allowed) });
  }
}
