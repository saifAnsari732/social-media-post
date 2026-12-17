export function isActiveSocialPlatform(platform) {
  return String(platform || "").trim().toLowerCase() !== "tiktok";
}

export function hasRetiredDestination(accounts, accountIds) {
  const selected = new Set(accountIds.map(String));
  return accounts.some(account=>selected.has(String(account._id)) && !isActiveSocialPlatform(account.platform));
}
