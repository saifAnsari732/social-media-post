import { graph, graphList, open, seal, scopes, version, random, messagingWindow } from "./meta.mjs";
import { collection, socialCache, account, enqueue, audit, key } from "./store.mjs";

export class MetaOAuthService {
  static redirect() {
    if (!process.env.SOCIAL_META_REDIRECT_URI) throw new Error("Social OAuth redirect is not configured");
    return process.env.SOCIAL_META_REDIRECT_URI;
  }
  static async start(auth) {
    if (!process.env.META_APP_ID || !process.env.META_APP_SECRET) throw new Error("Meta app is not configured");
    const state = random();
    const cache = await socialCache();
    await cache.set(`social:oauth:${state}`, JSON.stringify({ tenant: auth.organizationId, user: auth.userId }), { EX: 600 });
    const url = new URL(`https://www.facebook.com/${version()}/dialog/oauth`);
    url.search = new URLSearchParams({ client_id: process.env.META_APP_ID, redirect_uri: this.redirect(), state, scope: scopes.join(",") });
    return { state, url: url.toString() };
  }
  static async finish(auth, state, code) {
    const cache = await socialCache();
    const stored = await cache.getDel(`social:oauth:${state}`);
    if (!stored) throw new Error("OAuth state expired");
    const context = JSON.parse(stored);
    if (context.tenant !== auth.organizationId || context.user !== auth.userId) throw new Error("OAuth session mismatch");
    const short = await graph("oauth/access_token", null, { params: {
      client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET,
      redirect_uri: this.redirect(), code
    }});
    const long = await graph("oauth/access_token", null, { params: {
      grant_type: "fb_exchange_token", client_id: process.env.META_APP_ID,
      client_secret: process.env.META_APP_SECRET, fb_exchange_token: short.access_token
    }});
    const permissions = await graphList("me/permissions", long.access_token);
    const granted = permissions.items.filter(x => x.status === "granted").map(x => x.permission);
    if (!granted.includes("pages_show_list")) throw new Error("Page access permission was declined");
    const pages = await graphList("me/accounts", long.access_token, {
      fields: "id,name,access_token,tasks,instagram_business_account{id,username,profile_picture_url}", limit: 100
    });
    if (pages.after) throw new Error("Page selection exceeds supported limit");
    const candidates = pages.items.filter(p => p.access_token).flatMap(p => [
      { platform: "facebook", id: p.id, name: p.name, pageId: p.id, token: p.access_token, tasks: p.tasks },
      ...(p.instagram_business_account ? [{ platform: "instagram", id: p.instagram_business_account.id,
        name: p.instagram_business_account.username || p.instagram_business_account.id, pageId: p.id,
        token: p.access_token, avatar: p.instagram_business_account.profile_picture_url, tasks: p.tasks }] : [])
    ]);
    const ticket = random();
    await cache.set(`social:selection:${ticket}`, seal({ ...context, candidates, granted }), { EX: 600 });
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
  }
  static async candidates(auth, ticket) {
    const encrypted = await (await socialCache()).get(`social:selection:${ticket}`);
    if (!encrypted) throw new Error("Selection expired");
    const data = open(encrypted);
    if (data.tenant !== auth.organizationId || data.user !== auth.userId) throw new Error("Selection session mismatch");
    return data.candidates.map(({ token, ...safe }) => safe);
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
      ? "id,text,timestamp,username,replies{id}" : "id,message,created_time,from,comment_count,is_hidden", limit: 100 });
  }
  static async reply(a, id, text) {
    return graph(`${id}/${a.platform === "instagram" ? "replies" : "comments"}`, open(a.token), { method: "POST", body: { message: text } });
  }
  static async moderate(a, id, action) {
    return graph(id, open(a.token), action === "delete" ? { method: "DELETE" }
      : { method: "POST", body: a.platform === "instagram" ? { hide: true } : { is_hidden: true } });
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
    const url = new URL(value.url);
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
          organizationId: tenant, userId: changes.assignedTo, status: { $ne: "removed" }
        });
        if (!member) throw new Error("Assignee is not an organization member");
      }
      allowed.assignedTo = changes.assignedTo || null;
    }
    const note = allowed.note;
    delete allowed.note;
    if (note) allowed.lastNoteAt = new Date().toISOString();
    const set=Object.fromEntries(Object.entries(allowed).map(([k,v])=>["data."+k,v]));
    const result=await (await collection("social_conversations")).updateOne({tenant,platform,account:accountId,id},{
      $set:{...set,updated_at:new Date()},...(note ? {$push:{"data.notes":{text:note,author:actor,at:new Date()}}} : {})
    });
    if (!result.matchedCount) throw new Error("Conversation not found");
    await audit(tenant, actor, "conversation.updated", { platform, accountId, id, fields: Object.keys(allowed) });
  }
}
