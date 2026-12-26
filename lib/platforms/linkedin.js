const API = "https://api.linkedin.com/rest";

export function linkedInVersion() {
  const version = process.env.LINKEDIN_API_VERSION || "202611";
  if (!/^20\d{2}(0[1-9]|1[0-2])$/.test(version)) throw new Error("Invalid LinkedIn API version configuration.");
  return version;
}

export function linkedInHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    "LinkedIn-Version": linkedInVersion(),
    "X-Restli-Protocol-Version": "2.0.0"
  };
}

async function api(path, token, body) {
  const response = await fetch(API + path, {
    method: body ? "POST" : "GET", headers: linkedInHeaders(token),
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000), redirect: "error"
  });
  if (!response.ok) throw new Error(`LinkedIn API request failed (HTTP ${response.status}).`);
  return response.json().catch(() => ({}));
}

async function upload(url, bytes) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error("Invalid LinkedIn upload URL."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Invalid LinkedIn upload URL.");
  const response = await fetch(parsed.href, {
    method: "PUT", headers: { "Content-Type": "application/octet-stream" },
    body: bytes, signal: AbortSignal.timeout(120000), redirect: "error"
  });
  if (!response.ok) throw new Error(`LinkedIn media upload failed (HTTP ${response.status})`);
  return response.headers.get("etag");
}

async function uploadMedia(token, author, bytes, isVideo) {
  if (!isVideo) {
    const data = await api("/images?action=initializeUpload", token, { initializeUploadRequest: { owner: author } });
    if (!data.value?.image || !data.value?.uploadUrl) throw new Error("Incomplete LinkedIn image upload response.");
    await upload(data.value.uploadUrl, bytes);
    return data.value.image;
  }
  const data = await api("/videos?action=initializeUpload", token, {
    initializeUploadRequest: { owner: author, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false }
  });
  const value = data.value;
  if (!value?.video || !Array.isArray(value.uploadInstructions) || !value.uploadInstructions.length) throw new Error("Incomplete LinkedIn video upload response.");
  const parts = [];
  let next = 0;
  for (const part of value.uploadInstructions) {
    if (part.firstByte !== next || !Number.isInteger(part.lastByte) || part.lastByte < next || part.lastByte >= bytes.length) throw new Error("Invalid LinkedIn video upload range.");
    const etag = await upload(part.uploadUrl, bytes.subarray(next, part.lastByte + 1));
    if (!etag) throw new Error("LinkedIn video upload missing part identifier.");
    parts.push(etag.replace(/^"|"$/g, ""));
    next = part.lastByte + 1;
  }
  if (next !== bytes.length) throw new Error("Incomplete LinkedIn video upload range.");
  await api("/videos?action=finalizeUpload", token, {
    finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken || "", uploadedPartIds: parts }
  });
  return value.video;
}

export async function postToLinkedIn({ accessToken, personUrn, authorUrn, videoBuffer, title, description, isVideo }) {
  const author = authorUrn || personUrn;
  if (!accessToken || !/^urn:li:(person|organization):[A-Za-z0-9_-]+$/.test(author || "")) throw new Error("LinkedIn account credentials or author are missing.");
  const commentary = title && description ? `${title}\n\n${description}` : (description || title || "");
  const media = videoBuffer ? await uploadMedia(accessToken, author, videoBuffer, isVideo) : null;
  const body = {
    author, commentary, visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
    ...(media ? { content: { media: { id: media, ...(title ? { title } : {}) } } } : {})
  };
  let response;
  try {
    response = await fetch(API + "/posts", {
      method: "POST", headers: linkedInHeaders(accessToken), body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000), redirect: "error"
    });
  } catch {
    const err = new Error("LinkedIn publish outcome uncertain. Check LinkedIn before retrying.");
    err.unconfirmed = true;
    throw err;
  }
  if (!response.ok) {
    const err = new Error(`LinkedIn post failed (HTTP ${response.status}).`);
    if (response.status >= 500) err.unconfirmed = true;
    throw err;
  }
  const id = response.headers.get("x-restli-id");
  if (!id) {
    const err = new Error("LinkedIn did not return a post ID. Check LinkedIn before retrying.");
    err.unconfirmed = true;
    throw err;
  }
  return { success: true, id };
}
