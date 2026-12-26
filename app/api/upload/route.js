import { NextResponse } from "next/server";
import imagekit, { formatImageKitUrl } from "@/lib/imagekit";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
const ALLOWED_VIDEO_MIME = new Set(["video/mp4", "video/quicktime", "video/webm", "video/x-msvideo", "video/x-m4v", "video/x-matroska", "video/3gpp"]);
const ALLOWED_EXT = /\.(jpe?g|png|webp|gif|mp4|mov|webm|avi|m4v|mkv|3gp)$/i;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB safety ceiling

function hasAllowedMediaSignature(buf) {
  if (!buf || buf.length < 12) return false;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return true;
  // GIF
  const header6 = buf.subarray(0, 6).toString("ascii");
  if (header6 === "GIF87a" || header6 === "GIF89a") return true;
  // WebP / AVI (RIFF)
  const riff = buf.subarray(0, 4).toString("ascii");
  const riffType = buf.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && (riffType === "WEBP" || riffType === "AVI ")) return true;
  // MP4 / MOV / M4V / 3GP (ISO BMFF ftyp box)
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") return true;
  // WebM / MKV (EBML)
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return true;
  return false;
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;

    const contentType = req.headers.get("content-type") || "";

    let fileBuffer = null;
    let fileName = `upload_${Date.now()}.png`;
    let mimeType = "image/png";
    let isVideo = false;

    if (contentType.includes("application/json")) {
      const body = await req.json();
      if (!body.base64 && !body.file) {
        return NextResponse.json({ error: "No base64 file provided" }, { status: 400 });
      }
      const rawBase64 = body.base64 || body.file;
      fileName = String(body.fileName || fileName);

      if (typeof rawBase64 !== "string") {
        return NextResponse.json({ error: "Invalid file payload" }, { status: 400 });
      }
      if (rawBase64.startsWith("data:")) {
        const matches = rawBase64.match(/^data:([^;]+);base64,(.+)$/);
        if (!matches) return NextResponse.json({ error: "Malformed data URI" }, { status: 400 });
        mimeType = matches[1].toLowerCase();
        fileBuffer = Buffer.from(matches[2], "base64");
      } else {
        fileBuffer = Buffer.from(rawBase64, "base64");
      }
    } else {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!file || typeof file !== "object" || file.size === 0) {
        return NextResponse.json({ error: "No valid file uploaded" }, { status: 400 });
      }

      fileName = String(file.name || fileName);
      mimeType = String(file.type || mimeType).toLowerCase();
      const arrayBuf = await file.arrayBuffer();
      fileBuffer = Buffer.from(arrayBuf);
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return NextResponse.json({ error: "Uploaded file is empty" }, { status: 400 });
    }
    if (fileBuffer.length > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "Uploaded file exceeds the 100 MB limit." }, { status: 413 });
    }

    // Reject SVG, HTML, JS, and spoofed payloads by verifying both extension/MIME and magic bytes.
    if ((!ALLOWED_IMAGE_MIME.has(mimeType) && !ALLOWED_VIDEO_MIME.has(mimeType)) || !ALLOWED_EXT.test(fileName) || !hasAllowedMediaSignature(fileBuffer)) {
      return NextResponse.json({ error: "Unsupported or invalid file type. Upload JPEG, PNG, WebP, GIF, MP4, MOV, or WebM." }, { status: 415 });
    }

    isVideo = ALLOWED_VIDEO_MIME.has(mimeType) || Boolean(fileName.match(/\.(mp4|mov|webm|avi|m4v|mkv|3gp)$/i));
    const folderPath = isVideo ? "/social_posts/videos" : "/social_posts/images";

    const uploadResponse = await new Promise((resolve, reject) => {
      imagekit.upload(
        {
          file: fileBuffer,
          fileName: fileName.replace(/[^a-zA-Z0-9_.-]/g, "_"),
          folder: folderPath,
          useUniqueFileName: true,
          tags: [isVideo ? "video" : "image", "social_media_agent"]
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
    });

    const finalMediaType = isVideo ? "video" : "image";
    const finalUrl = formatImageKitUrl(uploadResponse.url, isVideo);

    return NextResponse.json({
      success: true,
      url: finalUrl,
      fileId: uploadResponse.fileId,
      name: uploadResponse.name,
      mediaType: finalMediaType,
      size: uploadResponse.size,
      height: uploadResponse.height,
      width: uploadResponse.width,
      thumbnailUrl: uploadResponse.thumbnailUrl ? formatImageKitUrl(uploadResponse.thumbnailUrl, false) : finalUrl
    });
  } catch (error) {
    console.error("ImageKit upload error:", error?.message);
    return NextResponse.json({ error: "Failed to upload file to media storage." }, { status: 500 });
  }
}
