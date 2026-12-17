import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createStore } from "../../lib/social/store.mjs";
import { sql } from "../../lib/social/store.mjs";
import pg from "pg";
import { saveMessage, saveComment, savePost } from "../../lib/social/sync.mjs";
import { ConversationAssignmentService } from "../../lib/social/services.mjs";

test("migration, tenant boundaries, audit and idempotent jobs on PostgreSQL", async () => {
  const db = new PGlite();
  const originalQuery = pg.Pool.prototype.query;
  process.env.SOCIAL_DATABASE_URL = "postgres://test@localhost/test";
  try {
    const migration = await readFile(new URL("../migrations/001.sql",import.meta.url),"utf8");
    await db.exec(migration);
    await db.exec(migration);
    pg.Pool.prototype.query = function(text,values) { return db.query(text,values); };
    const store = createStore(()=>db);
    await store.query("INSERT INTO social_accounts(tenant,platform,id,name,page_id,token) VALUES($1,'facebook','123','Page','123','encrypted')",["tenant-a"]);
    assert.equal((await store.account("tenant-a","facebook","123")).tenant,"tenant-a");
    await assert.rejects(store.account("tenant-b","facebook","123"),/Account unavailable/);
    await assert.rejects(store.account("tenant-a","instagram","123"),/Account unavailable/);
    await store.enqueue("tenant-a","sync",{account:"123"},"event-1");
    await store.enqueue("tenant-a","sync",{account:"123"},"event-1");
    assert.equal((await store.query("SELECT * FROM social_jobs WHERE tenant=$1",["tenant-a"])).rows.length,1);
    assert.equal((await store.query("SELECT * FROM social_jobs WHERE tenant=$1",["tenant-b"])).rows.length,0);
    await store.audit("tenant-a","user","account.connected");
    assert.equal((await store.query("SELECT * FROM social_audit WHERE tenant=$1",["tenant-a"])).rows.length,1);
    const a = {tenant:"tenant-a",platform:"facebook",id:"123"};
    await savePost(a,{id:"post-1",created_time:"2026-01-01T00:00:00Z"});
    await saveComment(a,"post-1",{id:"comment-1",message:"Hello",created_time:"2026-01-01T00:00:00Z"});
    await saveMessage(a,"customer",{id:"m1",message:"Hello",created_time:"2026-01-01T00:00:00Z"},true);
    await saveMessage(a,"customer",{id:"m2",message:"Reply",created_time:"2026-01-01T01:00:00Z"},false);
    await ConversationAssignmentService.update("tenant-a","user","facebook","123","customer",{status:"closed",note:"First"});
    await ConversationAssignmentService.update("tenant-a","user","facebook","123","customer",{note:"Second"});
    const c = (await store.query("SELECT * FROM social_conversations WHERE tenant=$1",["tenant-a"])).rows[0];
    assert.equal(c.data.status,"closed");
    assert.equal(c.data.notes.length,2);
    assert.equal(new Date(c.last_incoming).toISOString(),"2026-01-01T00:00:00.000Z");
    await assert.rejects(ConversationAssignmentService.update("tenant-b","user","facebook","123","customer",{status:"open"}));
  } finally {
    pg.Pool.prototype.query = originalQuery;
    await sql().end();
    await db.close();
  }
});
