import test from "node:test";
import assert from "node:assert/strict";
import { checkSocialConnection } from "../lib/socialConnectionCheck.mjs";

test("Meta connection check requires the stored destination and reports expired tokens", async () => {
  const account = { platform:"facebook", pageId:"1234", accessToken:"token" };
  assert.equal(await checkSocialConnection(account, async (url, options) => {
    assert.equal(new URL(url).hostname,"graph.facebook.com");
    assert.equal(options.headers.Authorization,"Bearer token");
    return Response.json({id:"1234"});
  }),"reachable");
  assert.equal(await checkSocialConnection(account, async () => Response.json({error:{code:190}},{status:400})),"reconnect");
  assert.equal(await checkSocialConnection({...account,pageId:"../unsafe"}, async () => assert.fail("Invalid path")),"reconnect");
});

test("YouTube verifies the specific channel and preserves permission errors", async () => {
  const channel="UC"+"a".repeat(22);
  const account={platform:"youtube",providerAccountId:channel,accessToken:"token"};
  assert.equal(await checkSocialConnection(account, async () => Response.json({items:[{id:channel}]})),"reachable");
  assert.equal(await checkSocialConnection(account, async () => Response.json({items:[]})),"mismatch");
  assert.equal(await checkSocialConnection(account, async () => Response.json({error:{}},{status:403})),"permission");
});
