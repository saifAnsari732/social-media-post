import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTimestamp } from "../lib/social/sync.mjs";
import { checkSocialConnection, inspectSocialConnection } from "../lib/socialConnectionCheck.mjs";
import { billingStatus } from "../lib/billing/subscriptionStatus.mjs";
import { graph, discoverMetaPages, metaPublishingPermissions, oauthScopes, version } from "../lib/social/meta.mjs";
import { postToPinterest } from "../lib/platforms/pinterest.js";
import { postToLinkedIn } from "../lib/platforms/linkedin.js";
import { postToFacebook } from "../lib/platforms/facebook.js";
import { postToInstagram } from "../lib/platforms/instagram.js";
import { postToThreads } from "../lib/platforms/threads.js";
import { postToTwitter } from "../lib/platforms/twitter.js";
import { assertSafeExternalUrl, assertSafeExternalUrlWithDns, isPrivateIpAddress } from "../lib/security/crypto.js";
import { computeServerOrderPricing } from "../lib/billing/plans.js";
import { seal, open } from "../lib/social/meta.mjs";
import { MessagingService, CommentService } from "../lib/social/services.mjs";

test("normalizeTimestamp handles Meta offsets, Unix epoch seconds, and rejects invalid input", () => {
  assert.equal(normalizeTimestamp("2026-12-01T12:30:00+0000"), "2026-12-01T12:30:00.000Z");
  assert.equal(normalizeTimestamp(1700000000), new Date(1700000000 * 1000).toISOString());
  assert.equal(normalizeTimestamp("2026-12-01T12:30:00.000Z"), "2026-12-01T12:30:00.000Z");
  assert.equal(normalizeTimestamp(null), null);
  assert.equal(normalizeTimestamp(""), null);
  assert.equal(normalizeTimestamp("not-a-date"), null);
});

test("checkSocialConnection covers all platforms, Meta permission/rate-limit codes, YouTube pagination and quota", async () => {
  const fb = { platform: "facebook", pageId: "12345", accessToken: "tok" };
  assert.equal(await checkSocialConnection(fb, async () => Response.json({ error: { code: 200 } }, { status: 400 })), "permission");
  assert.equal(await checkSocialConnection(fb, async () => Response.json({ error: { code: 613 } }, { status: 400 })), "unavailable");
  assert.equal(await checkSocialConnection({ ...fb, decryptionFailed: true }, async () => assert.fail("should not fetch")), "reconnect");

  const ytChannel = "UC" + "b".repeat(22);
  let ytPage = 0;
  assert.equal(await checkSocialConnection({ platform: "youtube", providerAccountId: ytChannel, accessToken: "tok" }, async () => {
    ytPage++;
    return ytPage === 1
      ? Response.json({ items: [{ id: "UC" + "x".repeat(22) }], nextPageToken: "p2" })
      : Response.json({ items: [{ id: ytChannel }] });
  }), "reachable");
  assert.equal(await checkSocialConnection({ platform: "youtube", providerAccountId: ytChannel, accessToken: "tok" }, async () =>
    Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 })
  ), "unavailable");

  assert.equal(await checkSocialConnection({ platform: "threads", providerAccountId: "t1", accessToken: "tok" }, async () =>
    Response.json({ id: "t1" })
  ), "reachable");
  assert.equal(await checkSocialConnection({ platform: "twitter", providerAccountId: "x1", accessToken: "tok" }, async () =>
    Response.json({ data: { id: "x2" } })
  ), "mismatch");
  assert.equal(await checkSocialConnection({ platform: "linkedin", accessToken: "tok" }, async () =>
    Response.json({ sub: "ln1" })
  ), "reachable");
  assert.equal(await checkSocialConnection({ platform: "pinterest", accessToken: "tok" }, async () =>
    Response.json({ username: "brand" })
  ), "reachable");
  assert.equal(await checkSocialConnection({ platform: "gmb", accessToken: "tok" }, async () =>
    Response.json({ email: "owner@example.com" })
  ), "reachable");
});

test("billingStatus does not relabel an expired paid plan as a 5-Day Trial", () => {
  const status = billingStatus({
    plan: "Growth",
    isPaid: true,
    planExpiresAt: "2020-01-01T00:00:00.000Z"
  }, [], Date.parse("2026-12-25T00:00:00Z"));
  assert.equal(status.isPaid, false);
  assert.equal(status.currentPlan, "Growth");
  assert.equal(status.trialStartDate, null);
});

test("graph() handles non-JSON HTTP error responses without SyntaxError", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => new Response("<html>502 Bad Gateway</html>", { status: 502 });
  try {
    await assert.rejects(graph("123/media", "tok"), /non-JSON HTTP 502/);
  } finally {
    globalThis.fetch = orig;
  }
});

test("Pinterest rejects publishing without mediaUrl instead of posting a hardcoded sample image", async () => {
  await assert.rejects(
    postToPinterest({ accessToken: "tok", title: "Test", description: "Desc", mediaUrl: null, boardId: "b1" }),
    /requires an image URL/
  );
});

test("LinkedIn media upload checks HTTP status and does not leak Bearer token to presigned upload URL", async () => {
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init?.headers || {} });
    if (String(url).includes("/images?action=initializeUpload")) {
      return Response.json({
        value: {
          image: "urn:li:image:1",
          uploadUrl: "https://storage.example/upload"
        }
      });
    }
    if (String(url).includes("storage.example")) {
      return new Response("Denied", { status: 403 });
    }
    return assert.fail("ugcPosts must not run after failed media upload");
  };
  try {
    await assert.rejects(
      postToLinkedIn({ accessToken: "secret-ln", authorUrn: "urn:li:person:1", videoBuffer: Buffer.from("img"), title: "T", description: "D", isVideo: false }),
      /LinkedIn media upload failed \(HTTP 403\)/
    );
    assert.equal(calls[1].headers.Authorization, undefined);
  } finally {
    globalThis.fetch = orig;
  }
});

test("Facebook does not double-post via binary fallback after HTTP 500 on file_url upload", async () => {
  const orig = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    return new Response("Server Error", { status: 500 });
  };
  try {
    await assert.rejects(
      postToFacebook({ pageId: "123", pageAccessToken: "tok", mediaUrl: "https://cdn.example/v.mp4", videoBuffer: Buffer.from("vid"), title: "T", description: "D", isVideo: true }),
      err => err.unconfirmed === true
    );
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = orig;
  }
});

