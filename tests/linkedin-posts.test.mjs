import test from "node:test";
import assert from "node:assert/strict";
import { postToLinkedIn, linkedInVersion } from "../lib/platforms/linkedin.js";

test("LinkedIn text publishing uses versioned posts and provider response ID", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:123" } });
  };
  try {
    const result = await postToLinkedIn({ accessToken: "test", authorUrn: "urn:li:person:123", description: "Hello" });
    assert.equal(result.id, "urn:li:share:123");
    assert.equal(calls[0].url, "https://api.linkedin.com/rest/posts");
    assert.equal(calls[0].init.headers["LinkedIn-Version"], linkedInVersion());
    assert.equal(JSON.parse(calls[0].init.body).commentary, "Hello");
  } finally { globalThis.fetch = original; }
});

test("LinkedIn video finalizes ordered parts before publishing", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes("videos?action=initializeUpload")) return Response.json({ value: {
      video: "urn:li:video:1", uploadToken: "upload",
      uploadInstructions: [
        { firstByte: 0, lastByte: 1, uploadUrl: "https://storage.example/1" },
        { firstByte: 2, lastByte: 3, uploadUrl: "https://storage.example/2" }
      ]
    } });
    if (url.startsWith("https://storage.example")) return new Response(null, { headers: { etag: '"' + url.at(-1) + '"' } });
    if (url.includes("finalizeUpload")) return new Response(null);
    if (url.endsWith("/posts")) return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:2" } });
    assert.fail(url);
  };
  try {
    await postToLinkedIn({ accessToken: "test", authorUrn: "urn:li:organization:1", videoBuffer: Buffer.from("abcd"), isVideo: true });
    assert.equal(calls.length, 5);
    assert.equal(calls[1].init.headers.Authorization, undefined);
    assert.equal(calls[1].init.body.toString(), "ab");
    assert.equal(calls[2].init.body.toString(), "cd");
    assert.deepEqual(JSON.parse(calls[3].init.body).finalizeUploadRequest.uploadedPartIds, ["1", "2"]);
    assert.equal(JSON.parse(calls[4].init.body).content.media.id, "urn:li:video:1");
  } finally { globalThis.fetch = original; }
});

test("LinkedIn missing post ID and transport failures remain unconfirmed", async () => {
  const original = globalThis.fetch;
  try {
    for (const fetcher of [async () => new Response(null, { status: 201 }), async () => { throw new Error("offline"); }]) {
      globalThis.fetch = fetcher;
      await assert.rejects(postToLinkedIn({ accessToken: "test", authorUrn: "urn:li:person:1", description: "Hello" }), err => err.unconfirmed === true);
    }
  } finally { globalThis.fetch = original; }
});
