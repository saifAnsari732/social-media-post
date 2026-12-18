import { graphList, graph, open } from "./meta.mjs";
import crypto from "node:crypto";
import { collection, key, account, enqueue } from "./store.mjs";
import { InstagramService, FacebookService, CommentService } from "./services.mjs";

async function validateToken(a) {
  const appId = process.env.META_APP_ID, secret = process.env.META_APP_SECRET;
  if (!appId || !secret) throw new Error("Meta credentials missing");
  const d = await graph("debug_token",`${appId}|${secret}`,{ params:{ input_token:open(a.token) } });
  if (!d.data?.is_valid || (d.data.expires_at && d.data.expires_at * 1000 < Date.now())) {
    await (await collection("social_accounts")).updateOne({tenant:a.tenant,platform:a.platform,id:a.id},
      {$set:{status:"reconnect",updated_at:new Date()}});
    throw new Error("Reconnect account");
  }
}
async function recentPosts(a) {
  const cutoff = new Date(a.metadata.lastSyncAt).getTime() - 48*3600000;
  const fields = a.platform === "instagram" ? "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count"
    : "id,message,created_time,permalink_url,attachments,likes.limit(0).summary(true),comments.limit(0).summary(true)";
  let after, items = [];
  do {
    const d = await graph(`${a.id}/${a.platform === "instagram" ? "media" : "posts"}`,open(a.token),{ params:{ fields,limit:100,after } });
    const page = d.data || [];
    items.push(...page);
    if (page.some(p=>new Date(p.timestamp || p.created_time).getTime() < cutoff)) return { items,after:null };
    const next = d.paging?.next && d.paging?.cursors?.after;
    if (!next || next === after) return { items,after:null };
    after = next;
  } while (items.length < 300);
  return { items,after };
}
export async function savePost(a, p) {
  const date = p.timestamp || p.created_time || null;
  await (await collection("social_posts")).updateOne({_id:key(a.tenant,a.platform,a.id,p.id)},{$set:{
    tenant:a.tenant,platform:a.platform,account:a.id,id:p.id,data:p,published_at:date,updated_at:new Date()
  }},{upsert:true});
}
export async function saveComment(a, post, c) {
  const date = c.timestamp || c.created_time || new Date().toISOString();
  const replied = Boolean(c.replies?.data?.length);
  await (await collection("social_comments")).updateOne({_id:key(a.tenant,a.platform,a.id,c.id)},{
    $set:{tenant:a.tenant,platform:a.platform,account:a.id,id:c.id,post_id:post,data:c,created_at:date},
    ...(replied ? {$max:{replied:true}} : {$setOnInsert:{replied:false}})
  },{upsert:true});
}
export async function saveMessage(a, recipient, m, incoming, name, opensWindow = incoming) {
  const date = m.created_time || new Date().toISOString();
  const data = { ...(name ? { name } : {}), recipient };
  const scope={tenant:a.tenant,platform:a.platform,account:a.id};
  await (await collection("social_conversations")).updateOne({_id:key(a.tenant,a.platform,a.id,recipient)},{
    $set:{...scope,id:recipient,recipient,...Object.fromEntries(Object.entries(data).map(([k,v])=>["data."+k,v]))},
    $max:{updated_at:date,...(opensWindow ? {last_incoming:date} : {})}
  },{upsert:true});
  await (await collection("social_messages")).updateOne({_id:key(a.tenant,a.platform,a.id,recipient,m.id)},{$setOnInsert:{
    ...scope,conversation:recipient,id:m.id,data:{...m,incoming},created_at:date
  }},{upsert:true});
}
export class SocialSyncService {
  static async sync(tenant, platform, id) {
    const a = await account(tenant,platform,id);
    await validateToken(a);
    const posts = a.metadata.lastSyncAt ? await recentPosts(a) : await (platform === "instagram" ? InstagramService : FacebookService).posts(a);
    for (const p of posts.items) {
      await savePost(a,p);
      const comments = await CommentService.list(a,p.id);
      for (const c of comments.items) await saveComment(a,p.id,c);
      if (comments.after) await enqueue(tenant,"comments",{ platform, account:id, post:p.id, after:comments.after });
    }
    if (posts.after) await enqueue(tenant,"posts",{ platform, account:id, after:posts.after });
    const conversations = await graphList(`${a.page_id}/conversations`,open(a.token),{
      platform: platform === "instagram" ? "instagram" : "messenger", fields:"id,participants,updated_time",limit:50
    });
    for (const c of conversations.items) await this.conversation(a,c);
    if (conversations.after) await enqueue(tenant,"conversations",{ platform, account:id, after:conversations.after });
    await (await collection("social_accounts")).updateOne({tenant,platform,id},{$set:{
      "metadata.lastSyncAt":new Date().toISOString(),"metadata.syncError":null,updated_at:new Date()
    }});
  }
  static async conversation(a,c) {
    const participants = c.participants?.data || [];
    const self = new Set([a.id,a.page_id]);
    const other = participants.find(p => !self.has(p.id));
    if (!other) return;
    const messages = await graphList(`${c.id}/messages`,open(a.token),{
      fields:"id,message,from,to,created_time,attachments",limit:50
    });
    for (const m of messages.items) await saveMessage(a,other.id,m,Boolean(m.from?.id && !self.has(m.from.id)),other.name);
    if (messages.after) await enqueue(a.tenant,"messages",{ platform:a.platform,account:a.id,conversation:c.id,recipient:other.id,name:other.name,after:messages.after });
  }
  static async page(tenant, kind, p) {
    const a = await account(tenant,p.platform,p.account);
    if (kind === "messages") {
      const d = await graph(`${p.conversation}/messages`,open(a.token),{ params:{ after:p.after,limit:50,fields:"id,message,from,to,created_time,attachments" } });
      for (const m of d.data || []) await saveMessage(a,p.recipient,m,Boolean(m.from?.id && ![a.id,a.page_id].includes(m.from.id)),p.name);
      if (d.paging?.next && d.paging?.cursors?.after) await enqueue(tenant,kind,{ ...p,after:d.paging.cursors.after });
    } else if (kind === "comments") {
      const d = await graph(`${p.post}/comments`,open(a.token),{ params:{ after:p.after,limit:100,
        fields:a.platform === "instagram" ? "id,text,timestamp,username,replies{id}" : "id,message,created_time,from,comment_count,is_hidden" } });
      for (const c of d.data || []) await saveComment(a,p.post,c);
      if (d.paging?.next && d.paging?.cursors?.after) await enqueue(tenant,kind,{ ...p,after:d.paging.cursors.after });
    } else if (kind === "posts") {
      const fields = a.platform === "instagram" ? "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count"
        : "id,message,created_time,permalink_url,attachments,likes.limit(0).summary(true),comments.limit(0).summary(true)";
      const d = await graph(`${a.id}/${a.platform === "instagram" ? "media" : "posts"}`,open(a.token),{ params:{ fields,after:p.after,limit:100 } });
      for (const post of d.data || []) {
        await savePost(a,post);
        await enqueue(tenant,"comments",{ ...p,post:post.id,after:null });
      }
      if (d.paging?.next && d.paging?.cursors?.after) await enqueue(tenant,kind,{ ...p,after:d.paging.cursors.after });
    } else if (kind === "conversations") {
      const d = await graph(`${a.page_id}/conversations`,open(a.token),{ params:{ after:p.after,limit:50,
        platform:a.platform === "instagram" ? "instagram" : "messenger",fields:"id,participants,updated_time" } });
      for (const c of d.data || []) await this.conversation(a,c);
      if (d.paging?.next && d.paging?.cursors?.after) await enqueue(tenant,kind,{ ...p,after:d.paging.cursors.after });
    }
  }
}
export async function processEvent(tenant, payload) {
  const a = await account(tenant,payload.platform,payload.account);
  const entry = payload.entry;
  for (const e of entry.messaging || []) {
    if (e.postback && e.sender?.id) {
      const date = new Date(e.timestamp || Date.now()).toISOString();
      const id = e.postback.mid || `postback:${e.sender.id}:${e.timestamp}:${e.postback.payload || ""}`;
      await saveMessage(a,e.sender.id,{ id,message:e.postback.title || "Postback",postback:e.postback,created_time:date },true,undefined,false);
      continue;
    }
    if (!e.message || e.message.is_echo || !e.message.mid || !e.sender?.id) continue;
    const date = new Date(e.timestamp || Date.now()).toISOString();
    await saveMessage(a,e.sender.id,{ id:e.message.mid,message:e.message.text,attachments:e.message.attachments,created_time:date },true);
  }
  for (const change of entry.changes || []) {
    const v = change.value || {};
    if (change.field === "mentions") {
      const id = crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
      await (await collection("social_notifications")).updateOne({_id:key(tenant,a.platform,a.id,id)},{$setOnInsert:{
        tenant,platform:a.platform,account:a.id,id,data:{type:"mention",...v},created_at:new Date()
      }},{upsert:true});
    }
    if (change.field === "comments" && v.id && v.media?.id) await saveComment(a,v.media.id,{ ...v, id:v.id });
    if (change.field === "feed" && v.item === "comment" && v.verb === "add" && v.comment_id && v.post_id)
      await saveComment(a,v.post_id,{ ...v,id:v.comment_id,created_time:v.created_time });
  }
}
