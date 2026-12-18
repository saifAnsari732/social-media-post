import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { MetaOAuthService, CommentService, MessagingService, ConversationAssignmentService } from "@/lib/social/services.mjs";
import { collection, socialCache, account, enqueue, audit } from "@/lib/social/store.mjs";
import { graph, open, messagingWindow } from "@/lib/social/meta.mjs";
import { saveMessage } from "@/lib/social/sync.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data, status = 200) => NextResponse.json(data,{ status, headers:{ "Cache-Control":"no-store" } });
const ident = x => typeof x === "string" && /^[\w.:-]{1,200}$/.test(x);
async function handle(req, { params }) {
  const path = params.path.join("/");
  const permission = path.startsWith("oauth") || ["select","disconnect","subscribe"].includes(path)
    ? PERMISSIONS.MANAGE_INTEGRATIONS : req.method === "GET" ? PERMISSIONS.READ : PERMISSIONS.UPDATE;
  const auth = await requireAuth(req,{ permission });
  if (auth.error) return auth.error;
  const tenant = auth.organizationId;
  if (!tenant) return json({ error:"Organization required" },403);
  try {
    const cache = await socialCache();
    const bucket = `social:rate:${tenant}:${auth.userId}:${Math.floor(Date.now()/60000)}`;
    const count = await cache.incr(bucket);
    if (count === 1) await cache.expire(bucket,120);
    if (count > 180) return json({ error:"Rate limit exceeded" },429);
    const url = new URL(req.url);
    if (req.method === "GET") {
      if (path === "oauth/start") {
        const { state, url } = await MetaOAuthService.start(auth);
        const res = NextResponse.redirect(url);
        res.cookies.set("social_oauth_state",state,{ httpOnly:true,secure:process.env.NODE_ENV === "production",sameSite:"lax",path:"/api/social/oauth",maxAge:600 });
        return res;
      }
      if (path === "oauth/callback") {
        const state = url.searchParams.get("state");
        if (!state || state !== req.cookies.get("social_oauth_state")?.value || !url.searchParams.get("code"))
          return json({ error:"Invalid OAuth callback" },400);
        const ticket = await MetaOAuthService.finish(auth,state,url.searchParams.get("code"));
        const res = NextResponse.redirect(new URL(`/social?ticket=${ticket}`,req.url));
        res.cookies.set("social_oauth_state","",{ path:"/api/social/oauth",maxAge:0 });
        return res;
      }
      if (path === "selection") return json({ accounts:await MetaOAuthService.candidates(auth,url.searchParams.get("ticket")) });
      if (path === "accounts") {
        const rows=await (await collection("social_accounts")).find({tenant},{projection:{_id:0,platform:1,id:1,name:1,page_id:1,metadata:1,status:1}}).sort({name:1}).toArray();
        return json({items:rows});
      }
      if (path === "team") {
        const client = await (await import("@/lib/mongodb")).default;
        const members = await client.db("postfly").collection("organization_memberships").find({ organizationId:tenant,status:{ $ne:"removed" } }).toArray();
        const users = await client.db("postfly").collection("users").find({ userId:{ $in:members.map(m => m.userId) } },{ projection:{ userId:1,name:1 } }).toArray();
        return json({ items:users });
      }
      if (path === "local-posts") {
        const client = await (await import("@/lib/mongodb")).default;
        const db = client.db("postfly");
        const members = await db.collection("organization_memberships").find({ organizationId:tenant,status:{ $ne:"removed" } }).toArray();
        const users = members.map(m=>m.userId);
        const accounts = await db.collection("accounts").find({ userId:{ $in:users }, platform:{ $in:["facebook","instagram"] },
          $or:[{ organizationId:tenant },{ organizationId:{ $exists:false } },{ organizationId:null }] }).toArray();
        const platform = url.searchParams.get("platform");
        const ids = accounts.filter(a=>!platform || a.platform===platform).flatMap(a=>[String(a._id),String(a.providerAccountId || "")]).filter(Boolean);
        const filter = { userId:{ $in:users },accountIds:{ $in:ids },status:{ $in:["Draft","Scheduled","Failed","Partial"] } };
        const requested = url.searchParams.get("status");
        if (["Draft","Scheduled","Failed","Partial"].includes(requested)) filter.status = requested;
        const search = (url.searchParams.get("q") || "").slice(0,200);
        if (search) {
          const pattern = search.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
          filter.$or = [{ title:{ $regex:pattern,$options:"i" } },{ description:{ $regex:pattern,$options:"i" } }];
        }
        const from = url.searchParams.get("from"), to = url.searchParams.get("to");
        if (from && Number.isFinite(Date.parse(from)) || to && Number.isFinite(Date.parse(to))) {
          filter.createdAt = {};
          if (from && Number.isFinite(Date.parse(from))) filter.createdAt.$gte = new Date(from).toISOString();
          if (to && Number.isFinite(Date.parse(to))) filter.createdAt.$lt = new Date(Date.parse(to)+86400000).toISOString();
        }
        const offset = Math.max(0,Math.min(100000,Number(url.searchParams.get("offset")) || 0));
        const rows = await db.collection("posts").find(filter,{ projection:{ id:1,title:1,description:1,mediaUrl:1,status:1,createdAt:1,scheduledAt:1,accountIds:1 } })
          .sort({ createdAt:-1 }).skip(offset).limit(51).toArray();
        return json({ items:rows.slice(0,50),next:rows.length>50?offset+50:null });
      }
      const tables={posts:["social_posts","published_at"],comments:["social_comments","created_at"],
        inbox:["social_conversations","updated_at"],logs:["social_jobs","updated_at"],activity:["social_notifications","created_at"]};
      if (tables[path]) {
        const [name,date]=tables[path];
        const filter={tenant};
        const platform=url.searchParams.get("platform"), acc=url.searchParams.get("account"), status=url.searchParams.get("status");
        const search=(url.searchParams.get("q") || "").slice(0,200);
        const offset=Math.max(0,Math.min(100000,Number(url.searchParams.get("offset")) || 0));
        if (path!=="logs") {
          if (platform) filter.platform=platform;
          if (acc) filter.account=acc;
          if (search) {
            const escaped=search.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
            filter.$or=["data.message","data.text","data.caption","data.name","data.username"].map(k=>({[k]:{$regex:escaped,$options:"i"}}));
          }
          if (path==="comments" && ["replied","unreplied"].includes(status)) filter.replied=status==="replied";
          if (path==="comments" && url.searchParams.get("post")) filter.post_id=url.searchParams.get("post");
          if (path==="inbox" && ["open","closed"].includes(status)) filter["data.status"]=status;
          if (path==="inbox" && url.searchParams.get("mine")==="1") filter["data.assignedTo"]=auth.userId;
          if (path==="inbox" && url.searchParams.get("unassigned")==="1") filter["data.assignedTo"]=null;
          for (const [param,op] of [["from","$gte"],["to","$lt"]]) {
            const value=url.searchParams.get(param);
            if (value && Number.isFinite(Date.parse(value))) {
              filter[date] ||= {};
              filter[date][op]=new Date(Date.parse(value)+(param==="to"?86400000:0)).toISOString();
            }
          }
        } else if (status) filter.status=status;
        const rows=await (await collection(name)).find(filter,{projection:{_id:0,token:0}}).sort({[date]:-1}).skip(offset).limit(51).toArray();
        return json({items:rows.slice(0,50),next:rows.length>50?offset+50:null});
      }
      if (path === "messages") {
        const [platform,acc,id] = ["platform","account","id"].map(k=>url.searchParams.get(k));
        if (![platform,acc,id].every(ident)) return json({ error:"Invalid conversation" },400);
        const items=(await (await collection("social_messages")).find({tenant,platform,account:acc,conversation:id},{projection:{_id:0}}).sort({created_at:-1}).limit(200).toArray()).reverse();
        let incomingAt = null, total = 0, responses = 0;
        for (const m of items) {
          const t = new Date(m.created_at).getTime();
          if (m.data.incoming) incomingAt ??= t;
          else if (incomingAt !== null && t >= incomingAt) { total += t-incomingAt; responses++; incomingAt = null; }
        }
        return json({ items, averageResponseSeconds:responses ? Math.round(total/responses/1000) : null, measuredResponses:responses });
      }
    }
    if (req.method === "POST") {
      const b = await req.json();
      if (path === "retry") {
        if (!ident(b.id)) return json({ error:"Invalid job" },400);
        const r=await (await collection("social_jobs")).updateOne({tenant,id:b.id,status:"dead"},{$set:{
          status:"pending",attempts:0,error:null,available_at:new Date(),updated_at:new Date()
        }});
        if (!r.matchedCount) return json({ error:"Dead job not found" },404);
        await audit(tenant,auth.userId,"job.retried",{ id:b.id });
        return json({ success:true });
      }
      if (path === "select") {
        if (!Array.isArray(b.selected) || !ident(b.ticket)) return json({ error:"Invalid selection" },400);
        await MetaOAuthService.select(auth,b.ticket,b.selected);
        return json({ success:true });
      }
      if (!["facebook","instagram"].includes(b.platform) || !ident(b.account)) return json({ error:"Invalid account" },400);
      const a = await account(tenant,b.platform,b.account);
      if (path === "sync") {
        await enqueue(tenant,"sync",{ platform:b.platform,account:b.account });
        return json({ queued:true });
      }
      if (path === "subscribe") {
        const r = await graph(`${a.page_id}/subscribed_apps`,open(a.token),{ method:"POST",
          params:{ subscribed_fields:"feed,messages,messaging_postbacks" } });
        if (!r.success) throw new Error("Subscription failed");
        await audit(tenant,auth.userId,"account.subscribed",{ platform:b.platform,id:b.account });
        return json({ success:true });
      }
      if (path === "disconnect") {
        await (await collection("social_accounts")).deleteOne({tenant,platform:b.platform,id:b.account});
        await audit(tenant,auth.userId,"account.disconnected",{ platform:b.platform,id:b.account });
        return json({ success:true });
      }
      if (path === "comment") {
        if (!ident(b.id) || !["reply","hide","delete"].includes(b.action)) return json({ error:"Invalid comment action" },400);
        const filter={tenant,platform:b.platform,account:b.account,id:b.id};
        const comments=await collection("social_comments");
        if (!await comments.findOne(filter)) return json({ error:"Comment not found" },404);
        if (b.action === "reply") {
          if (typeof b.text !== "string" || !b.text.trim() || b.text.length > 2000) return json({ error:"Invalid reply" },400);
          const result = await CommentService.reply(a,b.id,b.text.trim());
          if (!result.id) throw new Error("Reply not confirmed");
          await comments.updateOne(filter,{$set:{replied:true}});
        } else {
          await CommentService.moderate(a,b.id,b.action);
          if (b.action === "delete") await comments.deleteOne(filter);
          else await comments.updateOne(filter,{$set:{"data.is_hidden":true}});
        }
        await audit(tenant,auth.userId,`comment.${b.action}`,{ id:b.id });
        return json({ success:true });
      }
      if (["send","assignment"].includes(path)) {
        if (!ident(b.id)) return json({ error:"Invalid conversation" },400);
        const c=await (await collection("social_conversations")).findOne({tenant,platform:b.platform,account:b.account,id:b.id});
        if (!c) return json({ error:"Conversation not found" },404);
        if (path === "assignment") {
          await ConversationAssignmentService.update(tenant,auth.userId,b.platform,b.account,b.id,b.changes || {});
        } else {
          if ((!b.attachment && (typeof b.text !== "string" || !b.text.trim())) || (b.text && (typeof b.text !== "string" || b.text.length > 2000)))
            return json({ error:"Invalid message" },400);
          if (!messagingWindow(c.last_incoming)) return json({ error:"Standard 24-hour messaging window is closed" },409);
          const attachment = MessagingService.validateAttachment(b.attachment);
          const result = await MessagingService.send(a,c.recipient,b.text?.trim(),c.last_incoming,attachment);
          if (!result.message_id) throw new Error("Delivery not confirmed");
          await saveMessage(a,c.recipient,{ id:result.message_id,message:b.text?.trim(),attachments:attachment,created_time:new Date().toISOString() },false);
          await audit(tenant,auth.userId,"message.sent",{ conversation:b.id });
        }
        return json({ success:true });
      }
    }
    return json({ error:"Not found" },404);
  } catch {
    return json({ error:"Social operation failed. Check configuration, permissions and connection status." },502);
  }
}
export const GET = handle;
export const POST = handle;
