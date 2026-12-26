import { decryptSecret, encryptSecret, getEncryptionKeyStatus } from "./crypto.js";
import { rewrapSocialToken } from "../social/meta.mjs";

// Return field-level changes for compare-and-swap updates. Never log values.
export function rotationChanges(document, collection) {
  const active = getEncryptionKeyStatus().activeKeyId;
  const changes = [];
  function visit(value, path) {
    if (typeof value === "string" && value.startsWith("enc:")) {
      const parts = value.split(":");
      if (parts.length !== 5) throw new Error("Malformed encrypted field");
      const plain = decryptSecret(value); // authenticate even current-version values
      if (parts[1] !== active) changes.push({ path, before: value, after: encryptSecret(plain) });
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, path + "." + i));
    } else if (value && Object.getPrototypeOf(value) === Object.prototype) {
      for (const [name, item] of Object.entries(value)) {
        if (name.includes(".") || name.startsWith("$")) continue;
        visit(item, path ? path + "." + name : name);
      }
    }
  }
  for (const [name, value] of Object.entries(document)) {
    if (name === "_id" || name.includes(".") || name.startsWith("$")) continue;
    if (collection === "social_accounts" && name === "token" && typeof value === "string") {
      const rotated = rewrapSocialToken(value);
      if (rotated.changed) changes.push({ path: name, before: value, after: rotated.value });
    } else visit(value, name);
  }
  return changes;
}
