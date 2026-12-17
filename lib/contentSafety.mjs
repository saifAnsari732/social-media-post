import { createHash } from "node:crypto";
import { specialistProfile } from "./contentSafetyProviders.mjs";
import { brandFingerprintInputs } from "./contentSafetyBrand.mjs";
import { instagramImageFix } from "./contentSafetyCrop.mjs";

export const MAX_SCAN_BYTES = 10 * 1024 * 1024;
export const digest = value => createHash("sha256").update(value).digest("hex");
export const scanModel = () => process.env.CONTENT_SAFETY_GEMINI_MODEL || "gemini-2.5-flash";
export const brandProjection = { _id:0, name:1, guidelines:1, identity:1, assets:1, specialistScanning:1 };

export function scanFingerprint({ title, description, tags, mediaFingerprint, brand, accountIds,mode = "quick" }) {
  const caption = [title, description, tags].map(value => String(value || "").trim());
  caption[2] = caption[2].split(",").map(tag => tag.trim().replace(/^#/, "")).filter(Boolean).join(",");
  return digest(JSON.stringify({
    version:9, model:scanModel(), caption, mediaFingerprint,mode,
    brand:brandFingerprintInputs(brand),
    specialist:mode === "full" && brand?.specialistScanning ? specialistProfile() : null,
    videoInspection:Boolean(process.env.CONTENT_SAFETY_FFPROBE_PATH),
    provenance:[Boolean(process.env.CONTENT_SAFETY_C2PA_OFFLINE_COMMAND),Boolean(process.env.CONTENT_SAFETY_C2PA_TRUST_PEM),
      process.env.CONTENT_SAFETY_C2PA_POLICY_VERSION || ""],
    accountIds:[...new Set(accountIds.map(String))].sort()
  }));
}

export function compatibilityChecks({ platforms,mime,fields,metadata }) {
  if (!platforms.length) return [{ label:"Platform compatibility",status:"Not applicable",evidence:"Select channels to check supported publishing requirements." }];
  return [...new Set(platforms)].map(platform=>{
    const label = `Platform compatibility · ${platform}`;
    const issues = [];
    const image = mime?.startsWith("image/");
    const video = mime === "video/mp4";
    const { width,height,duration,fps,codec,bytes } = metadata || {};
    const dimensionsKnown = Boolean(width && height);
    let incomplete = false;
    switch (platform) {
      case "youtube":
        if (!video) issues.push("This composer requires a video for YouTube.");
        if ([...fields.title].length > 100 || /[<>]/.test(fields.title)) issues.push("YouTube titles must fit 100 characters and exclude angle brackets.");
        if (Buffer.byteLength(fields.description) > 5000 || /[<>]/.test(fields.description))
          issues.push("YouTube descriptions must fit 5,000 UTF-8 bytes and exclude angle brackets.");
        break;
      case "instagram":
        if (!image && !video) issues.push("Instagram requires media.");
        if (image) {
          if (mime !== "image/jpeg") issues.push("Export the Instagram feed image as JPEG.");
          if (bytes > 8_000_000) issues.push("The Instagram image exceeds 8 MB.");
          if (dimensionsKnown && (width/height < 0.8 || width/height > 1.91)) issues.push("Crop the feed image to an aspect ratio between 4:5 and 1.91:1.");
          incomplete = !dimensionsKnown;
        }
        break;
      case "linkedin":
        if (!image && !video) return { label,status:"Not applicable",evidence:"No media selected for LinkedIn." };
        if (!image) return { label,status:"Unavailable",evidence:"LinkedIn video requirements are not checked here." };
        if (!["image/jpeg","image/png"].includes(mime)) issues.push("Use JPEG or PNG for the LinkedIn image in this scanner.");
        if (dimensionsKnown && width*height >= 36_152_320) issues.push("The LinkedIn image must have fewer than 36,152,320 pixels.");
        incomplete = !dimensionsKnown;
        break;
      default:
        return { label,status:"Unavailable",evidence:"No verified compatibility rules are configured for this destination." };
    }
    const imageFix = platform === "instagram" ? instagramImageFix(mime,metadata) : null;
    return issues.length
      ? { label,status:"Incompatible",risk:100,evidence:issues.join(" "),suggestion:"Correct the listed requirements and rescan.",...(imageFix ? { imageFix } : {}) }
      : incomplete ? { label,status:"Unavailable",evidence:"Some file properties required for these checks were unavailable." }
      : { label,status:"Verified selected checks",evidence:"The available file and text properties passed the rules checked here." };
  });
}

export function summarizeChecks(checks) {
  const relevant = checks.filter(check=>!["Not applicable","Not run"].includes(check.status));
  const scored = relevant.filter(check=>Number.isFinite(check.risk));
  const risks = scored.map(check=>check.risk);
  const highest = Math.max(0,...risks);
  const average = risks.length ? risks.reduce((sum,risk)=>sum+risk,0)/risks.length : 0;
  const score = risks.length ? Math.min(highest > 60 ? 39 : 100,100-Math.round(0.6*highest+0.4*average)) : null;
  return { score,coverage:{ completed:relevant.filter(check=>check.status !== "Unavailable").length,total:relevant.length },
    reviewRequired:relevant.some(check=>check.review || check.status === "Unavailable") || score === null || score < 90 };
}

export function publishingScanDecision({ quick,full,requireFull }) {
  for (const record of [full,quick]) {
    if (Number.isFinite(record?.report.score) && record.report.score < 40)
      return "Critical findings require correction and a new scan.";
    if (record?.review?.decision === "changes_requested")
      return "A reviewer requested changes. Update the post and scan again.";
  }
  if (requireFull && !full) return "Run a Full Scan for this version before publishing.";
  return publishDecision(full || quick);
}

export function approvedMediaUrl(value, endpoint) {
  try {
    const media = new URL(value);
    const root = new URL(endpoint);
    if (media.protocol === "https:" && media.origin === root.origin && !media.username && !media.password &&
        !media.search && !media.hash && media.pathname.startsWith(root.pathname.replace(/\/$/,"") + "/")) {
      return media;
    }
  } catch {}
  throw new Error("Select media from the configured ImageKit library.");
}

export async function readMedia(value) {
  const endpoint = process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT;
  const media = approvedMediaUrl(value,endpoint);
  const response = await fetch(media,{ redirect:"error",signal:AbortSignal.timeout(15000),cache:"no-store" });
  if (!response.ok || !response.body) throw new Error("Could not read the uploaded media.");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value,done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_SCAN_BYTES) {
        await reader.cancel();
        throw new Error("Uploaded media exceeds the 10 MB scan limit.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}

export function publishDecision(record) {
  if (!record) return "A current content safety scan is required.";
  if (Number.isFinite(record.report.score) && record.report.score < 40) return "Critical findings require correction and a new scan.";
  if (record.review?.decision === "changes_requested") return "A reviewer requested changes. Update the post and scan again.";
  if (record.report.reviewRequired && record.review?.decision !== "approved") return "An authorized reviewer must approve this scan.";
  return null;
}
