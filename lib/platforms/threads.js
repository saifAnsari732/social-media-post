// Threads Graph API - Text, Image, and Video publishing
// Docs: https://developers.facebook.com/docs/threads

export async function postToThreads({ threadsUserId, accessToken, text, mediaUrl, isVideo }) {
  let mediaType = "TEXT";
  if (mediaUrl) {
    mediaType = isVideo ? "VIDEO" : "IMAGE";
  }

  // Threads API strictly enforces a maximum text length of 500 characters.
  let cleanText = (text || "").trim();
  if (cleanText.length > 500) {
    cleanText = cleanText.slice(0, 497) + "...";
  }

  const payload = {
    media_type: mediaType,
    text: cleanText,
    access_token: accessToken
  };

  if (mediaUrl) {
    if (isVideo) {
      payload.video_url = mediaUrl;
    } else {
      payload.image_url = mediaUrl;
    }
  }

  const createRes = await fetch(
    `https://graph.threads.net/v1.0/${threadsUserId || "me"}/threads`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }
  );
  const createData = await createRes.json();
  if (!createRes.ok) {
    if (createData?.error?.code === 190) {
      throw new Error("Threads token invalid or expired. Please reconnect your Threads profile on the Social Channels (/accounts) page.");
    }
    throw new Error(`Threads container creation failed: ${JSON.stringify(createData)}`);
  }

  const containerId = createData.id;

  if (mediaUrl) {
    let status = "IN_PROGRESS";
    let attempts = 0;
    while (status === "IN_PROGRESS" && attempts < 15) {
      await new Promise((r) => setTimeout(r, 3000));
      const statusRes = await fetch(
        `https://graph.threads.net/v1.0/${containerId}?fields=status`,
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15000) }
      );
      if (!statusRes.ok) {
        throw new Error(`Threads container status check failed (HTTP ${statusRes.status}).`);
      }
      const statusData = await statusRes.json().catch(() => ({}));
      if (!statusData.status) {
        throw new Error("Threads did not return a container processing status.");
      }
      status = statusData.status;
      if (status === "ERROR" || status === "EXPIRED") {
        throw new Error(`Threads media processing failed with status: ${status}`);
      }
      attempts++;
    }
    if (status === "IN_PROGRESS") {
      throw new Error("Threads media processing timed out before publish.");
    }
  }

  let publishRes;
  try {
    publishRes = await fetch(
      `https://graph.threads.net/v1.0/${threadsUserId || "me"}/threads_publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ creation_id: containerId, access_token: accessToken }),
        signal: AbortSignal.timeout(20000)
      }
    );
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      const uncertain = new Error("Threads publish outcome uncertain (request timed out). Check Threads before retrying.");
      uncertain.unconfirmed = true;
      throw uncertain;
    }
    throw err;
  }
  const publishData = await publishRes.json().catch(() => ({}));
  if (!publishRes.ok) {
    const err = new Error(`Threads publish failed: ${JSON.stringify(publishData)}`);
    if (publishRes.status >= 500) err.unconfirmed = true;
    throw err;
  }

  return { success: true, id: publishData.id };
}
