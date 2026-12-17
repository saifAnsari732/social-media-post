import { createHash } from "node:crypto";
import { inspectMedia,scanMediaType } from "./contentSafetyMedia.mjs";

export const BRAND_ASSET_BYTES = 512 * 1024;
export const BRAND_ASSET_SLOTS = {
  logo:"Approved logo",
  product:"Product or packaging reference",
  visual:"Visual style reference"
};
const assetSlotNames = Object.keys(BRAND_ASSET_SLOTS);

export function parseBrandIdentity(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Enter valid brand identity settings.");
  const identity = {};
  for (const [field,maxLength] of [["typography",200],["voice",300],["restrictedClaims",1200]]) {
    if (value[field] !== undefined && (typeof value[field] !== "string" || value[field].length > maxLength))
      throw new Error(`Enter up to ${maxLength} characters for ${field === "restrictedClaims" ? "restricted claims" : field}.`);
    identity[field] = value[field]?.trim() || "";
  }
  const colors = value.colors ?? [];
  if (!Array.isArray(colors) || colors.length > 8 || colors.some(color=>typeof color !== "string" || !/^#[a-f\d]{6}$/i.test(color)))
    throw new Error("Enter up to eight brand colors in #RRGGBB format.");
  identity.colors = [...new Set(colors.map(color=>color.toUpperCase()))];
  return identity;
}

export async function createBrandAsset(slot,file) {
  if (!assetSlotNames.includes(slot)) throw new Error("Choose a reference image type.");
  if (!file?.size || file.size > BRAND_ASSET_BYTES || typeof file.arrayBuffer !== "function")
    throw new Error("Choose a reference image up to 512 KB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeType = scanMediaType(bytes);
  if (!mimeType?.startsWith("image/")) throw new Error("Use a JPEG, PNG, or WebP reference image.");
  const dimensions = await inspectMedia(bytes,mimeType);
  if (!dimensions?.width || !dimensions?.height || dimensions.width*dimensions.height > 16_000_000)
    throw new Error("The reference needs readable dimensions and a maximum of 16 megapixels.");
  return {
    sha256:createHash("sha256").update(bytes).digest("hex"),mimeType,data:bytes.toString("base64"),
    name:String(file.name || BRAND_ASSET_SLOTS[slot]).slice(0,150),uploadedAt:new Date()
  };
}

export function publicBrandAssets(assets = {}) {
  return Object.fromEntries(assetSlotNames.flatMap(slot=>{
    const asset = assets[slot];
    return asset ? [[slot,{ name:asset.name,uploadedAt:asset.uploadedAt }]] : [];
  }));
}

export function brandFingerprintInputs(brand) {
  if (!brand) return null;
  const identity = brand.identity || {};
  return [
    brand.name || "",brand.guidelines || "",identity.colors || [],identity.typography || "",identity.voice || "",identity.restrictedClaims || "",
    assetSlotNames.map(slot=>brand.assets?.[slot]?.sha256 || null)
  ];
}

export function brandReferenceParts(assets = {}) {
  return assetSlotNames.flatMap(slot=>{
    const asset = assets[slot];
    if (!asset?.data || !["image/png","image/jpeg","image/webp"].includes(asset.mimeType)) return [];
    const bytes = Buffer.from(asset.data,"base64");
    if (!bytes.length || bytes.length > BRAND_ASSET_BYTES || createHash("sha256").update(bytes).digest("hex") !== asset.sha256) return [];
    return [{ text:`Approved reference only: ${BRAND_ASSET_SLOTS[slot]}` },{ inlineData:{ mimeType:asset.mimeType,data:asset.data } }];
  });
}
