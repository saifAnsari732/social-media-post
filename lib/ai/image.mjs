// Accept bounded inline images only. Remote URLs are never fetched.
export const MAX_AI_IMAGE_BYTES = 3 * 1024 * 1024;
export function parseAIImage(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > Math.ceil(MAX_AI_IMAGE_BYTES / 3) * 4 + 40)
    throw new Error("Image exceeds the 3 MB limit.");
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new Error("Use a JPEG, PNG or WebP image.");
  const bytes = Buffer.from(match[2], "base64");
  const mime = match[1];
  const valid = mime === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff :
    mime === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) :
    bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!valid || bytes.length > MAX_AI_IMAGE_BYTES || bytes.toString("base64") !== match[2]) throw new Error("Invalid image data.");
  return { mime, data: match[2], url: value };
}
