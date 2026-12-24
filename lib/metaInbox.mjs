const META_DM_ID = /^(?:meta_dm_(?:facebook|instagram)_|fb_dm_|ig_dm_)/i;

export function isMetaInboxConversation(conversation) {
  const platform = String(conversation?.platform || "").toLowerCase();
  if (platform !== "facebook" && platform !== "instagram") return false;
  if (conversation?.source === "whatsapp_coexistence" || conversation?.coexistence === true) return false;
  return Boolean(conversation?.metaThreadId || conversation?.syncedFromMeta || META_DM_ID.test(String(conversation?.externalId || "")));
}
