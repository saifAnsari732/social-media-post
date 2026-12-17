import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { clearSessionCookies, requireAuth } from "@/lib/security/session";
import { ROLES, normalizeRole } from "@/lib/security/rbac";
import { verifyPassword } from "@/lib/security/password";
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

  const { password, confirmationPhrase } = await req.json();
  if (confirmationPhrase !== "DELETE MY ORGANIZATION") {
    return NextResponse.json(
      { error: 'Please provide confirmationPhrase: "DELETE MY ORGANIZATION" to confirm permanent deletion.' },
      { status: 400 }
    );
  }

  const client = await clientPromise;
  const db = client.db("postfly");
  const fullUser = await db.collection("users").findOne({ userId: auth.userId });
  const check = await verifyPassword(password, fullUser?.passwordHash);
  if (!check.valid) {
    return NextResponse.json({ error: "Password verification failed." }, { status: 401 });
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
