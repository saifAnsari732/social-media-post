import { execFile } from "node:child_process";
import { readFile,stat,unlink,writeFile } from "node:fs/promises";
import { isAbsolute,join } from "node:path";
import { promisify } from "node:util";
import { withScanMedia } from "./contentSafetyMedia.mjs";

const run = promisify(execFile);
const label = "Content Credentials";
const source = "C2PA";
const sourcePrefix = /^https?:\/\/cv\.iptc\.org\/newscodes\/digitalsourcetype\//;
const aiSources = new Set(["trainedAlgorithmicMedia","compositeWithTrainedAlgorithmicMedia"]);
const unavailable = evidence=>({ label,status:"Unavailable",evidence });

export function summarizeProvenance(report,{ trustConfigured = false } = {}) {
  const key = report?.active_manifest;
  const manifest = typeof key === "string" && Object.hasOwn(report.manifests || {},key) ? report.manifests[key] : null;
  if (!manifest) return unavailable("The verifier did not return an active credential.");
  const state = report.validation_state;
  if (state === "Invalid") return {
    label,source,status:"Credential failed validation",review:true,
    evidence:"The embedded Content Credentials failed verification.",
    suggestion:"Check the original file with the source or creator before publishing."
  };
  if (state !== "Valid" && state !== "Trusted")
    return unavailable("The verifier did not return a supported validation result.");
  if (state !== "Trusted" || !trustConfigured) return {
    label,source,status:"Signer trust unconfirmed",
    evidence:"The credential passed validation. The signer was not confirmed against a configured trust list."
  };
  const assertions = Array.isArray(manifest.assertions) ? manifest.assertions : [];
  const actions = assertions.filter(item=>["c2pa.actions","c2pa.actions.v2"].includes(item?.label))
    .flatMap(item=>Array.isArray(item.data?.actions) ? item.data.actions : []);
  const aiDeclared = actions.some(action=>typeof action?.digitalSourceType === "string" &&
    sourcePrefix.test(action.digitalSourceType) && aiSources.has(action.digitalSourceType.replace(sourcePrefix,"")));
  return {
    label,source,status:"Trusted credential",review:aiDeclared,
    evidence:aiDeclared ? "A trusted signer declared AI generation or generative editing in the credential."
      : "The embedded credential and its signer passed validation against the configured trust list.",
    ...(aiDeclared ? { suggestion:"Review the signed declaration and check any AI disclosure required for the destination." } : {})
  };
}

async function validationSettings(trustPath) {
  let trust = "";
  if (trustPath) {
    if (!isAbsolute(trustPath) || /^[\\/]{2}/.test(trustPath) || (await stat(trustPath)).size > 512*1024)
      throw new Error("Trust anchors must be a local PEM file.");
    const pem = await readFile(trustPath,"utf8");
    if (!/^(?:\s*-----BEGIN CERTIFICATE-----[\s\w+/=]+-----END CERTIFICATE-----\s*)+$/.test(pem))
      throw new Error("Trust anchors must contain only PEM certificates.");
    trust = `[[trust.anchors]]\ntrust_kind = "manifest"\ntrust_anchors = """\n${pem}\n"""\n`;
  }
  return [
    "[core]","allowed_network_hosts = []","allow_redirects = false","",
    "[verify]","verify_after_reading = true","verify_trust = true","remote_manifest_fetch = false","ocsp_fetch = false","",
    trust
  ].join("\n");
}

export async function checkContentCredentials(bytes,mime,{
  command = process.env.CONTENT_SAFETY_C2PA_OFFLINE_COMMAND,
  trustPath = process.env.CONTENT_SAFETY_C2PA_TRUST_PEM,execute = run
} = {}) {
  if (!bytes) return { label,status:"Not applicable" };
  if (!command) return { label,status:"Not run",evidence:"Content Credentials verification is not configured." };
  try {
    if (!isAbsolute(command) || /^[\\/]{2}/.test(command)) return unavailable("The offline verifier path is not configured correctly.");
    const settings = await validationSettings(trustPath);
    return await withScanMedia(bytes,mime,async (input,directory)=>{
      const config = join(directory,"verify.toml");
      await writeFile(config,settings,{ mode:0o600,flag:"wx" });
      try {
        const env = Object.fromEntries(["PATH","SystemRoot","WINDIR"].flatMap(key=>process.env[key] ? [[key,process.env[key]]] : []));
        const result = await execute(command,[input,"--settings",config],{
          cwd:directory,env,timeout:8000,maxBuffer:1024*1024,windowsHide:true
        });
        return summarizeProvenance(JSON.parse(result.stdout),{ trustConfigured:Boolean(trustPath) });
      } catch (error) {
        const diagnostic = String(error?.stderr || "").trim();
        if (/^(?:Error:\s*)?(?:No claim found|JumbfNotFound)$/i.test(diagnostic)) return {
          label,source,status:"No embedded credential found",evidence:"The verifier found no embedded Content Credentials. The origin remains unknown."
        };
        return unavailable("The offline verifier could not complete the check.");
      } finally {
        await unlink(config).catch(()=>{});
      }
    });
  } catch {
    return unavailable("The offline verifier or trust list could not be loaded.");
  }
}