test("Instagram marks media_publish timeout as unconfirmed without retrying", async () => {
  const orig = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => origTimeout(fn, 0);
  let publishCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/media")) return Response.json({ id: "c1" });
    if (String(url).includes("fields=status_code")) return Response.json({ status_code: "FINISHED" });
    if (String(url).endsWith("/media_publish")) {
      publishCalls++;
      const err = new Error("aborted");
      err.name = "TimeoutError";
      throw err;
    }
    return assert.fail("Unexpected call " + url);
  };
  try {
    await assert.rejects(
      postToInstagram({ igUserId: "ig1", accessToken: "tok", mediaUrl: "https://cdn.example/i.jpg", caption: "Hi", isVideo: false }),
      err => err.unconfirmed === true
    );
    assert.equal(publishCalls, 1);
  } finally {
    globalThis.fetch = orig;
    globalThis.setTimeout = origTimeout;
  }
});

test("Threads fails fast when container status is ERROR", async () => {
  const orig = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => origTimeout(fn, 0);
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/threads")) return Response.json({ id: "th1" });
    if (String(url).includes("fields=status")) return Response.json({ status: "ERROR" });
    return assert.fail("Should not publish ERROR container");
  };
  try {
    await assert.rejects(
      postToThreads({ threadsUserId: "u1", accessToken: "tok", text: "Hi", mediaUrl: "https://cdn.example/v.mp4", isVideo: true }),
      /failed with status: ERROR/
    );
  } finally {
    globalThis.fetch = orig;
    globalThis.setTimeout = origTimeout;
  }
});

test("assertSafeExternalUrl and validateAttachment block IPv6-mapped, trailing-dot, and CGNAT SSRF targets", () => {
  for (const bad of [
    "http://[::ffff:127.0.0.1]/secret",
    "http://[::1]/secret",
    "http://[::]/secret",
    "http://[fc00::1]/secret",
    "http://[fd12:3456::1]/secret",
    "http://[fe80::1]/secret",
    "http://localhost./secret",
    "http://0.1.2.3/secret",
    "http://100.64.0.1/secret",
    "http://metadata.google.internal/computeMetadata/v1/",
    "https://224.0.0.1/x"
  ]) {
    assert.throws(() => assertSafeExternalUrl(bad), /SSRF blocked/, `Expected block for ${bad}`);
  }
  assert.equal(assertSafeExternalUrl("https://ik.imagekit.io/demo/post.jpg"), "https://ik.imagekit.io/demo/post.jpg");
  assert.throws(() => MessagingService.validateAttachment({ type: "image", url: "https://[::ffff:127.0.0.1]/a.jpg" }), /SSRF blocked/);
  assert.throws(() => MessagingService.validateAttachment({ type: "image", url: "https://127.0.0.1/a.jpg" }), /SSRF blocked/);
});

test("computeServerOrderPricing rejects invalid or expired coupons instead of charging full price silently", async () => {
  const res = await computeServerOrderPricing({
    planName: "Growth",
    billingCycle: "monthly",
    couponCode: "EXPIRED99",
    validateCouponFn: async () => ({ valid: false, error: 'Coupon "EXPIRED99" has expired' })
  });
  assert.equal(res.valid, false);
  assert.match(res.error, /EXPIRED99/);
});

test("social meta open() supports ENCRYPTION_LEGACY_KEYS rotation", () => {
  const prevMaster = process.env.ENCRYPTION_MASTER_KEY;
  const prevLegacy = process.env.ENCRYPTION_LEGACY_KEYS;
  try {
    process.env.ENCRYPTION_MASTER_KEY = "a".repeat(64);
    delete process.env.ENCRYPTION_LEGACY_KEYS;
    const sealedWithOld = seal("page-token-secret");

    process.env.ENCRYPTION_MASTER_KEY = "b".repeat(64);
    process.env.ENCRYPTION_LEGACY_KEYS = `v0:${"a".repeat(64)}`;
    assert.equal(open(sealedWithOld), "page-token-secret");
  } finally {
    if (prevMaster === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = prevMaster;
    if (prevLegacy === undefined) delete process.env.ENCRYPTION_LEGACY_KEYS;
    else process.env.ENCRYPTION_LEGACY_KEYS = prevLegacy;
  }
});

test("Instagram uses Bearer header for status polling and comment_enabled toggle", async () => {
  const orig = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => origTimeout(fn, 0);
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), auth: init?.headers?.Authorization });
    if (String(url).endsWith("/media")) return Response.json({ id: "c1" });
    if (String(url).includes("fields=status_code")) return Response.json({ status_code: "FINISHED" });
    if (String(url).endsWith("/media_publish")) return Response.json({ id: "m1" });
    if (String(url).includes("comment_enabled=false")) return Response.json({ success: true });
    return assert.fail("Unexpected call " + url);
  };
  try {
    const out = await postToInstagram({
      igUserId: "ig1",
      accessToken: "super-secret-ig-token",
      mediaUrl: "https://cdn.example/i.jpg",
      caption: "Hi",
      isVideo: false,
      disableComments: true
    });
    assert.equal(out.success, true);
    for (const call of seen) {
      assert.equal(call.url.includes("super-secret-ig-token"), false, `Token leaked in URL: ${call.url}`);
      assert.equal(call.auth, "Bearer super-secret-ig-token");
    }
  } finally {
    globalThis.fetch = orig;
    globalThis.setTimeout = origTimeout;
  }
});

test("Twitter refreshes token on INIT 401, polls video STATUS after FINALIZE, and marks tweet timeout unconfirmed", async () => {
  const orig = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => origTimeout(fn, 0);
  const steps = [];
  let statusChecks = 0;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes("oauth2/token")) {
      steps.push("refresh");
      return Response.json({ access_token: "fresh-x-token", refresh_token: "fresh-ref" });
    }
    if (u.includes("api.x.com/2/media/upload")) {
      if (u.endsWith("/initialize")) {
        steps.push(init.headers.Authorization === "Bearer stale-x" ? "init-401" : "init-ok");
        return init.headers.Authorization === "Bearer stale-x"
          ? new Response("Unauthorized", { status: 401 })
          : Response.json({ data: { id: "med_1" } });
      }
      if (u.endsWith("/med_1/append")) {
        assert.ok(init?.body instanceof FormData);
        steps.push("append");
        return new Response(null, { status: 204 });
      }
      if (u.endsWith("/med_1/finalize")) {
        steps.push("finalize");
        return Response.json({ data: { id: "med_1", processing_info: { state: "pending", check_after_secs: 0 } } });
      }
      if (u.includes("command=STATUS")) {
        statusChecks++;
        steps.push(`status-${statusChecks}`);
        return Response.json({ data: { processing_info: { state: "succeeded" } } });
      }
    }
    if (u.includes("/2/tweets")) {
      const parsed = JSON.parse(init.body);
      assert.deepEqual(parsed.media?.media_ids, ["med_1"]);
      assert.equal(init.headers.Authorization, "Bearer fresh-x-token");
      steps.push("tweet-timeout");
      const err = new Error("aborted");
      err.name = "TimeoutError";
      throw err;
    }
    return assert.fail("Unexpected call " + u);
  };
  try {
    await assert.rejects(
      postToTwitter({
        accessToken: "stale-x",
        refreshToken: "old-ref",
        videoBuffer: Buffer.from("video-bytes"),
        text: "Hello video",
        isVideo: true
      }),
      err => err.unconfirmed === true
    );
    assert.deepEqual(steps, ["init-401", "refresh", "init-ok", "append", "finalize", "status-1", "tweet-timeout"]);
  } finally {
    globalThis.fetch = orig;
    globalThis.setTimeout = origTimeout;
  }
});

