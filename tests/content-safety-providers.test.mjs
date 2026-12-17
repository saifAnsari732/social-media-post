import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { specialistChecks } from "../lib/contentSafetyProviders.mjs";
import { compatibilityChecks, summarizeChecks } from "../lib/contentSafety.mjs";

const env = {
  CONTENT_SAFETY_SIGHTENGINE_USER:"test-user",
  CONTENT_SAFETY_SIGHTENGINE_SECRET:"test-secret",
  CONTENT_SAFETY_VISION_API_KEY:"test-key"
};
const image = Buffer.from("sample");

test("workspace opt-in controls transfer of media to specialist providers", async () => {
  const checks = await specialistChecks({ bytes:image,mime:"image/png",enabled:false,env,
    fetcher:()=>assert.fail("provider received media without workspace opt-in") });
  assert.equal(checks[0].status,"Unavailable");
  assert.equal(checks[3].status,"Not applicable");
});

test("specialist responses show detection evidence and safe links without scoring a match as infringement", async () => {
  const checks = await specialistChecks({ bytes:image,mime:"image/png",enabled:true,env,fetcher:async (url,options)=>{
    if (url.includes("sightengine")) {
      assert.equal(options.body.get("models"),"genai");
      return Response.json({ status:"success",type:{ ai_generated:0.76 } });
    }
    assert.equal(options.headers["x-goog-api-key"],"test-key");
    return Response.json({ responses:[{ webDetection:{ fullMatchingImages:[{url:"javascript:alert(1)"},{url:"https://example.com/match"}] },
      logoAnnotations:[{ description:"Example brand" }] }] });
  } });
  assert.equal(checks[0].confidence,76);
  assert.equal(checks[0].risk,undefined);
  assert.deepEqual(checks[1].links,["https://example.com/match"]);
  assert.equal(checks[2].review,true);
  assert.equal(summarizeChecks(checks).reviewRequired,true);
});

test("provider failures stay unavailable and platform compatibility checks are explicit", async () => {
  const failures = await specialistChecks({ bytes:image,mime:"image/png",enabled:true,env,fetcher:async()=>new Response("",{status:429}) });
  assert.ok(failures.slice(0,3).every(check=>check.status === "Unavailable"));
  assert.equal(summarizeChecks(failures).score,null);
  const checks = compatibilityChecks({ platforms:["youtube","linkedin"],mime:"image/png",fields:{title:"Example",description:"Example"} });
  assert.equal(checks[0].status,"Incompatible");
  assert.equal(checks[1].status,"Unavailable");
  assert.ok(summarizeChecks(checks).score < 40);
});

const ffmpeg = process.env.TEST_FFMPEG || "ffmpeg";
const ffmpegAvailable = spawnSync(ffmpeg,["-version"],{ stdio:"ignore",windowsHide:true }).status === 0;

test("video scan extracts a frame and signed audio sample with real FFmpeg",{ skip:!ffmpegAvailable },async ()=>{
  const video = spawnSync(ffmpeg,[
    "-hide_banner","-loglevel","error","-f","lavfi","-i","color=s=64x64:d=1","-f","lavfi","-i","sine=duration=1",
    "-shortest","-c:v","mpeg4","-c:a","aac","-movflags","+frag_keyframe+empty_moov","-f","mp4","pipe:1"
  ],{ windowsHide:true });
  assert.equal(video.status,0,video.stderr.toString());
  const checked = new Set();
  const checks = await specialistChecks({ bytes:video.stdout,mime:"video/mp4",enabled:true,env:{
    ...env,CONTENT_SAFETY_FFMPEG_PATH:ffmpeg,CONTENT_SAFETY_ACR_HOST:"identify-eu-west-1.acrcloud.com",
    CONTENT_SAFETY_ACR_ACCESS_KEY:"test-key",CONTENT_SAFETY_ACR_SECRET:"test-secret"
  },fetcher:async (url,options)=>{
    if (url.includes("sightengine")) return Response.json({ status:"success",data:{ frames:[{ type:{ ai_generated:0.25 } }] } });
    if (url.includes("acrcloud")) {
      const sample = await options.body.get("sample").arrayBuffer();
      assert.equal(Buffer.from(sample).toString("ascii",0,4),"RIFF");
      assert.ok(options.body.get("signature"));
      checked.add("audio");
      return Response.json({ status:{ code:1001 } });
    }
    const request = JSON.parse(options.body).requests[0];
    assert.equal(Buffer.from(request.image.content,"base64").subarray(0,3).toString("hex"),"ffd8ff");
    checked.add("image");
    return Response.json({ responses:[{ webDetection:{} }] });
  } });
  assert.deepEqual([...checked].sort(),["audio","image"]);
  assert.equal(checks[0].confidence,25);
  assert.equal(checks[3].status,"No match returned");
});
