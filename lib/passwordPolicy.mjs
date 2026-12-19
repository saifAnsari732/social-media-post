export const ACCOUNT_PASSWORD_MIN_LENGTH = 6;
export const ACCOUNT_PASSWORD_MAX_LENGTH = 128;

export function accountPasswordError(password) {
  if (typeof password !== "string" || password.length < ACCOUNT_PASSWORD_MIN_LENGTH) {
    return "Password must be at least 6 characters long.";
  }
  if (password.length > ACCOUNT_PASSWORD_MAX_LENGTH) {
    return "Password must not exceed 128 characters.";
  }
  return "";
}