test("discoverMetaPages runs all 3 strategies, paginates cursors, merges IG + tasks, and never throws on truncation", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    const after = u.searchParams.get("after");
    if (u.pathname.endsWith("/me/accounts")) {
      if (!after) {
        return Response.json({
          data: [{ id: "1001", name: "Direct Page 1", access_token: "tok_1001", tasks: ["ANALYZE"] }],
          paging: { next: "https://evil.invalid/?access_token=bad", cursors: { after: "acc_p2" } }
        });
      }
      return Response.json({
        data: [{ id: "1002", name: "Direct Page 2", access_token: "tok_1002", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "9002", username: "ig_two" } }]
      });
    }
    if (u.pathname.endsWith("/debug_token")) {
      return Response.json({
        data: {
          granular_scopes: [
            { scope: "pages_show_list", target_ids: ["1001"] },
            { scope: "pages_manage_posts", target_ids: ["1003"] }
          ]
        }
      });
    }
    if (u.pathname.endsWith("/1001")) {
      return Response.json({
        id: "1001", name: "Direct Page 1", access_token: "tok_1001", tasks: ["CREATE_CONTENT"],
        instagram_business_account: { id: "9001", username: "ig_one" }
      });
    }
    if (u.pathname.endsWith("/1003")) {
      return Response.json({
        id: "1003", name: "Granular Page 3", access_token: "tok_1003", tasks: ["MANAGE"]
      });
    }
    if (u.pathname.endsWith("/me/businesses")) {
      if (!after) {
        return Response.json({
          data: [{ id: "501", name: "Portfolio A" }],
          paging: { next: "https://graph.facebook.com/next", cursors: { after: "biz_p2" } }
        });
      }
      return Response.json({ data: [{ id: "502", name: "Portfolio B" }] });
    }
    if (u.pathname.endsWith("/501/owned_pages")) {
      if (!after) {
        return Response.json({
          data: [{ id: "2001", name: "Owned Page 1", access_token: "tok_2001", tasks: ["CREATE_CONTENT"] }],
          paging: { next: "https://graph.facebook.com/next", cursors: { after: "op_p2" } }
        });
      }
      return Response.json({
        data: [{ id: "2002", name: "Owned Page 2", access_token: "tok_2002", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "9202", username: "ig_owned_2" } }]
      });
    }
    if (u.pathname.endsWith("/501/client_pages")) {
      return Response.json({
        data: [{ id: "3001", name: "Client Page 1", access_token: "tok_3001", tasks: ["CREATE_CONTENT"] }]
      });
    }
    if (u.pathname.endsWith("/502/owned_pages")) {
      return Response.json({
        data: [{ id: "2001", name: "Owned Page 1", access_token: "tok_2001" }]
      });
    }
    if (u.pathname.endsWith("/502/client_pages")) {
      return Response.json({
        data: [{ id: "3002", name: "Client Page 2", access_token: "tok_3002", tasks: ["CREATE_CONTENT"] }]
      });
    }
    throw new Error("Unexpected URL: " + url);
  };
  try {
    const res = await discoverMetaPages("user_tok", { appId: "123", appSecret: "sec" });
    const ids = res.pages.map((p) => p.id).sort();
    assert.deepEqual(ids, ["1001", "1002", "1003", "2001", "2002", "3001", "3002"]);
    assert.equal(res.truncated, false);
    const p1001 = res.pages.find((p) => p.id === "1001");
    assert.equal(p1001.instagram_business_account?.id, "9001");
    assert.deepEqual(p1001.tasks.sort(), ["ANALYZE", "CREATE_CONTENT"]);
    const p2001 = res.pages.find((p) => p.id === "2001");
    assert.equal(p2001.access_token, "tok_2001");
    assert.deepEqual(p2001.tasks, ["CREATE_CONTENT"]);

    // Verify truncation flag is set instead of throwing when maxPages is exceeded
    globalThis.fetch = async (url) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith("/me/accounts")) {
        return Response.json({
          data: [{ id: u.searchParams.get("after") || "1", name: "P", access_token: "t" }],
          paging: { next: "https://graph.facebook.com/next", cursors: { after: "cur_" + Math.random() } }
        });
      }
      return Response.json({ data: [] });
    };
    const truncatedRes = await discoverMetaPages("user_tok", { appId: "", appSecret: "", maxPages: 2 });
    assert.equal(truncatedRes.truncated, true);
    assert.equal(truncatedRes.pages.length, 2);
  } finally {
    globalThis.fetch = orig;
  }
});

test("inspectSocialConnection separates reachability from publishing permissions and Page tasks", async () => {
  const fbNoTask = await inspectSocialConnection(
    { platform: "facebook", pageId: "123", accessToken: "tok", grantedScopes: ["pages_show_list", "pages_manage_posts"] },
    async () => Response.json({ id: "123", tasks: ["ANALYZE"] })
  );
  assert.equal(fbNoTask.status, "permission");
  assert.equal(fbNoTask.connected, true);
  assert.equal(fbNoTask.reachable, false);
  assert.equal(fbNoTask.canPublish, false);
  assert.ok(fbNoTask.missingPermissions.includes("CREATE_CONTENT"));

  const fbOk = await inspectSocialConnection(
    { platform: "facebook", pageId: "123", accessToken: "tok", grantedScopes: ["pages_manage_posts"] },
    async () => Response.json({ id: "123", tasks: ["CREATE_CONTENT"] })
  );
  assert.equal(fbOk.status, "reachable");
  assert.equal(fbOk.canPublish, true);

  const igNoPub = await inspectSocialConnection(
    { platform: "instagram", igUserId: "999", accessToken: "tok", grantedScopes: ["instagram_basic"] },
    async () => Response.json({ id: "999" })
  );
  assert.equal(igNoPub.status, "permission");
  assert.equal(igNoPub.canPublish, false);
  assert.ok(igNoPub.missingPermissions.includes("instagram_content_publish"));

  const ytChannel = "UC" + "c".repeat(22);
  const ytNoUpload = await inspectSocialConnection(
    { platform: "youtube", providerAccountId: ytChannel, accessToken: "tok", grantedScopes: ["https://www.googleapis.com/auth/youtube.readonly"] },
    async () => Response.json({ items: [{ id: ytChannel }] })
  );
  assert.equal(ytNoUpload.status, "permission");
  assert.equal(ytNoUpload.canPublish, false);

  const liAnalyst = await inspectSocialConnection(
    { platform: "linkedin", isOrganization: true, orgUrn: "urn:li:organization:42", accessToken: "tok" },
    async () => Response.json({ elements: [{ organizationalTarget: "urn:li:organization:42", role: "ANALYST" }] })
  );
  assert.equal(liAnalyst.status, "permission");
  assert.equal(liAnalyst.canPublish, false);

  const liAdmin = await inspectSocialConnection(
    { platform: "linkedin", isOrganization: true, orgUrn: "urn:li:organization:42", accessToken: "tok" },
    async () => Response.json({ elements: [{ organizationalTarget: "urn:li:organization:42", role: "ADMINISTRATOR" }] })
  );
  assert.equal(liAdmin.status, "reachable");
  assert.equal(liAdmin.canPublish, true);

  assert.equal(metaPublishingPermissions("facebook", ["MANAGE"], ["pages_manage_posts"]).canPublish, true);
});

