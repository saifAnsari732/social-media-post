import { NextResponse } from "next/server";
import imagekit from "@/lib/imagekit";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.CREATE });
    if (auth.error) return auth.error;

    if (!process.env.IMAGEKIT_PRIVATE_KEY || !(process.env.IMAGEKIT_PUBLIC_KEY || process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY)) {
      return NextResponse.json({ error: "ImageKit storage credentials are not configured." }, { status: 503 });
    }

    const authParams = imagekit.getAuthenticationParameters();
    return NextResponse.json({
      ...authParams,
      publicKey: process.env.IMAGEKIT_PUBLIC_KEY || process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY,
      urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT
    });
  } catch (error) {
    console.error("Error generating ImageKit auth parameters:", error?.message);
    return NextResponse.json(
      { error: "Failed to generate upload authentication parameters." },
      { status: 500 }
    );
  }
}
