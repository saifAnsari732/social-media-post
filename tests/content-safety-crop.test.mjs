import test from "node:test";
import assert from "node:assert/strict";
import { cropImageGeometry,instagramImageFix } from "../lib/contentSafetyCrop.mjs";
import { compatibilityChecks,scanFingerprint } from "../lib/contentSafety.mjs";

test("portrait crop preserves the exact 4:5 ratio and moves the crop window",()=>{
  const fix = instagramImageFix("image/jpeg",{ width:900,height:1800,bytes:100_000 });
  assert.deepEqual(fix,{ widthUnits:4,heightUnits:5 });
  const left = cropImageGeometry(900,1800,fix,0);
  const right = cropImageGeometry(900,1800,fix,100);
  assert.equal(left.sourceWidth,900);
  assert.equal(left.sourceHeight,1125);
  assert.equal(left.width/left.height,0.8);
  assert.equal(left.y,0);
  assert.equal(right.y,675);
});

test("landscape exports stay within the compatibility ratio and output size bound",()=>{
  const fix = instagramImageFix("image/jpeg",{ width:4800,height:1800 });
  const crop = cropImageGeometry(4800,1800,fix);
  assert.equal(crop.width/crop.height,1.9);
  assert.ok(crop.width <= 1440);
  assert.ok(crop.x > 0 && crop.x+crop.sourceWidth <= 4800);
  assert.equal(cropImageGeometry(1,1,fix),null);
});

test("conversion alone preserves composition and only appears for actionable image findings",()=>{
  const fix = instagramImageFix("image/png",{ width:900,height:900 });
  assert.deepEqual(cropImageGeometry(900,900,fix),{ x:0,y:0,sourceWidth:900,sourceHeight:900,width:900,height:900 });
  assert.equal(instagramImageFix("video/mp4",{ width:900,height:1600 }),null);
  const fields = { title:"",description:"" };
  const checks = compatibilityChecks({ platforms:["instagram","linkedin"],mime:"image/webp",fields,metadata:{ width:900,height:900,bytes:100_000 } });
  assert.deepEqual(checks[0].imageFix,{ widthUnits:0,heightUnits:0 });
  assert.equal(checks[1].imageFix,undefined);
});

test("cropped media cannot reuse the original report fingerprint",()=>{
  const post = { title:"Brand update",description:"Introducing our product",tags:"",brand:null,accountIds:["ig"] };
  assert.notEqual(scanFingerprint({ ...post,mediaFingerprint:"original" }),scanFingerprint({ ...post,mediaFingerprint:"cropped" }));
});
