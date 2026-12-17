import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { exportOrganizationData } from "@/lib/security/tenant";
import { logSecurityEvent } from "@/lib/security/rateLimit";

export const dynamic = "force-dynamic";

export async function GET(req) {
  const auth = await requireAuth(req, { permission: PERMISSIONS.EXPORT });
  if (auth.error) return auth.error;

  try {
    const bundle = await exportOrganizationData(auth.organizationId, auth.userId);

    await logSecurityEvent({
      type: "TENANT_DATA_EXPORTED",
      severity: "INFO",
      userId: auth.userId,
      email: auth.user.email,
      organizationId: auth.organizationId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      message: `Authorized self-service data export completed for organization ${auth.organizationId}`,
      details: bundle.summary
    });

    return NextResponse.json({ success: true, export: bundle });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Export failed." }, { status: 500 });
  }
}