test("assertSafeExternalUrlWithDns blocks DNS-resolved private IPs and allows public IPs", async () => {
  await assert.rejects(
    assertSafeExternalUrlWithDns("https://rebind.example/a.jpg", async () => [{ address: "127.0.0.1" }]),
    /SSRF blocked/
  );
  await assert.rejects(
    assertSafeExternalUrlWithDns("https://rebind.example/a.jpg", async () => [{ address: "169.254.169.254" }]),
    /SSRF blocked/
  );
  await assert.rejects(
    assertSafeExternalUrlWithDns("https://rebind.example/a.jpg", async () => [{ address: "::ffff:10.0.0.1" }]),
    /SSRF blocked/
  );
  await assert.rejects(
    assertSafeExternalUrlWithDns("https://rebind.example/a.jpg", async () => { throw new Error("ENOTFOUND"); }),
    /unable to resolve/
  );
  assert.equal(
    await assertSafeExternalUrlWithDns("https://cdn.example/a.jpg", async () => [{ address: "93.184.216.34" }]),
    "https://cdn.example/a.jpg"
  );
});

test("CommentService.moderate supports hide, unhide, and delete for Facebook and Instagram", async () => {
  const prevKey = process.env.ENCRYPTION_MASTER_KEY;
  const origFetch = globalThis.fetch;
  const calls = [];
  process.env.ENCRYPTION_MASTER_KEY = "c".repeat(64);
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
    return Response.json({ success: true });
  };
  try {
    const igAcc = { platform: "instagram", token: seal("tok_ig") };
    const fbAcc = { platform: "facebook", token: seal("tok_fb") };
    await CommentService.moderate(igAcc, "c1", "hide");
    await CommentService.moderate(igAcc, "c1", "unhide");
    await CommentService.moderate(fbAcc, "c2", "hide");
    await CommentService.moderate(fbAcc, "c2", "unhide");
    await CommentService.moderate(fbAcc, "c2", "delete");
    assert.deepEqual(calls.map((c) => [c.method, c.body]), [
      ["POST", { hide: true }],
      ["POST", { hide: false }],
      ["POST", { is_hidden: true }],
      ["POST", { is_hidden: false }],
      ["DELETE", null]
    ]);
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
    else process.env.ENCRYPTION_MASTER_KEY = prevKey;
  }
});

test("Round 3: inspectSocialConnection paginates LinkedIn ACLs, rejects sponsored-only role, and checks stored scopes", async () => {
  let liCalls = 0;
  const liPaged = await inspectSocialConnection(
    { platform: "linkedin", isOrganization: true, orgUrn: "urn:li:organization:999", accessToken: "tok", grantedScopes: ["w_organization_social", "rw_organization_admin"] },
    async (url) => {
      liCalls++;
      if (String(url).includes("start=0")) {
        return Response.json({
          elements: Array.from({ length: 100 }, (_, i) => ({ organizationalTarget: `urn:li:organization:${i + 1}`, role: "ADMINISTRATOR" })),
          paging: { total: 101 }
        });
      }
      return Response.json({
        elements: [{ organizationalTarget: "urn:li:organization:999", role: "CONTENT_ADMIN" }],
        paging: { total: 101 }
      });
    }
  );
  assert.equal(liCalls, 2);
  assert.equal(liPaged.status, "reachable");
  assert.equal(liPaged.canPublish, true);

  const liSponsored = await inspectSocialConnection(
    { platform: "linkedin", isOrganization: true, orgUrn: "urn:li:organization:42", accessToken: "tok" },
    async () => Response.json({ elements: [{ organizationalTarget: "urn:li:organization:42", role: "DIRECT_SPONSORED_CONTENT_POSTER" }] })
  );
  assert.equal(liSponsored.status, "permission");
  assert.equal(liSponsored.canPublish, false);

  const thNoPub = await inspectSocialConnection(
    { platform: "threads", providerAccountId: "t1", accessToken: "tok", grantedScopes: ["threads_basic"] },
    async () => Response.json({ id: "t1" })
  );
  assert.equal(thNoPub.status, "permission");
  assert.equal(thNoPub.canPublish, false);

  const xNoWrite = await inspectSocialConnection(
    { platform: "twitter", providerAccountId: "x1", accessToken: "tok", grantedScopes: ["tweet.read", "users.read"] },
    async () => Response.json({ data: { id: "x1" } })
  );
  assert.equal(xNoWrite.status, "permission");
  assert.equal(xNoWrite.canPublish, false);

  const pinNoWrite = await inspectSocialConnection(
    { platform: "pinterest", accessToken: "tok", grantedScopes: ["boards:read", "user_accounts:read"] },
    async () => Response.json({ username: "brand" })
  );
  assert.equal(pinNoWrite.status, "permission");
  assert.equal(pinNoWrite.canPublish, false);

  const gmbNoManage = await inspectSocialConnection(
    { platform: "gmb", accessToken: "tok", grantedScopes: ["openid", "email"] },
    async () => Response.json({ email: "owner@example.com" })
  );
  assert.equal(gmbNoManage.status, "permission");
  assert.equal(gmbNoManage.canPublish, false);
});

