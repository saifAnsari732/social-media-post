import { graphList, graph, open } from "./meta.mjs";
import crypto from "node:crypto";
import { query, account, enqueue } from "./store.mjs";
import { InstagramService, FacebookService, CommentService } from "./services.mjs";

async function validateToken(a) {
  const appId = process.env.META_APP_ID, secret = process.env.META_APP_SECRET;
  if (!appId || !secret) throw new Error("Meta credentials missing");
  const d = await graph("debug_token",`${appId}|${secret}`,{ params:{ input_token:open(a.token) } });
  if (!d.data?.is_valid || (d.data.expires_at && d.data.expires_at * 1000 < Date.now())) {
    await query("UPDATE social_accounts SET status='reconnect',updated_at=now() WHERE tenant=$1 AND platform=$2 AND id=$3",
      [a.tenant,a.platform,a.id]);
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
  await query(`INSERT INTO social_posts(tenant,platform,account,id,data,published_at) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(tenant,platform,account,id) DO UPDATE SET data=EXCLUDED.data,published_at=EXCLUDED.published_at,updated_at=now()`,
    [a.tenant,a.platform,a.id,p.id,p,date]);
}
export async function saveComment(a, post, c) {
  const date = c.timestamp || c.created_time || new Date().toISOString();
  const replied = Boolean(c.replies?.data?.length);
  await query(`INSERT INTO social_comments(tenant,platform,account,id,post_id,data,replied,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(tenant,platform,account,id)
    DO UPDATE SET data=EXCLUDED.data,replied=social_comments.replied OR EXCLUDED.replied`,
    [a.tenant,a.platform,a.id,c.id,post,c,replied,date]);
}
export async function saveMessage(a, recipient, m, incoming, name, opensWindow = incoming) {
  const date = m.created_time || new Date().toISOString();
  const data = { ...(name ? { name } : {}), recipient };
  await query(`INSERT INTO social_conversations(tenant,platform,account,id,recipient,data,last_incoming,updated_at)
    VALUES($1,$2,$3,$4,$4,$5,CASE WHEN $6 THEN $7::timestamptz END,$7)
    ON CONFLICT(tenant,platform,account,id) DO UPDATE SET
    last_incoming=GREATEST(social_conversations.last_incoming,EXCLUDED.last_incoming),
    updated_at=GREATEST(social_conversations.updated_at,EXCLUDED.updated_at),
    data=social_conversations.data || EXCLUDED.data`, [a.tenant,a.platform,a.id,recipient,data,opensWindow,date]);
  await query(`INSERT INTO social_messages(tenant,platform,account,conversation,id,data,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [a.tenant,a.platform,a.id,recipient,m.id,{ ...m, incoming },date]);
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
    await query("UPDATE social_accounts SET metadata=metadata || $4::jsonb,updated_at=now() WHERE tenant=$1 AND platform=$2 AND id=$3",
      [tenant,platform,id,{ lastSyncAt:new Date().toISOString(), syncError:null }]);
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
      await query("INSERT INTO social_notifications(tenant,platform,account,id,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
        [tenant,a.platform,a.id,id,{ type:"mention",...v }]);
    }
    if (change.field === "comments" && v.id && v.media?.id) await saveComment(a,v.media.id,{ ...v, id:v.id });
    if (change.field === "feed" && v.item === "comment" && v.verb === "add" && v.comment_id && v.post_id)
      await saveComment(a,v.post_id,{ ...v,id:v.comment_id,created_time:v.created_time });
  }
}
