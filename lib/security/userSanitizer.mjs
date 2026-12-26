// User records can contain credentials even while MFA enrollment is pending.
const sensitive = /password|secret|token|backupcodes|credential|apikey|privatekey/i;
export function sanitizeUser(user) {
  if (!user || typeof user !== "object") return user;
  return Object.fromEntries(Object.entries(user).filter(([key]) => !sensitive.test(key.replace(/[_-]/g, ""))));
}

export function validateAdminUserUpdates(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid user updates.");
  const allowed = new Set(["role", "status", "plan", "planUpdatedAt", "trialStartDate"]);
  const entries = Object.entries(input);
  if (!entries.length || entries.some(([key]) => !allowed.has(key))) throw new Error("Unsupported user update.");
  for (const [key, value] of entries) {
    if (key === "role" && (typeof value !== "string" || !value.trim())) throw new Error("Invalid role.");
    if (key === "status" && !["Active", "Suspended", "Blocked"].includes(value)) throw new Error("Invalid status.");
    if (key === "plan" && (typeof value !== "string" || !value.trim() || value.length > 100)) throw new Error("Invalid plan.");
    if (["planUpdatedAt", "trialStartDate"].includes(key) &&
        !(typeof value === "string" && Number.isFinite(Date.parse(value)))) throw new Error("Invalid date.");
  }
  return Object.fromEntries(entries);
}