test("Round 3: isPrivateIpAddress blocks expanded IPv6 loopback, zone IDs, NAT64, 6to4, and benchmarking ranges", () => {
  for (const ip of ["0:0:0:0:0:0:0:1", "0000:0000:0000:0000:0000:0000:0000:0000", "0:0:0:0:0:ffff:127.0.0.1", "fe80::1%eth0", "64:ff9b::127.0.0.1", "2002:7f00:0001::", "198.18.0.1"]) {
    assert.equal(isPrivateIpAddress(ip), true, `Expected private block for ${ip}`);
  }
  assert.equal(isPrivateIpAddress("93.184.216.34"), false);
});

test("Round 3: Threads, Facebook buffer/feed, LinkedIn, Pinterest, and YouTube mark uncertain outcomes and fail closed", async () => {
  const orig = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => origTimeout(fn, 0);
  try {
    // Threads must NOT treat HTTP 500 or missing status as FINISHED
    globalThis.fetch = async (url) => {
      if (String(url).endsWith("/threads")) return Response.json({ id: "th_c1" });
      if (String(url).includes("fields=status")) return new Response("Server Error", { status: 500 });
      return assert.fail("Should not publish after failed container status check");
    };
    await assert.rejects(
      postToThreads({ threadsUserId: "u1", accessToken: "tok", text: "Hi", mediaUrl: "https://cdn.example/v.mp4", isVideo: true }),
      /status check failed/
    );

    // Threads publish timeout => unconfirmed
    globalThis.fetch = async (url) => {
      if (String(url).endsWith("/threads")) return Response.json({ id: "th_c2" });
      if (String(url).endsWith("/threads_publish")) {
        const e = new Error("timeout");
        e.name = "TimeoutError";
        throw e;
      }
      return assert.fail("Unexpected " + url);
    };
    await assert.rejects(
      postToThreads({ threadsUserId: "u1", accessToken: "tok", text: "Hi" }),
      err => err.unconfirmed === true
    );

    // Facebook buffer & feed use current Meta Graph version and mark 500 unconfirmed
    const fbUrls = [];
    globalThis.fetch = async (url) => {
      fbUrls.push(String(url));
      return new Response("Err", { status: 500 });
    };
    await assert.rejects(
      postToFacebook({ pageId: "1", pageAccessToken: "tok", videoBuffer: Buffer.from("img"), title: "T", description: "D", isVideo: false }),
      err => err.unconfirmed === true
    );
    await assert.rejects(
      postToFacebook({ pageId: "1", pageAccessToken: "tok", title: "T", description: "D", isVideo: false }),
      err => err.unconfirmed === true
    );
    assert.ok(fbUrls.every((u) => u.includes(`/${version()}/`)));

    // LinkedIn & Pinterest 500 => unconfirmed
    globalThis.fetch = async () => new Response("Err", { status: 500 });
    await assert.rejects(
      postToLinkedIn({ accessToken: "tok", authorUrn: "urn:li:person:1", title: "T", description: "D", isVideo: false }),
      err => err.unconfirmed === true
    );
    await assert.rejects(
      postToPinterest({ accessToken: "tok", title: "T", description: "D", mediaUrl: "https://cdn.example/i.jpg", boardId: "b1" }),
      err => err.unconfirmed === true
    );

    // Register resolve hook so Next.js extensionless & @/ imports inside youtube.js / deletePostFromPlatform.js load in Node ESM
    const { registerHooks } = await import("node:module");
    const { existsSync } = await import("node:fs");
    const { pathToFileURL, fileURLToPath } = await import("node:url");
    const pathMod = await import("node:path");
    const repoRoot = pathMod.resolve(pathMod.dirname(fileURLToPath(import.meta.url)), "..");
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("@/")) {
          const baseTarget = pathMod.join(repoRoot, specifier.slice(2));
          for (const c of [baseTarget, `${baseTarget}.js`, `${baseTarget}.mjs`, pathMod.join(baseTarget, "index.js")]) {
            if (existsSync(c)) return { shortCircuit: true, url: pathToFileURL(c).href };
          }
        }
        if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:") && !pathMod.extname(specifier)) {
          const parentDir = pathMod.dirname(fileURLToPath(context.parentURL));
          const baseTarget = pathMod.resolve(parentDir, specifier);
          for (const c of [`${baseTarget}.js`, `${baseTarget}.mjs`, pathMod.join(baseTarget, "index.js")]) {
            if (existsSync(c)) return { shortCircuit: true, url: pathToFileURL(c).href };
          }
        }
        return nextResolve(specifier, context);
      }
    });
    const { postToYouTube } = await import("../lib/platforms/youtube.js");
    const { deletePostFromPlatform } = await import("../lib/platforms/deletePostFromPlatform.js");

    // YouTube upload missing ID => unconfirmed
    globalThis.fetch = async (url) => {
      if (String(url).includes("uploadType=resumable")) return new Response("", { status: 200, headers: { location: "https://upload.example/session" } });
      return Response.json({});
    };
    await assert.rejects(
      postToYouTube({ accessToken: "tok", videoBuffer: Buffer.from("vid"), title: "T", description: "D" }),
      err => err.unconfirmed === true
    );

    // deletePostFromPlatform encodes IDs and uses current Graph version
    const delUrls = [];
    globalThis.fetch = async (url) => {
      delUrls.push(String(url));
      return Response.json({ success: true, data: { deleted: true } });
    };
    await deletePostFromPlatform({ platform: "facebook", account: { accessToken: "t" }, platformPostId: "123_456" });
    await deletePostFromPlatform({ platform: "youtube", account: { accessToken: "t" }, platformPostId: "vid&x=1" });
    await deletePostFromPlatform({ platform: "twitter", account: { accessToken: "t" }, platformPostId: "tw/1" });
    await deletePostFromPlatform({ platform: "pinterest", account: { accessToken: "t" }, platformPostId: "pin?1" });
    assert.ok(delUrls[0].includes(`/${version()}/123_456`));
    assert.ok(delUrls[1].includes("id=vid%26x%3D1"));
    assert.ok(delUrls[2].includes("/tweets/tw%2F1"));
    assert.ok(delUrls[3].includes("/pins/pin%3F1"));
  } finally {
    globalThis.fetch = orig;
    globalThis.setTimeout = origTimeout;
  }
});

test("Round 3: oauthScopes enables business_management only when opted in", () => {
  const prev = process.env.SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT;
  try {
    delete process.env.SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT;
    assert.equal(oauthScopes().includes("business_management"), false);
    process.env.SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT = "true";
    assert.equal(oauthScopes().includes("business_management"), true);
  } finally {
    if (prev === undefined) delete process.env.SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT;
    else process.env.SOCIAL_META_INCLUDE_BUSINESS_MANAGEMENT = prev;
  }
});

