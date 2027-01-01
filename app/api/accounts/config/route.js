import { googleChannelClient } from "@/lib/providerConfig.mjs";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

const credentials = {
  facebook: ["META_APP_ID", "META_APP_SECRET"],
  instagram: ["META_APP_ID", "META_APP_SECRET"],
  threads: ["THREADS_APP_ID|META_APP_ID", "THREADS_APP_SECRET|META_APP_SECRET"],
  youtube: ["YOUTUBE_CLIENT_ID|GOOGLE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET|GOOGLE_CLIENT_SECRET"],
  twitter: ["TWITTER_CLIENT_ID", "TWITTER_CLIENT_SECRET"],
  linkedin: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
  pinterest: ["PINTEREST_CLIENT_ID", "PINTEREST_CLIENT_SECRET"],
  gmb: ["GOOGLE_CLIENT_ID|YOUTUBE_CLIENT_ID", "GOOGLE_CLIENT_SECRET|YOUTUBE_CLIENT_SECRET"]
};

function hasAny(group) {
  return group.split("|").some(name => Boolean(process.env[name]));
}

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
  if (auth.error) return auth.error;
  const status = Object.fromEntries(Object.entries(credentials).map(([platform, groups]) => {
    const missing = groups.filter(group => !hasAny(group)).map(group => group.split("|")[0]);
    if (["youtube", "gmb"].includes(platform) && !googleChannelClient(platform).clientSecret && !missing.length) missing.push("Matching OAuth client secret");
    return [platform, { ready: missing.length === 0, missing }];
  }));
  return NextResponse.json({ status }, { headers: { "Cache-Control": "private, no-store" } });
}
