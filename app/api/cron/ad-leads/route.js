import crypto from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { runLeadSync } from "@/lib/adLeadSync";
import { getWorkspaceBillingUser } from "@/lib/security/session";
import { workspaceAccess } from "@/lib/billing/accessPolicy.mjs";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  const supplied = req.headers.get("authorization") || "";
  const expected = secret ? `Bearer ${secret}` : "";
  if (!expected || Buffer.byteLength(expected) !== Buffer.byteLength(supplied) ||
      !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  const db = (await clientPromise).db("postfly");
  const schedules = db.collection("ad_lead_schedules");
  const deadline = Date.now() + 240000;
  let completed = 0;
  let failed = 0;
  async function worker() {
    while (Date.now() < deadline) {
      const now = new Date();
      const lease = crypto.randomUUID();
      const job = await schedules.findOneAndUpdate({
        enabled: true, nextRunAt: { $lte: now },
        $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }]
      }, { $set: { lease, leaseUntil: new Date(Date.now() + 360000) } }, {
        sort: { nextRunAt: 1 }, returnDocument: "after"
      });
      if (!job) return;
      let result;
      try {
        const [membership, user, organization] = await Promise.all([
          db.collection("organization_memberships").findOne({
            organizationId: job.organizationId, userId: job.userId, status: /^active$/i
          }),
          db.collection("users").findOne({ userId: job.userId }),
          db.collection("organizations").findOne({ organizationId: job.organizationId })
        ]);
        if (!membership || !user || !organization || /^suspended$/i.test(organization.status || "") ||
            /^(suspended|disabled|deleted)$/i.test(user.status || "") ||
            !await hasPermission({ user, orgRole: membership.role, organizationId: job.organizationId }, PERMISSIONS.MANAGE_INTEGRATIONS)) {
          throw new Error("Schedule owner no longer has access.");
        }
        const owner = await getWorkspaceBillingUser({ user, organization, userId: job.userId, organizationId: job.organizationId });
        if (!workspaceAccess(owner).allowed) throw new Error("Workspace subscription expired.");
        const imported = await runLeadSync(db, job);
        result = { success: true, imported };
        completed++;
      } catch {
        result = { success: false, message: "Sync failed. Check billing, permissions and provider access." };
        failed++;
      }
      await schedules.updateOne({ _id: job._id, lease }, {
        $set: { lastRunAt: new Date(), lastResult: result, nextRunAt: new Date(Date.now() + 86400000) },
        $unset: { lease: "", leaseUntil: "" }
      });
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return Response.json({ completed, failed });
}
