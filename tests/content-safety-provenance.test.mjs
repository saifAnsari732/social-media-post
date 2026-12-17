import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp,readFile,rmdir,unlink,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32 } from "node:zlib";
import { checkContentCredentials,summarizeProvenance } from "../lib/contentSafetyProvenance.mjs";

const run = promisify(execFile);
const action = { digitalSourceType:"https://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia" };
const report = state=>({
  active_manifest:"active",validation_state:state,
  manifests:{ active:{ assertions:[{ label:"c2pa.actions.v2",data:{ actions:[action] } }] } }
});

test("only trusted credentials attribute a signed AI disclosure",()=>{
  assert.equal(summarizeProvenance(report("Valid"),{ trustConfigured:true }).status,"Signer trust unconfirmed");
  assert.equal(summarizeProvenance(report("Trusted")).status,"Signer trust unconfirmed");
  const trusted = summarizeProvenance(report("Trusted"),{ trustConfigured:true });
  assert.equal(trusted.status,"Trusted credential");
  assert.equal(trusted.review,true);
  assert.match(trusted.evidence,/declared AI/);
  assert.equal(summarizeProvenance(report("Invalid"),{ trustConfigured:true }).status,"Credential failed validation");
  assert.equal(summarizeProvenance(report("WellFormed"),{ trustConfigured:true }).status,"Unavailable");
});

test("missing embedded credentials and unreadable credentials remain distinct",async ()=>{
  const command = join(tmpdir(),"test-c2patool");
  const bytes = Buffer.from("test image");
  const absent = await checkContentCredentials(bytes,"image/jpeg",{ command,trustPath:null,execute:async (_command,[asset,flag,settings],options)=>{
    assert.equal(flag,"--settings");
    assert.equal((await readFile(asset)).toString(),"test image");
    const config = await readFile(settings,"utf8");
    assert.match(config,/allowed_network_hosts = \[\]/);
    assert.match(config,/remote_manifest_fetch = false/);
    assert.match(config,/ocsp_fetch = false/);
    assert.equal(options.env.GEMINI_API_KEY,undefined);
    throw Object.assign(new Error("exit"),{ stderr:"Error: No claim found\n" });
  } });
  assert.equal(absent.status,"No embedded credential found");
  const failed = await checkContentCredentials(bytes,"image/jpeg",{ command,trustPath:null,execute:async()=>({ stdout:"not JSON" }) });
  assert.equal(failed.status,"Unavailable");
});

const binary = process.env.TEST_C2PA;
test("official C2PA CLI distinguishes signed, unsigned, and modified PNGs",{ skip:!binary },async ()=>{
  const temp = await mkdtemp(join(tmpdir(),"postflyr-c2pa-test-"));
  const original = join(temp,"source.png");
  const manifest = join(temp,"manifest.json");
  const signed = join(temp,"signed.png");
  const trust = join(temp,"trust.pem");
  try {
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=","base64");
    await writeFile(original,bytes);
    await writeFile(manifest,JSON.stringify({ title:"Synthetic test fixture",claim_generator_info:[{ name:"Postflyr local test" }] }));
    await run(binary,[original,"-m",manifest,"-o",signed],{ cwd:temp,timeout:12000,windowsHide:true });
    const signedBytes = await readFile(signed);
    const signedReport = await checkContentCredentials(signedBytes,"image/png",{ command:binary,trustPath:null });
    const unsignedReport = await checkContentCredentials(bytes,"image/png",{ command:binary,trustPath:null });
    const contents = Buffer.from("tEXtComment\0Edited after signing","ascii");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(contents.length-4);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(contents));
    const changed = Buffer.concat([signedBytes.subarray(0,-12),length,contents,checksum,signedBytes.subarray(-12)]);
    const changedReport = await checkContentCredentials(changed,"image/png",{ command:binary,trustPath:null });
    const { stdout } = await run(binary,[signed,"--certs"],{ cwd:temp,timeout:8000,windowsHide:true });
    const certificates = [...stdout.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)];
    assert.ok(certificates.length > 1);
    await writeFile(trust,certificates.at(-1)[0]);
    const trusted = await checkContentCredentials(signedBytes,"image/png",{ command:binary,trustPath:trust });
    assert.equal(signedReport.status,"Signer trust unconfirmed",JSON.stringify(signedReport));
    assert.equal(unsignedReport.status,"No embedded credential found");
    assert.equal(changedReport.status,"Credential failed validation",JSON.stringify(changedReport));
    assert.equal(trusted.status,"Trusted credential",JSON.stringify(trusted));
  } finally {
    await Promise.all([original,manifest,signed,trust].map(path=>unlink(path).catch(()=>{})));
    await rmdir(temp).catch(()=>{});
  }
});
