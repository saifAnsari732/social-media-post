import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileEvidence, inspectMedia, scanMediaType } from "../lib/contentSafetyMedia.mjs";
import { compatibilityChecks } from "../lib/contentSafety.mjs";

test("JPEG headers report dimensions and EXIF presence without claiming camera origin",async ()=>{
  const jpeg = Buffer.from("ffd8ffe10008457869660000ffc0000808032004b001ffd9","hex");
  const type = scanMediaType(jpeg);
  assert.equal(type,"image/jpeg");
  const metadata = await inspectMedia(jpeg,type);
  assert.deepEqual(metadata,{ width:1200,height:800,exif:true,bytes:jpeg.length });
  const checks = fileEvidence(metadata,true);
  assert.match(checks[1].evidence,/can be edited/);
  assert.equal(checks[2].status,"Verified byte match");
});

test("invalid or truncated headers do not produce verified dimensions",async ()=>{
  const png = Buffer.from("89504e470d0a1a0a0000000d494844520000080000000400","hex");
  const metadata = await inspectMedia(png,scanMediaType(png));
  assert.equal(metadata.width,undefined);
  assert.equal(fileEvidence(metadata,false)[0].status,"Unavailable");
  assert.equal(scanMediaType(Buffer.from("placeholder")),null);
});

test("platform compatibility uses dimensions and marks missing data",()=>{
  const fields = { title:"A title",description:"A description" };
  const checks = compatibilityChecks({ platforms:["instagram","linkedin"],mime:"image/webp",fields,metadata:{ width:1200,height:700,bytes:1000 } });
  assert.ok(checks.every(check=>check.status === "Incompatible"));
  const video = compatibilityChecks({ platforms:["youtube"],mime:"video/mp4",fields,metadata:{ width:720,height:1280,duration:12,fps:30,codec:"h264" } });
  assert.equal(video[0].status,"Verified selected checks");
  assert.equal(compatibilityChecks({ platforms:["linkedin"],mime:"image/png",fields })[0].status,"Unavailable");
});

const ffmpeg = process.env.TEST_FFMPEG || "ffmpeg";
const ffprobe = process.env.TEST_FFPROBE || "ffprobe";
const toolsPresent = [ffmpeg,ffprobe].every(command=>spawnSync(command,["-version"],{ stdio:"ignore",windowsHide:true }).status === 0);

test("real FFprobe measures video geometry, duration and audio tracks",{ skip:!toolsPresent },async ()=>{
  const video = spawnSync(ffmpeg,[
    "-hide_banner","-loglevel","error","-f","lavfi","-i","color=s=640x480:r=30:d=1",
    "-f","lavfi","-i","sine=duration=1","-shortest","-c:v","mpeg4","-c:a","aac",
    "-movflags","+frag_keyframe+empty_moov","-f","mp4","pipe:1"
  ],{ windowsHide:true });
  assert.equal(video.status,0,video.stderr.toString());
  const type = scanMediaType(video.stdout);
  const metadata = await inspectMedia(video.stdout,type,ffprobe);
  assert.equal(metadata.width,640);
  assert.equal(metadata.height,480);
  assert.ok(metadata.fps >= 29 && metadata.fps <= 31);
  assert.ok(metadata.duration > 0.9 && metadata.duration < 1.2);
  assert.equal(metadata.codec,"mpeg4");
  assert.equal(metadata.hasAudio,true);
});
