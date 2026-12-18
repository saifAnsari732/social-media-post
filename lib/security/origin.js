export function isTrustedAppOrigin(req) {
  const origin=req.headers.get("origin");
  const configured=process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL;
  try {
    const expected=new URL(configured || req.nextUrl.origin).origin;
    return Boolean(origin && origin===expected);
  } catch { return false; }
}
