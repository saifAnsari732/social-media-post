import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

test("cron worker calls only protected job endpoints and shuts down", async () => {
  const seen=new Set();
  const secret="test-secret-".repeat(4);
  const server=createServer((req,res)=>{
    assert.equal(req.headers.authorization,"Bearer "+secret);
    seen.add(req.url);
    res.writeHead(200,{"Content-Type":"application/json"}).end("{}");
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const child=spawn(process.execPath,["social/cron-worker.mjs"],{
    env:{...process.env,CRON_SECRET:secret,CRON_WORKER_ORIGIN:"http://127.0.0.1:"+server.address().port},
    stdio:"ignore"
  });
  const exited=new Promise(resolve=>child.once("exit",resolve));
  try {
    for(let i=0;i<100 && seen.size<4;i++) await new Promise(r=>setTimeout(r,50));
    assert.deepEqual([...seen].sort(),["/api/cron/ad-leads","/api/cron/lead-automation","/api/cron/marketing","/api/cron/social"]);
  } finally {
    child.kill();
    await exited;
    await new Promise(resolve=>server.close(resolve));
  }
});
