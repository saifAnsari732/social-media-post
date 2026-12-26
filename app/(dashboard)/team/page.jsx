"use client";

import { useEffect, useRef, useState } from "react";
import { Building2, Mail, Plus, RefreshCw, ShieldCheck, Users, CheckCircle2, AlertCircle } from "lucide-react";
import { ListSkeleton } from "@/components/ui/Skeletons";

const ROLES = ["org_admin", "manager", "editor", "viewer"];

async function call(action, body) {
  const res = await fetch(
    "/api/workspace-team/" + action,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body)
        }
      : { cache: "no-store", credentials: "include" }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export default function TeamPage() {
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [workspaces, setWorkspaces] = useState([]);
  const [current, setCurrent] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const creationId = useRef(null);

  async function load() {
    setLoading(true);
    try {
      const w = await call("workspaces");
      setWorkspaces(w.items || []);
      setCurrent(w.current || "");
      try {
        const m = await call("members");
        setMembers(m.members || []);
        setInvites(m.invites || []);
      } catch {
        setMembers([]);
        setInvites([]);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((e) => {
      setIsError(true);
      setMessage(e.message);
    });
  }, []);

  async function invite(e) {
    e.preventDefault();
    setSubmitting(true);
    setMessage("");
    setIsError(false);
    try {
      await call("invite", { email, role });
      setEmail("");
      setMessage("Invitation sent successfully.");
      await load();
    } catch (err) {
      setIsError(true);
      setMessage(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function change(id) {
    setMessage("");
    setIsError(false);
    try {
      await call("switch", { organizationId: id });
      window.location.assign("/dashboard");
    } catch (err) {
      setIsError(true);
      setMessage(err.message);
    }
  }

  async function createWorkspace(e) {
    e.preventDefault();
    if (submitting || !workspaceName.trim()) return;
    setSubmitting(true); setMessage(""); setIsError(false);
    creationId.current ||= crypto.randomUUID();
    try {
      const result = await call("create-workspace", { name: workspaceName.trim(), requestId: creationId.current });
      creationId.current = null;
      setWorkspaceName("");
      setMessage("Workspace created. Select it above to switch.");
      await load();
    } catch (err) { setIsError(true); setMessage(err.message); }
    finally { setSubmitting(false); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 font-sans pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Team &amp; Workspaces
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5">
              Switch company workspaces, invite team members, and manage role-based permissions.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => load()}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-[13px] font-semibold text-white shadow-2xs transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Team
        </button>
      </section>

      {message && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-[13px] font-medium ${
            isError
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {isError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{message}</span>
        </div>
      )}

      {/* Workspace Switcher */}
      <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#17172E]">Current Workspace</h2>
            <p className="text-xs text-[#667085]">Switch active organization context cleanly.</p>
          </div>
        </div>
        <select
          aria-label="Current workspace"
          value={current}
          onChange={(e) => change(e.target.value)}
          className="rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3.5 py-2.5 text-[13px] font-semibold text-[#17172E] min-w-[230px] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
        >
          {workspaces.map((w) => (
            <option key={w.organizationId} value={w.organizationId}>
              {w.name}
            </option>
          ))}
        </select>
      </section>

      <form onSubmit={createWorkspace} className="pf-panel flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[180px] text-sm font-semibold text-slate-800">
          New workspace name
          <input className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
            value={workspaceName} maxLength={100} required onChange={e => setWorkspaceName(e.target.value)} />
        </label>
        <button type="submit" className="pf-button pf-primary" disabled={submitting || !workspaceName.trim()}>
          <Plus size={16}/> Create workspace
        </button>
      </form>
      {/* Invite Member Form */}
      <form
        onSubmit={invite}
        className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-4"
      >
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#1D4ED8]" />
          <h2 className="text-[15px] font-semibold text-[#17172E]">Invite Team Member</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label="Member email address" placeholder="colleague@company.com"
              className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3.5 py-2.5 text-[13px] text-[#17172E] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3.5 py-2.5 text-[13px] font-medium text-[#17172E] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2.5 text-[13px] font-semibold text-white transition-all cursor-pointer disabled:opacity-60"
            >
              {submitting ? "Sending..." : "Send invitation"}
            </button>
          </div>
        </div>
      </form>

      {/* Members & Invitations */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1F2F8] pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-[15px] font-semibold text-[#17172E]">Members</h2>
            </div>
            <span className="text-xs font-medium text-[#667085]">{members.length} total</span>
          </div>

          {loading ? (
            <ListSkeleton rows={3} compact />
          ) : members.length === 0 ? (
            <p className="text-xs text-[#667085] py-4">
              Member management requires workspace permission.
            </p>
          ) : (
            <div className="space-y-2.5">
              {members.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#17172E] truncate">
                      {m.user?.name || "Member"}
                    </p>
                    <p className="text-[11px] text-[#667085] truncate">{m.user?.email}</p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#DCE4F0] text-[11px] font-semibold shrink-0">
                    {m.role}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#E9EAF3] bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1F2F8] pb-3">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#1D4ED8]" />
              <h2 className="text-[15px] font-semibold text-[#17172E]">Pending Invitations</h2>
            </div>
            <span className="text-xs font-medium text-[#667085]">{invites.length} pending</span>
          </div>

          {loading ? (
            <ListSkeleton rows={2} compact />
          ) : invites.length === 0 ? (
            <p className="text-xs text-[#667085] py-4">No pending invitations.</p>
          ) : (
            <div className="space-y-2.5">
              {invites.map((i, n) => (
                <div
                  key={n}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E9EAF3] bg-[#F7F8FC] px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#17172E] truncate">{i.email}</p>
                    <p className="text-[11px] text-[#667085]">
                      Expires {new Date(i.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold shrink-0">
                    {i.role}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
