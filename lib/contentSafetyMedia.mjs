import { execFile } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export function scanMediaType(bytes) {
  if (bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WAVE") return "audio/wav";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))) return "image/png";
  if (bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP") return "image/webp";
  if (bytes.toString("ascii",4,8) === "ftyp" && /^(isom|mp4[12]|avc1|M4V |iso[256])$/.test(bytes.toString("ascii",8,12))) return "video/mp4";
  return null;
}

function jpegMetadata(bytes) {
  const result = { exif:false };
  const frameMarkers = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (marker === 0xe1 && length >= 8 && bytes.toString("ascii",offset+2,offset+8) === "Exif\0\0") result.exif = true;
    if (frameMarkers.has(marker) && length >= 8) {
      result.height = bytes.readUInt16BE(offset+3);
      result.width = bytes.readUInt16BE(offset+5);
    }
    offset += length;
  }
  return result;
}

function pngMetadata(bytes) {
  const result = { exif:false };
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii",offset+4,offset+8);
    if (offset + size + 12 > bytes.length || type === "IEND") break;
    if (offset === 8 && type === "IHDR" && size === 13) {
      result.width = bytes.readUInt32BE(offset+8);
      result.height = bytes.readUInt32BE(offset+12);
    }
    if (type === "eXIf") result.exif = true;
    offset += size + 12;
  }
  return result;
}

function webpMetadata(bytes) {
  const result = { exif:false };
  const end = Math.min(bytes.length,bytes.readUInt32LE(4)+8);
  for (let offset = 12; offset + 8 <= end;) {
    const size = bytes.readUInt32LE(offset+4);
    const type = bytes.toString("ascii",offset,offset+4);
    const start = offset + 8;
    if (start + size > end) break;
    if (type === "EXIF") result.exif = true;
    if (type === "VP8X" && size >= 10) {
      result.width = 1 + bytes.readUIntLE(start+4,3);
      result.height = 1 + bytes.readUIntLE(start+7,3);
    } else if (type === "VP8 " && size >= 10 && bytes.readUIntBE(start+3,3) === 0x9d012a && !result.width) {
      result.width = bytes.readUInt16LE(start+6) & 0x3fff;
      result.height = bytes.readUInt16LE(start+8) & 0x3fff;
    } else if (type === "VP8L" && size >= 5 && bytes[start] === 0x2f && !result.width) {
      const bits = bytes.readUInt32LE(start+1);
      result.width = 1 + (bits & 0x3fff);
      result.height = 1 + ((bits >>> 14) & 0x3fff);
    }
    offset = start + size + (size % 2);
  }
  return result;
}

const scanExtensions = { "image/jpeg":"jpg","image/png":"png","image/webp":"webp","video/mp4":"mp4","audio/wav":"wav" };

export async function withScanMedia(bytes,mime,processMedia) {
  const extension = scanExtensions[mime];
  if (!extension) throw new Error("Unsupported scan format.");
  const directory = await mkdtemp(join(tmpdir(),"postflyr-scan-"));
  const input = join(directory,`source.${extension}`);
  try {
    await writeFile(input,bytes,{ mode:0o600,flag:"wx" });
    return await processMedia(input,directory);
  } finally {
    await unlink(input).catch(()=>{});
    await rmdir(directory).catch(()=>{});
  }
}

export const withScanVideo = (bytes,processVideo) => withScanMedia(bytes,"video/mp4",processVideo);

async function probeVideo(bytes,ffprobe) {
  try {
    const result = await withScanVideo(bytes,input=>run(ffprobe,[
      "-v","error","-protocol_whitelist","file","-max_alloc","67108864","-f","mov",
      "-enable_drefs","0","-use_absolute_path","0",
      "-show_entries","stream=codec_type,codec_name,width,height,avg_frame_rate:stream_side_data=rotation:format=duration","-of","json",input
    ],{ timeout:7000,maxBuffer:128*1024,windowsHide:true }));
    const data = JSON.parse(result.stdout);
    const stream = data.streams?.find(item=>item.codec_type === "video");
    if (!stream) return { videoMissing:true };
    const ratio = String(stream.avg_frame_rate || "").split("/").map(Number);
    const rotation = stream.side_data_list?.find(item=>Number.isFinite(item.rotation))?.rotation;
    const rotated = Math.abs(rotation || 0) % 180 === 90;
    return {
      width:rotated ? stream.height : stream.width,height:rotated ? stream.width : stream.height,
      codec:stream.codec_name,duration:Number(data.format?.duration),fps:ratio[0]/ratio[1],
      hasAudio:data.streams.some(item=>item.codec_type === "audio")
    };
  } catch { return {}; }
}

export async function inspectMedia(bytes,mime,ffprobe = process.env.CONTENT_SAFETY_FFPROBE_PATH) {
  if (!bytes) return null;
  const metadata = mime === "image/jpeg" ? jpegMetadata(bytes)
    : mime === "image/png" ? pngMetadata(bytes)
    : mime === "image/webp" ? webpMetadata(bytes)
    : mime === "audio/wav" ? { audio:true }
    : ffprobe ? await probeVideo(bytes,ffprobe) : {};
  for (const field of ["width","height","duration","fps"]) {
    if (!Number.isFinite(metadata[field]) || metadata[field] <= 0) delete metadata[field];
  }
  return { ...metadata,bytes:bytes.length };
}

export function fileEvidence(metadata,duplicate) {
  if (!metadata) return [];
  const { width,height,duration,fps,codec,bytes,videoMissing,exif } = metadata;
  const facts = [
    width && height ? `${width} × ${height} pixels, aspect ratio ${(width/height).toFixed(2)}:1` : "",
    duration ? `${duration.toFixed(2)} seconds` : "",
    fps ? `${fps.toFixed(2)} fps` : "",
    codec || "",
    `${bytes.toLocaleString("en-US")} bytes`
  ].filter(Boolean);
  const checks = [{
    label:"File properties",status:videoMissing ? "Incompatible" : metadata.audio || (width && height) ? "Verified file properties" : "Unavailable",
    evidence:videoMissing ? "No video stream was found in this MP4." : facts.join(" · "),
    ...(videoMissing ? { risk:100 } : {}),
    ...(width && height && Math.min(width,height) < 640 ? { suggestion:"Consider a higher-resolution export for feeds that display larger images." } : {})
  }];
  if (typeof exif === "boolean") checks.push({
    label:"EXIF metadata",status:"Verified metadata presence",
    evidence:exif ? "The file contains an EXIF block. EXIF data can be edited." : "No EXIF block was found. The source remains unknown."
  });
  checks.push({
    label:"Workspace duplicates",status:duplicate ? "Verified byte match" : "No prior match",
    evidence:duplicate ? "An earlier scan in this workspace used byte-identical media." : "No earlier scan in this workspace matched the exact bytes.",
    ...(duplicate ? { suggestion:"Confirm this reuse was intentional." } : {})
  });
  return checks;
}