test("Final audit: Twitter throws on explicit media fetch/upload/processing failures instead of posting text-only", async () => {
  const origFetch = globalThis.fetch;
  const origTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => origTimeout(fn, 0);
  try {
    let tweetCalled = false;
    // 1. mediaUrl fetch HTTP failure
    globalThis.fetch = async (url) => {
      if (String(url).includes("/2/tweets")) {
        tweetCalled = true;
        return Response.json({ data: { id: "bad" } });
      }
      return new Response("Not Found", { status: 404 });
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", mediaUrl: "https://93.184.216.34/missing.jpg", text: "Caption" }),
      /Twitter media fetch failed.*404/
    );
    assert.equal(tweetCalled, false);

    // 2. mediaUrl empty body
    globalThis.fetch = async (url) => {
      if (String(url).includes("/2/tweets")) {
        tweetCalled = true;
        return Response.json({ data: { id: "bad" } });
      }
      return new Response(Buffer.alloc(0), { status: 200 });
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", mediaUrl: "https://93.184.216.34/empty.jpg", text: "Caption" }),
      /empty media response/
    );
    assert.equal(tweetCalled, false);

    // 3. mediaUrl SSRF blocked
    globalThis.fetch = async () => assert.fail("Must not fetch blocked URL or tweet");
    await assert.rejects(
      postToTwitter({ accessToken: "tok", mediaUrl: "http://127.0.0.1/internal.jpg", text: "Caption" }),
      /SSRF blocked/
    );

    // 4. INIT HTTP 500
    globalThis.fetch = async (url) => {
      if (String(url).includes("/2/tweets")) tweetCalled = true;
      return new Response("Boom", { status: 500 });
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("img"), text: "Caption", isVideo: false }),
      /INIT failed \(HTTP 500\)/
    );
    assert.equal(tweetCalled, false);

    // 5. INIT missing media ID
    globalThis.fetch = async (url) => {
      if (String(url).includes("/2/tweets")) tweetCalled = true;
      return Response.json({});
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("img"), text: "Caption", isVideo: false }),
      /missing media ID/
    );
    assert.equal(tweetCalled, false);

    // 6. APPEND HTTP 500
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/2/tweets")) tweetCalled = true;
      if (u.endsWith("/append")) return new Response("Append fail", { status: 500 });
      if (u.endsWith("/initialize")) return Response.json({ data: { id: "m_1" } });
      return assert.fail("Unexpected " + u);
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("img"), text: "Caption", isVideo: false }),
      /APPEND failed at segment 0 \(HTTP 500\)/
    );
    assert.equal(tweetCalled, false);

    // 7. FINALIZE HTTP 500
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/2/tweets")) tweetCalled = true;
      if (u.endsWith("/initialize")) return Response.json({ data: { id: "m_1" } });
      if (u.endsWith("/append")) return new Response(null, { status: 204 });
      if (u.endsWith("/finalize")) return new Response("Finalize fail", { status: 500 });
      return assert.fail("Unexpected " + u);
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("img"), text: "Caption", isVideo: false }),
      /FINALIZE failed \(HTTP 500\)/
    );
    assert.equal(tweetCalled, false);

    // 8. STATUS HTTP 500 (must not treat empty parsed body as ready)
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/2/tweets")) tweetCalled = true;
      if (u.endsWith("/initialize")) return Response.json({ data: { id: "m_1" } });
      if (u.endsWith("/append")) return new Response(null, { status: 204 });
      if (u.endsWith("/finalize")) return Response.json({ data: { id: "m_1", processing_info: { state: "pending", check_after_secs: 0 } } });
      if (u.includes("command=STATUS")) return new Response("Status fail", { status: 500 });
      return assert.fail("Unexpected " + u);
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("vid"), text: "Caption", isVideo: true }),
      /status check failed \(HTTP 500\)/
    );
    assert.equal(tweetCalled, false);

    // 9. STATUS invalid processing_info (200 with {})
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/2/tweets")) tweetCalled = true;
      if (u.endsWith("/initialize")) return Response.json({ data: { id: "m_1" } });
      if (u.endsWith("/append")) return new Response(null, { status: 204 });
      if (u.endsWith("/finalize")) return Response.json({ data: { id: "m_1", processing_info: { state: "in_progress", check_after_secs: 0 } } });
      if (u.includes("command=STATUS")) return Response.json({});
      return assert.fail("Unexpected " + u);
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("vid"), text: "Caption", isVideo: true }),
      /invalid processing_info/
    );
    assert.equal(tweetCalled, false);

    // 10. STATUS terminal failure state
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/2/tweets")) tweetCalled = true;
      if (u.endsWith("/initialize")) return Response.json({ data: { id: "m_1" } });
      if (u.endsWith("/append")) return new Response(null, { status: 204 });
      if (u.endsWith("/finalize")) return Response.json({ data: { id: "m_1", processing_info: { state: "failed", error: { message: "Unsupported codec" } } } });
      return assert.fail("Unexpected " + u);
    };
    await assert.rejects(
      postToTwitter({ accessToken: "tok", videoBuffer: Buffer.from("vid"), text: "Caption", isVideo: true }),
      /failed with state "failed".*Unsupported codec/
    );
    assert.equal(tweetCalled, false);

    // 11. Text-only tweet (no mediaUrl/videoBuffer or whitespace mediaUrl) still succeeds
    let postedBody = null;
    globalThis.fetch = async (url, init) => {
      assert.ok(String(url).includes("/2/tweets"));
      postedBody = JSON.parse(init.body);
      return Response.json({ data: { id: "tw_text_ok" } });
    };
    const ok = await postToTwitter({ accessToken: "tok", mediaUrl: "   ", text: "Text only post" });
    assert.equal(ok.id, "tw_text_ok");
    assert.equal(postedBody.media, undefined);
  } finally {
    globalThis.fetch = origFetch;
    globalThis.setTimeout = origTimeout;
  }
});

test("Round 2: FB Page health check does NOT query tasks on /{pageId} and succeeds when Graph rejects tasks with #100", async () => {
  let queriedUrl = "";
  const res = await inspectSocialConnection(
    {
      platform: "facebook",
      pageId: "998877",
      accessToken: "page-tok",
      tasks: ["CREATE_CONTENT", "MANAGE"],
      grantedScopes: ["pages_show_list", "pages_manage_posts"]
    },
    async (url) => {
      queriedUrl = String(url);
      if (queriedUrl.includes("tasks")) {
        return Response.json({ error: { code: 100, message: "(#100) Tried accessing nonexisting field (tasks) on node type (Page)" } }, { status: 400 });
      }
      return Response.json({ id: "998877" });
    }
  );
  assert.equal(queriedUrl.includes("tasks"), false, `Health check must never query tasks: ${queriedUrl}`);
  assert.ok(queriedUrl.includes("fields=id"));
  assert.equal(res.status, "reachable");
  assert.equal(res.canPublish, true);
});

