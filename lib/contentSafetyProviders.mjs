import { createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { withScanMedia } from "./contentSafetyMedia.mjs";

const unavailable = (label,evidence) => ({ label,status:"Unavailable",evidence });

async function providerJson(url, options, fetcher) {
  const response = await fetcher(url,{ ...options,redirect:"error",signal:AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error("Provider request failed");
  return response.json();
}

export function specialistProfile(env = process.env) {
  return [
    Boolean(env.CONTENT_SAFETY_SIGHTENGINE_USER && env.CONTENT_SAFETY_SIGHTENGINE_SECRET),
    Boolean(env.CONTENT_SAFETY_VISION_API_KEY),
    Boolean(env.CONTENT_SAFETY_ACR_HOST && env.CONTENT_SAFETY_ACR_ACCESS_KEY && env.CONTENT_SAFETY_ACR_SECRET && env.CONTENT_SAFETY_FFMPEG_PATH)
  ];
}

async function checkOrigin(bytes,mime,env,fetcher) {
  const label = "AI origin";
  if (!env.CONTENT_SAFETY_SIGHTENGINE_USER || !env.CONTENT_SAFETY_SIGHTENGINE_SECRET) return unavailable(label,"AI-origin detector is not configured.");
  const video = mime.startsWith("video/");
  const form = new FormData();
  form.set("media",new Blob([bytes],{ type:mime }),video ? "media.mp4" : "image");
  form.set("models","genai");
  form.set("api_user",env.CONTENT_SAFETY_SIGHTENGINE_USER);
  form.set("api_secret",env.CONTENT_SAFETY_SIGHTENGINE_SECRET);
  try {
    const result = await providerJson(`https://api.sightengine.com/1.0/${video ? "video/check-sync.json" : "check.json"}`,{ method:"POST",body:form },fetcher);
    const samples = video ? result.data?.frames?.map(frame=>frame.type?.ai_generated) : [result.type?.ai_generated];
    const scores = Array.isArray(samples) ? samples.filter(value=>Number.isFinite(value) && value >= 0 && value <= 1) : [];
    if (result.status !== "success" || !scores.length) return unavailable(label,"Sightengine returned no usable result.");
    const indicator = Math.round(100*Math.max(...scores));
    return {
      label,status:"AI estimate",source:"Sightengine",confidence:indicator,
      evidence:`${video ? `Highest indicator across ${scores.length} sampled frames` : "AI-generation indicator"}: ${indicator}/100.`,
      suggestion:indicator >= 50 ? "Review the original source and check whether the destination requires an AI disclosure." : undefined,
      review:indicator >= 50
    };
  } catch { return unavailable(label,"Sightengine did not complete this check."); }
}

function cleanLinks(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap(item => {
    try {
      const url = new URL(item.url);
      return ["http:","https:"].includes(url.protocol) && !url.username && !url.password ? [url.href.slice(0,2000)] : [];
    } catch { return []; }
  }))].slice(0,5);
}

async function checkImageReferences(bytes,env,fetcher,sampled) {
  const labels = ["Copyright similarity","Trademark matching"];
  if (!env.CONTENT_SAFETY_VISION_API_KEY) return labels.map(label=>unavailable(label,"Image matching is not configured."));
  try {
    const response = await providerJson("https://vision.googleapis.com/v1/images:annotate",{
      method:"POST",headers:{ "Content-Type":"application/json","x-goog-api-key":env.CONTENT_SAFETY_VISION_API_KEY },
      body:JSON.stringify({ requests:[{ image:{ content:bytes.toString("base64") },features:[
        { type:"WEB_DETECTION",maxResults:5 },{ type:"LOGO_DETECTION",maxResults:5 }
      ] }] })
    },fetcher);
    const result = response.responses?.[0];
    if (!result || result.error) throw new Error("Vision check incomplete");
    const matches = cleanLinks([...(result.webDetection?.fullMatchingImages || []),...(result.webDetection?.partialMatchingImages || [])]);
    const logos = (result.logoAnnotations || []).map(logo=>String(logo.description || "").trim().slice(0,100)).filter(Boolean).slice(0,5);
    const scope = sampled ? " in the sampled video frame" : " in the submitted image";
    return [
      result.webDetection ? {
        label:labels[0],status:matches.length ? "Possible match" : "No match returned",source:"Google Cloud Vision",links:matches,review:Boolean(matches.length),
        evidence:matches.length ? `${matches.length} indexed image match(es)${scope}.` : `No indexed exact or partial image matches were returned${scope}.`,
        suggestion:matches.length ? "Open the matched sources and verify your license or permission." : undefined
      } : unavailable(labels[0],"Google Cloud Vision returned no web detection result."),
      {
        label:labels[1],status:logos.length ? "Possible match" : "No match returned",source:"Google Cloud Vision",review:Boolean(logos.length),
        evidence:logos.length ? `Recognized marks${scope}: ${logos.join(", ")}.` : `No recognizable marks were returned${scope}.`,
        suggestion:logos.length ? "Check the brand context and permission for each recognized mark." : undefined
      }
    ];
  } catch { return labels.map(label=>unavailable(label,"Google Cloud Vision did not complete this check.")); }
}

async function extractVideoSample(bytes,path,outputArgs,mime = "video/mp4") {
  const format = mime === "audio/wav" ? ["-f","wav"] : ["-f","mov","-enable_drefs","0","-use_absolute_path","0"];
  return withScanMedia(bytes,mime,input=>new Promise((resolve,reject)=>{
      const child = spawn(path,[
        "-hide_banner","-loglevel","error","-nostdin","-protocol_whitelist","file,pipe","-max_alloc","67108864",
        "-threads","1",...format,"-i",input,...outputArgs,"pipe:1"
      ],{ shell:false,windowsHide:true,stdio:["ignore","pipe","ignore"],timeout:9000 });
      const chunks = [];
      let size = 0;
      child.stdout.on("data",chunk=>{
        size += chunk.length;
        if (size > 1_000_000) child.kill();
        else chunks.push(chunk);
      });
      child.on("error",reject);
      child.on("close",code=>{
        if (code !== 0 || !size || size > 1_000_000) reject(new Error("Media sample unavailable"));
        else resolve(Buffer.concat(chunks));
      });
  }));
}

async function checkAudio(bytes,env,fetcher,mime) {
  const label = "Audio fingerprinting";
  const host = env.CONTENT_SAFETY_ACR_HOST;
  if (!/^identify(?:-[a-z0-9]+)*\.acrcloud\.com$/i.test(host || "") ||
      !env.CONTENT_SAFETY_ACR_ACCESS_KEY || !env.CONTENT_SAFETY_ACR_SECRET || !env.CONTENT_SAFETY_FFMPEG_PATH)
    return unavailable(label,"Music recognition or audio extraction is not configured.");
  try {
    const sample = await extractVideoSample(bytes,env.CONTENT_SAFETY_FFMPEG_PATH,["-map","0:a:0","-t","12","-ac","1","-ar","16000","-f","wav"],mime);
    const timestamp = String(Math.floor(Date.now()/1000));
    const key = env.CONTENT_SAFETY_ACR_ACCESS_KEY;
    const path = "/v1/identify";
    const signature = createHmac("sha1",env.CONTENT_SAFETY_ACR_SECRET).update(["POST",path,key,"audio","1",timestamp].join("\n")).digest("base64");
    const form = new FormData();
    form.set("sample",new Blob([sample],{ type:"audio/wav" }),"sample.wav");
    for (const [field,value] of Object.entries({ access_key:key,data_type:"audio",signature_version:"1",timestamp,signature,sample_bytes:String(sample.length) })) form.set(field,value);
    const data = await providerJson(`https://${host}${path}`,{ method:"POST",body:form },fetcher);
    if (data.status?.code === 1001) return { label,status:"No match returned",source:"ACRCloud",evidence:"No track matched the opening 12-second audio sample." };
    const tracks = data.metadata?.music?.slice(0,3).map(track=>[track.title,track.artists?.map(artist=>artist.name).filter(Boolean).join(", "),track.external_ids?.isrc].filter(Boolean).join(" · ")).filter(Boolean);
    if (data.status?.code !== 0 || !tracks?.length) throw new Error("Recognition incomplete");
    return { label,status:"Possible match",source:"ACRCloud",review:true,evidence:tracks.join("; ").slice(0,700),
      suggestion:"Verify the music license for this upload and its intended use." };
  } catch { return unavailable(label,"Audio extraction or music recognition did not complete."); }
}

export async function specialistChecks({ bytes,mime,enabled,mode = "full",env = process.env,fetcher = fetch }) {
  const video = mime?.startsWith("video/");
  const labels = ["AI origin","Copyright similarity","Trademark matching","Audio fingerprinting"];
  if (!bytes) return labels.map(label=>({ label,status:"Not applicable" }));
  if (mime === "audio/wav") return [
    unavailable("AI origin","An audio AI-origin detector is not configured."),
    ...labels.slice(1,3).map(label=>({ label,status:"Not applicable" })),
    mode === "quick" ? { label:labels[3],status:"Not run",evidence:"Included in Full Scan." }
      : enabled ? await checkAudio(bytes,env,fetcher,mime) : unavailable(labels[3],"Specialist scanning is disabled.")
  ];
  if (mode === "quick") return labels.map(label=>({
    label,status:label === "Audio fingerprinting" && !video ? "Not applicable" : "Not run",
    evidence:label === "Audio fingerprinting" && !video ? undefined : "Included in Full Scan."
  }));
  if (!enabled) return labels.map(label=>label === "Audio fingerprinting" && !video
    ? { label,status:"Not applicable" } : unavailable(label,"Specialist scanning is disabled in workspace settings."));
  const [origin,references,audio] = await Promise.all([
    checkOrigin(bytes,mime,env,fetcher),
    (async ()=>{
      if (!video) return checkImageReferences(bytes,env,fetcher,false);
      if (!env.CONTENT_SAFETY_FFMPEG_PATH || !env.CONTENT_SAFETY_VISION_API_KEY)
        return ["Copyright similarity","Trademark matching"].map(label=>unavailable(label,"Video frame matching is not configured."));
      try {
        const frame = await extractVideoSample(bytes,env.CONTENT_SAFETY_FFMPEG_PATH,["-map","0:v:0","-frames:v","1","-vf","scale=640:-2","-f","image2pipe","-c:v","mjpeg"]);
        return checkImageReferences(frame,env,fetcher,true);
      } catch {
        return ["Copyright similarity","Trademark matching"].map(label=>unavailable(label,"A video frame could not be extracted."));
      }
    })(),
    video ? checkAudio(bytes,env,fetcher) : { label:"Audio fingerprinting",status:"Not applicable" }
  ]);
  return [origin,...references,audio];
}
