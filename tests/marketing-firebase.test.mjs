import test from "node:test";
import assert from "node:assert/strict";
import { businessProfile, localDayAndHour, agentPrompt, runMarketingAgent, makeLead } from "../lib/marketingIntelligence.mjs";

test("approved brand context includes claims, personas and validated reference URLs", () => {
  const profile = businessProfile({ name: "Brand", approvedClaims: "Recyclable packaging", audiencePersonas: "Retail buyers",
    defaultCta: "Request a quote", referenceImages: "https://example.com/brand.png\nhttps://example.com/second.png" });
  assert.equal(profile.referenceImages.split("\n").length, 2);
  assert.match(agentPrompt("creative", profile, "Draft a caption"), /Recyclable packaging/);
  assert.throws(() => businessProfile({ name: "Brand", referenceImages: "http://example.com/image.png" }), /HTTPS/);
});
import { authorizedBusinessLocations, businessLocations, businessRequest } from "../lib/googleBusiness.mjs";

test("Google Business uses a refreshed token once and preserves access errors",async()=>{
  let refreshed=0;
  const refresh=async()=>{refreshed++;return "renewed";};
  const list=async token=>{
    if(token==="old")throw Object.assign(Error("Expired"),{status:401});
    return {accounts:[],locations:[]};
  };
  const account={accessToken:"old",refreshToken:"stored"};
  assert.equal((await authorizedBusinessLocations(account,refresh,list)).token,"renewed");
  assert.equal((await authorizedBusinessLocations({...account,tokenExpiresAt:"2000-01-01"},refresh,list)).token,"renewed");
  await assert.rejects(authorizedBusinessLocations(account,refresh,async()=>{throw Object.assign(Error("Access denied"),{status:403});}),/Access denied/);
  assert.equal(refreshed,2);
});
import { analyticsSummary } from "../lib/analyticsSummary.mjs";
import { firebaseRateLimit } from "../lib/firebaseRateLimit.mjs";
import { firebaseSessionActive, firebaseIdentityRequest } from "../lib/firebaseIdentity.js";
import { parseLeadCsv } from "../lib/leadCsv.mjs";
import { leadRule, leadEvent } from "../lib/leadAutomation.mjs";

test("business profiles validate timezone and supply scoped prompts",()=>{
  assert.throws(()=>businessProfile({name:"Acme",timezone:"invalid"}));
  const profile=businessProfile({name:" Acme ",timezone:"Asia/Kolkata"});
  assert.equal(profile.name,"Acme");
  assert.deepEqual(localDayAndHour(profile.timezone,new Date("2026-12-18T04:30:00Z")),{day:"2026-12-18",hour:10});
  assert.match(agentPrompt("campaign",profile,"Plan"),/Acme/);
  assert.throws(()=>agentPrompt("unknown",profile,""));
  assert.throws(()=>businessProfile({name:"Acme",primaryColor:"red"}));
  assert.throws(()=>businessProfile({name:"Acme",productList:[{name:"Item",imageUrl:"http://example.com"}]}));
  assert.equal(businessProfile({name:"Acme",primaryColor:"#123abc",productList:[{name:"Item"}]}).productList[0].name,"Item");
});
test("grounded research returns provider sources and rejects failed requests",async()=>{
  const result=await runMarketingAgent({agent:"market",profile:{name:"Acme"},grounded:true,env:{GEMINI_API_KEY:"test"},
    fetcher:async(_url,options)=>{
      assert.ok(JSON.parse(options.body).tools[0].google_search);
      return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'{"summary":"Research","items":[{"title":"Opportunity"}]}'}]},
        groundingMetadata:{groundingChunks:[{web:{uri:"https://example.com/report",title:"Report"}},{web:{uri:"http://invalid"}}]}}]})};
    }});
  assert.equal(result.sources.length,1);
  await assert.rejects(runMarketingAgent({agent:"market",env:{}}),/not configured/);
});
test("Google Business enumerates account and location pages and rejects invalid endpoints",async()=>{
  const result=await businessLocations("test",async(root,path)=>{
    if(root==="accounts") return {accounts:[{name:"accounts/123"}]};
    return path.includes("pageToken") ? {locations:[{name:"locations/2"}]} :
      {locations:[{name:"locations/1"}],nextPageToken:"next"};
  });
  assert.equal(result.locations.length,2);
  await assert.rejects(businessRequest("info","/../secret","test"),/Invalid/);
});
test("analytics does not invent unavailable metrics and leads validate",()=>{
  const summary=analyticsSummary([{_id:"1",platform:"facebook"}],[{status:"Published"}],[]);
  assert.equal(summary.stats.totalReach,"Unavailable");
  assert.equal(summary.stats.totalFollowers,"Unavailable");
  assert.throws(()=>makeLead({name:"A",email:"bad"},"u"));
  assert.equal(makeLead({name:"A",email:"A@example.com"},"u").email,"a@example.com");
});
test("Firebase rate buckets are atomic and password sessions cannot bypass linked identity",async()=>{
  let count=0;
  const db={collection:()=>({findOneAndUpdate:async()=>({count:++count})})};
  assert.equal(await firebaseRateLimit(db,"ip",1),true);
  assert.equal(await firebaseRateLimit(db,"ip",1),false);
  assert.equal(await firebaseSessionActive({authProvider:"password"},{firebaseUid:"uid"}),false);
  assert.equal(await firebaseSessionActive({authProvider:"firebase"},{}),false);
  assert.equal(await firebaseSessionActive({authProvider:"password"},{}),true);
});
test("Firebase REST requests do not expose credentials in error messages",async()=>{
  const previous=process.env.FIREBASE_WEB_API_KEY;
  process.env.FIREBASE_WEB_API_KEY="test";
  try {
    await assert.rejects(firebaseIdentityRequest("signInWithPassword",{password:"secret"},async()=>({
      ok:false,json:async()=>({error:{message:"secret"}})
    })),error=>!error.message.includes("secret"));
  } finally {
    if(previous===undefined) delete process.env.FIREBASE_WEB_API_KEY;
    else process.env.FIREBASE_WEB_API_KEY=previous;
  }
});
test("CSV import handles quoted fields and rejects invalid input",()=>{
  assert.deepEqual(parseLeadCsv('name,email,phone\r\n"Acme, Inc",a@example.com,123'),[
    {name:"Acme, Inc",email:"a@example.com",phone:"123"}
  ]);
  assert.throws(()=>parseLeadCsv('name,email\n"unclosed,a@example.com'));
  assert.throws(()=>parseLeadCsv("name,other\nA,B"));
});
test("lead automation rejects invalid actions and records distinct events",()=>{
  assert.throws(()=>leadRule({name:"Bad",trigger:"created",action:"follow_up",hours:0}));
  const rule=leadRule({name:"Follow up",trigger:"created",action:"follow_up",hours:24,enabled:true});
  assert.equal(rule.hours,24);
  assert.notEqual(leadEvent("created","New","u").id,leadEvent("created","New","u").id);
});