test("Round 2: discoverMetaPages strips tasks on Strategy 2 & Strategy 3 and hydrates Strategy 3 pages missing access_token", async () => {
  const orig = globalThis.fetch;
  const seenFields = {};
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    const fields = u.searchParams.get("fields") || "";
    seenFields[u.pathname] = fields;
    // Simulate Meta Graph strictly rejecting `tasks` on anything other than /me/accounts
    if (!u.pathname.endsWith("/me/accounts") && /(?:^|,)tasks(?:,|$)/.test(fields)) {
      return Response.json({ error: { code: 100, message: "(#100) Tried accessing nonexisting field (tasks) on node type (Page)" } }, { status: 400 });
    }
    if (u.pathname.endsWith("/me/accounts")) {
      return Response.json({ data: [{ id: "101", name: "Direct Page", access_token: "tok_101", tasks: ["CREATE_CONTENT"] }] });
    }
    if (u.pathname.endsWith("/debug_token")) {
      return Response.json({ data: { granular_scopes: [{ scope: "pages_manage_posts", target_ids: ["102"] }] } });
    }
    if (u.pathname.endsWith("/102")) {
      return Response.json({ id: "102", name: "Granular Page", access_token: "tok_102" });
    }
    if (u.pathname.endsWith("/me/businesses")) {
      return Response.json({ data: [{ id: "700", name: "Agency Portfolio" }] });
    }
    if (u.pathname.endsWith("/700/owned_pages")) {
      // Meta Business Portfolio owned_pages often omits access_token & IG link
      return Response.json({ data: [{ id: "303", name: "Portfolio Page" }] });
    }
    if (u.pathname.endsWith("/700/client_pages")) {
      return Response.json({ data: [] });
    }
    if (u.pathname.endsWith("/303")) {
      // Post-Strategy-3 hydration returns page token & linked IG account
      return Response.json({
        id: "303",
        name: "Portfolio Page",
        access_token: "tok_303_hydrated",
        instagram_business_account: { id: "ig_303", username: "portfolio_ig" }
      });
    }
    throw new Error("Unexpected URL: " + url);
  };
  try {
    const res = await discoverMetaPages("user_tok", { appId: "1", appSecret: "sec" });
    assert.ok(seenFields[`/${version()}/me/accounts`].includes("tasks"), "Strategy 1 should keep tasks");
    assert.equal(seenFields[`/${version()}/102`].includes("tasks"), false, "Strategy 2 must strip tasks");
    assert.equal(seenFields[`/${version()}/700/owned_pages`].includes("tasks"), false, "Strategy 3 must strip tasks");
    assert.equal(seenFields[`/${version()}/303`].includes("tasks"), false, "Hydration pass must strip tasks");
    const p303 = res.pages.find((p) => p.id === "303");
    assert.ok(p303, "Portfolio Page 303 must be discovered");
    assert.equal(p303.access_token, "tok_303_hydrated", "Strategy 3 page must be hydrated with access_token");
    assert.equal(p303.instagram_business_account?.id, "ig_303", "Strategy 3 page must be hydrated with IG account");
    assert.equal(res.pages.length, 3);
  } finally {
    globalThis.fetch = orig;
  }
});

test("Round 2: LinkedIn personal falls back to /v2/me on 403 & checks ID match; dual-role org passes canPublish", async () => {
  // 1. Personal profile: /v2/userinfo returns 403, fallback /v2/me returns matching id
  const called = [];
  const personalOk = await inspectSocialConnection(
    { platform: "linkedin", providerAccountId: "member_42", accessToken: "tok", grantedScopes: ["r_basicprofile", "w_member_social"] },
    async (url) => {
      called.push(String(url));
      if (String(url).includes("/v2/userinfo")) return new Response("Forbidden", { status: 403 });
      if (String(url).includes("/v2/me")) return Response.json({ id: "member_42" });
      return assert.fail("Unexpected " + url);
    }
  );
  assert.equal(called.length, 2);
  assert.equal(personalOk.status, "reachable");
  assert.equal(personalOk.canPublish, true);

  // 2. Personal profile: /v2/me returns different member ID -> mismatch
  const personalMismatch = await inspectSocialConnection(
    { platform: "linkedin", providerAccountId: "member_42", accessToken: "tok" },
    async (url) => {
      if (String(url).includes("/v2/userinfo")) return new Response("Forbidden", { status: 403 });
      return Response.json({ id: "member_other" });
    }
  );
  assert.equal(personalMismatch.status, "mismatch");

  // 3. Company Page: user has ANALYST first + ADMINISTRATOR second (on organizationBrand URN) -> canPublish: true
  const dualRole = await inspectSocialConnection(
    { platform: "linkedin", isOrganization: true, orgUrn: "urn:li:organization:555", accessToken: "tok", grantedScopes: ["w_organization_social"] },
    async () =>
      Response.json({
        elements: [
          { organizationalTarget: "urn:li:organization:555", role: "ANALYST" },
          { organizationalTarget: "urn:li:organizationBrand:555", role: "ADMINISTRATOR" }
        ]
      })
  );
  assert.equal(dualRole.status, "reachable");
  assert.equal(dualRole.canPublish, true);
});

test("Round 2: Pinterest board health check verifies username & boardId, and GMB verifies email match", async () => {
  // Pinterest board: matching username + accessible board -> reachable
  const pinOk = await inspectSocialConnection(
    { platform: "pinterest", isBoard: true, boardId: "b_99", username: "@brand/Summer", accessToken: "tok", grantedScopes: ["pins:write", "boards:read"] },
    async (url) => {
      if (String(url).includes("/v5/user_account")) return Response.json({ username: "brand" });
      if (String(url).includes("/v5/boards/b_99")) return Response.json({ id: "b_99", name: "Summer" });
      return assert.fail("Unexpected " + url);
    }
  );
  assert.equal(pinOk.status, "reachable");
  assert.equal(pinOk.canPublish, true);

  // Pinterest board: deleted/404 board -> mismatch
  const pinMissingBoard = await inspectSocialConnection(
    { platform: "pinterest", isBoard: true, boardId: "b_gone", username: "@brand/Old", accessToken: "tok" },
    async (url) => {
      if (String(url).includes("/v5/user_account")) return Response.json({ username: "brand" });
      if (String(url).includes("/v5/boards/b_gone")) return new Response("Not Found", { status: 404 });
      return assert.fail("Unexpected " + url);
    }
  );
  assert.equal(pinMissingBoard.status, "mismatch");

  // Pinterest username mismatch -> mismatch
  const pinWrongUser = await inspectSocialConnection(
    { platform: "pinterest", username: "@brand", accessToken: "tok" },
    async () => Response.json({ username: "someone_else" })
  );
  assert.equal(pinWrongUser.status, "mismatch");

  // GMB matching email -> reachable
  const gmbOk = await inspectSocialConnection(
    { platform: "gmb", providerAccountId: "Owner@Biz.com", accessToken: "tok", grantedScopes: ["https://www.googleapis.com/auth/business.manage"] },
    async () => Response.json({ email: "owner@biz.com" })
  );
  assert.equal(gmbOk.status, "reachable");
  assert.equal(gmbOk.canPublish, null); // Identity does not establish location/API eligibility.

  // GMB different email -> mismatch
  const gmbWrong = await inspectSocialConnection(
    { platform: "gmb", providerAccountId: "owner@biz.com", accessToken: "tok" },
    async () => Response.json({ email: "other@biz.com" })
  );
  assert.equal(gmbWrong.status, "mismatch");
});

