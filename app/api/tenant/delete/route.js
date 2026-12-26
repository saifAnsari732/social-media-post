import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { clearSessionCookies, requireAuth } from "@/lib/security/session";
import { ROLES, normalizeRole } from "@/lib/security/rbac";
import { verifyPassword } from "@/lib/security/password";
import { verifyFirebaseIdToken } from "@/lib/firebaseIdentity";
import { deleteOrganizationData } from "@/lib/security/tenant";

export async function POST(req) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  // Only Organization Owner or Super Admin can delete organization data
  if (normalizeRole(auth.orgRole) !== ROLES.ORG_OWNER && auth.role !== ROLES.SUPER_ADMIN) {
    return NextResponse.json(
      { error: "Forbidden: Only the Organization Owner can initiate organization data deletion." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const { password, firebaseIdToken, confirmationPhrase } = body;
  if (confirmationPhrase !== "DELETE MY ORGANIZATION") {
    return NextResponse.json(
      { error: 'Please provide confirmationPhrase: "DELETE MY ORGANIZATION" to confirm permanent deletion.' },
      { status: 400 }
    );
  }

  const client = await clientPromise;
  const db = client.db("postfly");
  const fullUser = await db.collection("users").findOne({ userId: auth.userId });
  if (!fullUser) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  let verified = false;
  if (firebaseIdToken && fullUser.firebaseUid) {
    try {
      const claims = await verifyFirebaseIdToken(String(firebaseIdToken));
      const authTimeMs = Number(claims.auth_time || 0) * 1000;
      const isFresh = authTimeMs > 0 && Date.now() - authTimeMs <= 5 * 60 * 1000;
      if (
        claims.uid === fullUser.firebaseUid &&
        String(claims.email || "").toLowerCase() === String(fullUser.email || "").toLowerCase() &&
        isFresh
      ) {
        verified = true;
      } else if (!isFresh) {
        return NextResponse.json(
          { error: "Please re-authenticate with Firebase before deleting your organization (recent sign-in required)." },
          { status: 401 }
        );
      }
    } catch {
      return NextResponse.json({ error: "Firebase re-authentication failed." }, { status: 401 });
    }
  } else if (fullUser.passwordHash && password) {
    const check = await verifyPassword(password, fullUser.passwordHash);
    verified = Boolean(check.valid);
  } else if (fullUser.firebaseUid && !password) {
    return NextResponse.json(
      { error: "Firebase re-authentication (fresh firebaseIdToken) is required to delete this organization." },
      { status: 401 }
    );
  }

  if (!verified) {
    return NextResponse.json({ error: "Authentication verification failed." }, { status: 401 });
  }

  const result = await deleteOrganizationData(auth.organizationId, {
    actorUserId: auth.userId,
    reason: "Customer-initiated verified self-service deletion"
  });

  const res = NextResponse.json({
    success: true,
    message: "Organization data permanently deleted.",
    result
  });
  clearSessionCookies(res);
  return res;
}
