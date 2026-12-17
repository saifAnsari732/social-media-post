import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { seal, open, verifySignature, messagingWindow, graphList, graph } from "../../lib/social/meta.mjs";

process.env.ENCRYPTION_MASTER_KEY = "test-only-key";
test("tokens round trip and authenticated encryption rejects tampering", () => {
  const encrypted = seal("private token");
  assert.equal(open(encrypted),"private token");
  assert.notEqual(seal("private token"),encrypted);
  const parts = encrypted.split(".");
  parts[2] = Buffer.from("tampered").toString("base64url");
  assert.throws(()=>open(parts.join(".")));
});
test("webhooks fail closed without a valid signature and secret", () => {
  const body = Buffer.from('{"event":1}');
  const signature = "sha256="+crypto.createHmac("sha256","secret").update(body).digest("hex");
  assert.equal(verifySignature(body,signature,"secret"),true);
  assert.equal(verifySignature(body,signature,""),false);
  assert.equal(verifySignature(Buffer.from("{}"),signature,"secret"),false);
  assert.equal(verifySignature(body,"sha256=bad","secret"),false);
});
test("messaging window requires a recent incoming message", () => {
  const now = Date.now();
  assert.equal(messagingWindow(null,now),false);
  assert.equal(messagingWindow(now+1,now),false);
  assert.equal(messagingWindow(now-86400000,now),false);
  assert.equal(messagingWindow(now-1000,now),true);
});
test("Graph pagination uses cursors and propagates provider errors", async () => {
  const original = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async url => {
      calls.push(new URL(url));
      return Response.json(calls.length===1 ? { data:[{id:"1"}],paging:{next:"https://untrusted.invalid/?access_token=secret",cursors:{after:"cursor"}} } : {data:[{id:"2"}]});
    };
    const result = await graphList("123/media","token");
    assert.equal(result.items.length,2);
    assert.equal(calls[1].hostname,"graph.facebook.com");
    assert.equal(calls[1].searchParams.get("after"),"cursor");
    globalThis.fetch = async ()=>Response.json({error:{message:"Denied",code:200}},{status:403});
    await assert.rejects(graph("123/media","token"),/Denied/);
    await assert.rejects(graph("../other?token=x","token"),/Invalid Graph path/);
  } finally { globalThis.fetch = original; }
});