test("Round 2: 401 auto-refresh retries once on Twitter v2 upload, LinkedIn, Pinterest, and YouTube + MetaOAuthService.start uses rerequest & fallback redirect", async () => {
  const origFetch = globalThis.fetch;
  const origEnv = {
    TWITTER_CLIENT_ID: process.env.TWITTER_CLIENT_ID,
    TWITTER_CLIENT_SECRET: process.env.TWITTER_CLIENT_SECRET,
    LINKEDIN_CLIENT_ID: process.env.LINKEDIN_CLIENT_ID,
    LINKEDIN_CLIENT_SECRET: process.env.LINKEDIN_CLIENT_SECRET,
    PINTEREST_CLIENT_ID: process.env.PINTEREST_CLIENT_ID,
    PINTEREST_CLIENT_SECRET: process.env.PINTEREST_CLIENT_SECRET,
    SOCIAL_META_REDIRECT_URI: process.env.SOCIAL_META_REDIRECT_URI,
    META_APP_ID: process.env.META_APP_ID,
    META_APP_SECRET: process.env.META_APP_SECRET
  };
  process.env.TWITTER_CLIENT_ID = "tw_cid";
  process.env.TWITTER_CLIENT_SECRET = "tw_csec";
  process.env.LINKEDIN_CLIENT_ID = "li_cid";
  process.env.LINKEDIN_CLIENT_SECRET = "li_csec";
  process.env.PINTEREST_CLIENT_ID = "pin_cid";
  process.env.PINTEREST_CLIENT_SECRET = "pin_csec";
  try {
    // 1. Twitter v2 GIF upload hits 401 on INIT -> refreshes once -> succeeds with tweet_gif category
    let twInitCalls = 0;
    let twRefreshCalls = 0;
    let initBody = null;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const auth = init.headers?.Authorization || "";
      if (u.includes("/2/oauth2/token")) {
        twRefreshCalls++;
        return Response.json({ access_token: "tw_fresh", refresh_token: "tw_ref_2", expires_in: 7200 });
      }
      if (u.endsWith("/2/media/upload/initialize")) {
        twInitCalls++;
        initBody = JSON.parse(init.body);
        if (auth === "Bearer tw_stale") return new Response("Unauthorized", { status: 401 });
        assert.equal(auth, "Bearer tw_fresh");
        return Response.json({ data: { id: "m_gif_1" } });
      }
      if (u.endsWith("/2/media/upload/m_gif_1/append")) return new Response(null, { status: 204 });
      if (u.endsWith("/2/media/upload/m_gif_1/finalize")) return Response.json({ data: { id: "m_gif_1" } });
      if (u.endsWith("/2/tweets")) {
        assert.equal(auth, "Bearer tw_fresh");
        return Response.json({ data: { id: "tw_ok_1" } });
      }
      throw new Error("Unexpected Twitter URL: " + u);
    };
    const twRes = await postToTwitter({
      accessToken: "tw_stale",
      refreshToken: "tw_ref_1",
      videoBuffer: Buffer.from("GIF89a"),
      mimeType: "image/gif",
      isVideo: false,
      text: "Hello X"
    });
    assert.equal(twRes.id, "tw_ok_1");
    assert.equal(twInitCalls, 2);
    assert.equal(twRefreshCalls, 1);
    assert.equal(initBody.media_category, "tweet_gif");

    // 2. LinkedIn hits 401 on /rest/posts -> refreshes once -> succeeds
    let liRefreshCalls = 0;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const auth = init.headers?.Authorization || "";
      if (u.includes("linkedin.com/oauth/v2/accessToken")) {
        liRefreshCalls++;
        return Response.json({ access_token: "li_fresh", expires_in: 3600 });
      }
      if (u.endsWith("/rest/posts")) {
        if (auth === "Bearer li_stale") return new Response("Unauthorized", { status: 401 });
        assert.equal(auth, "Bearer li_fresh");
        return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:99" } });
      }
      throw new Error("Unexpected LinkedIn URL: " + u);
    };
    const liRes = await postToLinkedIn({
      accessToken: "li_stale",
      refreshToken: "li_ref",
      authorUrn: "urn:li:organization:555",
      description: "Org post"
    });
    assert.equal(liRes.id, "urn:li:share:99");
    assert.equal(liRefreshCalls, 1);

    // 3. Pinterest hits 401 on /v5/pins -> refreshes once -> succeeds
    let pinRefreshCalls = 0;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const auth = init.headers?.Authorization || "";
      if (u.includes("api.pinterest.com/v5/oauth/token")) {
        pinRefreshCalls++;
        return Response.json({ access_token: "pin_fresh", expires_in: 3600 });
      }
      if (u.endsWith("/v5/pins")) {
        if (auth === "Bearer pin_stale") return new Response("Unauthorized", { status: 401 });
        assert.equal(auth, "Bearer pin_fresh");
        return Response.json({ id: "pin_ok_1" });
      }
      throw new Error("Unexpected Pinterest URL: " + u);
    };
    const pinRes = await postToPinterest({
      accessToken: "pin_stale",
      refreshToken: "pin_ref",
      title: "Pin",
      description: "Desc",
      mediaUrl: "https://cdn.example/img.jpg",
      boardId: "b_1"
    });
    assert.equal(pinRes.id, "pin_ok_1");
    assert.equal(pinRefreshCalls, 1);

    // 4. MetaOAuthService.redirect fallback when SOCIAL_META_REDIRECT_URI is unset
    const { MetaOAuthService } = await import("../lib/social/services.mjs");
    delete process.env.SOCIAL_META_REDIRECT_URI;
    assert.equal(
      MetaOAuthService.redirect("https://app.example.com"),
      "https://app.example.com/api/social/oauth/callback"
    );
  } finally {
    globalThis.fetch = origFetch;
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
