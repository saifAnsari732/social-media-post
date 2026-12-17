import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { query, sql, account, enqueue } from "../../lib/social/store.mjs";

// Run only against a migrated, dedicated test database.
test("account and job queries remain tenant scoped", { skip:!process.env.SOCIAL_TEST_DATABASE }, async () => {
  process.env.SOCIAL_DATABASE_URL = process.env.SOCIAL_TEST_DATABASE;
  const a = "test_"+randomUUID(), b = "test_"+randomUUID();
  try {
    await query("INSERT INTO social_accounts(tenant,platform,id,name,page_id,token) VALUES($1,'facebook','123','Page','123','encrypted')",[a]);
    assert.equal((await account(a,"facebook","123")).tenant,a);
    await assert.rejects(account(b,"facebook","123"),/Account unavailable/);
    await enqueue(a,"sync",{platform:"facebook",account:"123"});
    assert.equal((await query("SELECT id FROM social_jobs WHERE tenant=$1",[b])).rowCount,0);
  } finally {
    await query("DELETE FROM social_jobs WHERE tenant IN ($1,$2)",[a,b]);
    await query("DELETE FROM social_accounts WHERE tenant IN ($1,$2)",[a,b]);
    await sql().end();
  }
});
