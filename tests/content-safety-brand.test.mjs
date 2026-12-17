import test from "node:test";
import assert from "node:assert/strict";
import { File } from "node:buffer";
import { brandReferenceParts,createBrandAsset,parseBrandIdentity,publicBrandAssets } from "../lib/contentSafetyBrand.mjs";
import { scanFingerprint } from "../lib/contentSafety.mjs";

const jpeg = Buffer.from("ffd8ffe10008457869660000ffc0000808032004b001ffd9","hex");

test("brand identity normalizes colors and validates bounded text",()=>{
  const identity = parseBrandIdentity({ colors:["#001abc","#001ABC"],voice:" Direct ",restrictedClaims:" Guaranteed returns " });
  assert.deepEqual(identity,{ colors:["#001ABC"],voice:"Direct",typography:"",restrictedClaims:"Guaranteed returns" });
  assert.throws(()=>parseBrandIdentity({ colors:["white"] }),/hex|format/);
  assert.throws(()=>parseBrandIdentity({ typography:"x".repeat(201) }),/200/);
  assert.throws(()=>parseBrandIdentity([]),/valid/);
});

test("approved assets are byte-checked before model input and storage metadata strips bytes",async ()=>{
  const logo = await createBrandAsset("logo",new File([jpeg],"logo.jpg",{ type:"image/jpeg" }));
  const assets = { logo };
  assert.equal(brandReferenceParts(assets)[1].inlineData.data,jpeg.toString("base64"));
  assert.deepEqual(Object.keys(publicBrandAssets(assets).logo).sort(),["name","uploadedAt"]);
  assert.equal(brandReferenceParts({ logo:{ ...logo,data:Buffer.from("tampered").toString("base64") } }).length,0);
  await assert.rejects(createBrandAsset("logo",new File(["malicious"],"fake.jpg",{ type:"image/jpeg" })),/JPEG/);
  await assert.rejects(createBrandAsset("unknown",new File([jpeg],"logo.jpg")),/type/);
});

test("new references, colors and restricted claims invalidate the current approval fingerprint",async ()=>{
  const logo = await createBrandAsset("logo",new File([jpeg],"logo.jpg"));
  const request = { title:"Launch",description:"A sample",tags:"",mediaFingerprint:"sample",accountIds:["account"] };
  const brand = { name:"Example",guidelines:"Use neutral wording",identity:{ colors:["#001ABC"] },assets:{ logo } };
  const original = scanFingerprint({ ...request,brand });
  assert.notEqual(scanFingerprint({ ...request,brand:{ ...brand,assets:{} } }),original);
  assert.notEqual(scanFingerprint({ ...request,brand:{ ...brand,identity:{ colors:["#000000"] } } }),original);
  assert.notEqual(scanFingerprint({ ...request,brand:{ ...brand,identity:{ ...brand.identity,restrictedClaims:"Never promise returns" } } }),original);
  assert.equal(scanFingerprint({ ...request,brand:{ ...brand,assets:{ logo:{ ...logo,name:"renamed.jpg" } } } }),original);
});
