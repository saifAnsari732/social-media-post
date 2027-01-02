"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, CreditCard, Plus, ReceiptText, RefreshCw, Search, Tag, TicketPercent, Wallet } from "lucide-react";
import { BILLING_PLANS } from "@/lib/billing/plans";
import { getCsrfToken } from "@/lib/user";

const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;
const initialForm = { code: "", type: "percentage", value: "", description: "", maxUses: "", minAmount: "", expiryDate: "", allowedPlans: ["growth"], allowedCycles: [] };

export default function BillingCenter({ mode, estimatedMrr = 0, onManagePlans }) {
  const [invoices, setInvoices] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(initialForm);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const paths = mode === "coupons" ? ["/api/admin/coupons"] : ["/api/admin/subscriptions", "/api/admin/coupons"];
      const data = await Promise.all(paths.map(async (path) => {
        const response = await fetch(path, { credentials: "include", cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Unable to load billing data.");
        return body;
      }));
      if (mode === "coupons") setCoupons(data[0].coupons || []);
      else { setInvoices(data[0].invoices || []); setCoupons(data[1].coupons || []); }
    } catch (cause) { setError(cause.message || "Unable to load billing data."); }
    finally { setLoading(false); }
  }, [mode]);

  useEffect(() => { void load(); }, [load]);

  const filteredInvoices = useMemo(() => invoices.filter((invoice) => [invoice.invoiceId, invoice.userName, invoice.userEmail, invoice.planName, invoice.paymentId].some((part) => String(part || "").toLowerCase().includes(query.toLowerCase()))), [invoices, query]);
  const filteredCoupons = useMemo(() => coupons.filter((coupon) => [coupon.code, coupon.description, ...(coupon.allowedPlans || [])].some((part) => String(part || "").toLowerCase().includes(query.toLowerCase()))), [coupons, query]);
  const paidInvoices = invoices.filter((invoice) => String(invoice.status).toUpperCase() === "PAID");
  const collected = paidInvoices.reduce((sum, invoice) => sum + Number(invoice.amountPaid || 0), 0);
  const discounts = paidInvoices.reduce((sum, invoice) => sum + Number(invoice.discountAmount || 0), 0);
  const activeCoupons = coupons.filter((coupon) => coupon.status === "active").length;

  const toggleArrayValue = (name, value) => setForm((previous) => ({ ...previous, [name]: previous[name].includes(value) ? previous[name].filter((item) => item !== value) : [...previous[name], value] }));

  const createCoupon = async (event) => {
    event.preventDefault();
    if (!form.allowedPlans.length) { setError("Select at least one eligible plan."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/coupons", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() }, body: JSON.stringify({ ...form, value: Number(form.value), maxUses: Number(form.maxUses || 0), minAmount: Number(form.minAmount || 0) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to create coupon.");
      setCoupons((previous) => [body.coupon, ...previous]);
      setNotice(`${body.coupon.code} is ready for eligible plans.`);
      setForm(initialForm); setShowForm(false);
    } catch (cause) { setError(cause.message || "Unable to create coupon."); }
    finally { setSaving(false); }
  };

  const toggleStatus = async (coupon) => {
    setSaving(true); setError(""); setNotice("");
    try {
      const status = coupon.status === "active" ? "inactive" : "active";
      const response = await fetch("/api/admin/coupons", { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() }, body: JSON.stringify({ couponId: coupon.couponId, updates: { status } }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to change coupon status.");
      setCoupons((previous) => previous.map((item) => item.couponId === coupon.couponId ? { ...item, status } : item));
      setNotice(`${coupon.code} ${status === "active" ? "activated" : "paused"}.`);
    } catch (cause) { setError(cause.message || "Unable to change coupon status."); }
    finally { setSaving(false); }
  };

  return <section className="admin-management-page admin-billing-page">
    <div className="admin-management-heading">
      <div><span className="admin-eyebrow">REVENUE OPERATIONS</span><h1>{mode === "coupons" ? "Coupons & offers" : "Billing & payments"}</h1><p>{mode === "coupons" ? "Create plan specific offers and control availability at checkout." : "Review settled payments, invoices and revenue across the platform."}</p></div>
      <div className="admin-billing-actions"><button className="admin-refresh" type="button" onClick={load} disabled={loading}><RefreshCw className="w-4 h-4" /> Refresh</button>{mode === "coupons" && <button className="admin-primary-button" type="button" onClick={() => setShowForm((open) => !open)}><Plus className="w-4 h-4" /> Create coupon</button>}</div>
    </div>
    {error && <div className="admin-fetch-error" role="alert">{error}<button type="button" onClick={() => setError("")}>Dismiss</button></div>}
    {notice && <div className="admin-billing-notice" role="status">{notice}</div>}
    <div className="admin-summary-grid">
      {(mode === "coupons" ? [
        ["Total coupons", coupons.length, Tag, "All offers"], ["Active", activeCoupons, TicketPercent, "Available at checkout"], ["Paused", coupons.length - activeCoupons, CreditCard, "Not redeemable"], ["Redemptions", coupons.reduce((sum, coupon) => sum + Number(coupon.usedCount || 0), 0), Wallet, "Completed payments"]
      ] : [
        ["Collected revenue", money(collected), Wallet, "Paid invoices"], ["Paid invoices", paidInvoices.length, ReceiptText, "Verified records"], ["Discounts given", money(discounts), ArrowDownRight, "Coupon savings"], ["Estimated MRR", money(estimatedMrr), ArrowUpRight, "Plan estimate only"]
      ]).map(([label, value, Icon, hint]) => <div className="admin-summary-card admin-billing-metric" key={label}><span className="admin-billing-metric-icon"><Icon className="w-5 h-5" /></span><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>)}
    </div>
    {mode === "billing" && <div className="admin-billing-banner"><div><strong>Revenue overview</strong><p>Collected revenue comes from paid invoice records. Estimated MRR is calculated from current plans and may differ from settled payments.</p></div><button type="button" onClick={onManagePlans}>Manage organization plans →</button></div>}
    {mode === "coupons" && showForm && <form className="admin-coupon-form" onSubmit={createCoupon}>
      <div className="admin-panel-heading"><h2><TicketPercent /> New plan offer</h2><span>Clients see discounts only on eligible plans.</span></div>
      <div className="admin-coupon-fields">
        <label>Coupon code<input required maxLength={32} pattern="[A-Z0-9_-]+" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })} placeholder="WELCOME25" /></label>
        <label>Discount type<select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}><option value="percentage">Percentage</option><option value="fixed">Fixed amount (₹)</option></select></label>
        <label>Discount value<input required type="number" min="1" max={form.type === "percentage" ? "100" : undefined} value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} placeholder={form.type === "percentage" ? "25" : "500"} /></label>
        <label>Expiry date<input type="datetime-local" value={form.expiryDate} onChange={(event) => setForm({ ...form, expiryDate: event.target.value })} /></label>
        <label>Maximum uses <small>0 = unlimited</small><input type="number" min="0" value={form.maxUses} onChange={(event) => setForm({ ...form, maxUses: event.target.value })} placeholder="0" /></label>
        <label>Minimum order amount <small>₹, optional</small><input type="number" min="0" value={form.minAmount} onChange={(event) => setForm({ ...form, minAmount: event.target.value })} placeholder="0" /></label>
        <label className="admin-coupon-full">Description<input maxLength={160} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Offer details shown to your team" /></label>
      </div>
      <fieldset><legend>Eligible plans</legend><div className="admin-coupon-choices">{BILLING_PLANS.map((plan) => <label key={plan.id}><input type="checkbox" checked={form.allowedPlans.includes(plan.id)} onChange={() => toggleArrayValue("allowedPlans", plan.id)} />{plan.name}</label>)}</div></fieldset>
      <fieldset><legend>Billing cycles <small>Leave empty for all cycles</small></legend><div className="admin-coupon-choices">{["monthly", "quarterly", "yearly"].map((cycle) => <label key={cycle}><input type="checkbox" checked={form.allowedCycles.includes(cycle)} onChange={() => toggleArrayValue("allowedCycles", cycle)} />{cycle}</label>)}</div></fieldset>
      <div className="admin-coupon-form-actions"><button type="button" className="admin-refresh" onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="admin-primary-button" disabled={saving}>{saving ? "Creating…" : "Create coupon"}</button></div>
    </form>}
    <div className="admin-billing-table-wrap"><div className="admin-directory-toolbar"><div className="admin-directory-title"><strong>{mode === "coupons" ? "Offer directory" : "Payment history"}</strong><span>{mode === "coupons" ? filteredCoupons.length : filteredInvoices.length} records</span></div><label className="admin-filter-search"><Search className="w-4 h-4" /><input aria-label={mode === "coupons" ? "Search coupons" : "Search payments"} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={mode === "coupons" ? "Search code or plan" : "Search invoice or customer"} /></label></div>
      <div className="admin-directory-surface"><table className="admin-directory-table admin-billing-table"><thead><tr>{(mode === "coupons" ? ["Code", "Discount", "Eligible plans", "Usage", "Expires", "Status", "Action"] : ["Invoice", "Customer", "Plan", "Amount", "Discount", "Date", "Status"]).map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>
        {loading ? <tr><td colSpan="7" className="admin-directory-empty">Loading records…</td></tr> : mode === "coupons" ? (filteredCoupons.length ? filteredCoupons.map((coupon) => <tr key={coupon.couponId || coupon.code}><td><strong className="admin-code">{coupon.code}</strong><small className="admin-cell-subtext">{coupon.description}</small></td><td><strong>{coupon.type === "percentage" ? `${coupon.value}%` : money(coupon.value)}</strong></td><td>{coupon.allowedPlans?.length ? coupon.allowedPlans.map((plan) => BILLING_PLANS.find((item) => item.id === plan)?.name || plan).join(", ") : "All plans"}<small className="admin-cell-subtext">{coupon.allowedCycles?.length ? coupon.allowedCycles.join(", ") : "All cycles"}</small></td><td>{coupon.usedCount || 0}{coupon.maxUses ? ` / ${coupon.maxUses}` : " / ∞"}</td><td>{coupon.expiryDate ? new Date(coupon.expiryDate).toLocaleDateString("en-IN") : "No expiry"}</td><td><span className={`admin-state-pill ${coupon.status === "active" ? "is-active" : "is-warning"}`}><i />{coupon.status === "active" ? "Active" : "Paused"}</span></td><td><button className="admin-row-inspect" type="button" onClick={() => toggleStatus(coupon)} disabled={saving}>{coupon.status === "active" ? "Pause" : "Activate"}</button></td></tr>) : <tr><td colSpan="7" className="admin-directory-empty">No coupons found. Create an offer for a plan above.</td></tr>) : (filteredInvoices.length ? filteredInvoices.map((invoice) => <tr key={invoice.invoiceId || invoice.paymentId}><td><strong className="admin-code">{invoice.invoiceId || "—"}</strong><small className="admin-cell-subtext">{invoice.paymentId || ""}</small></td><td><strong>{invoice.userName || "Customer"}</strong><small className="admin-cell-subtext">{invoice.userEmail || ""}</small></td><td>{invoice.planName || "—"}<small className="admin-cell-subtext">{invoice.billingCycle || "monthly"}</small></td><td><strong>{money(invoice.amountPaid)}</strong></td><td>{Number(invoice.discountAmount) ? `−${money(invoice.discountAmount)}` : "—"}<small className="admin-cell-subtext">{invoice.couponCode && invoice.couponCode !== "NONE" ? invoice.couponCode : ""}</small></td><td>{invoice.createdAt ? new Date(invoice.createdAt).toLocaleDateString("en-IN") : "—"}</td><td><span className={`admin-state-pill ${String(invoice.status).toUpperCase() === "PAID" ? "is-active" : "is-warning"}`}><i />{invoice.status || "Unknown"}</span></td></tr>) : <tr><td colSpan="7" className="admin-directory-empty">No payment records found.</td></tr>)}
      </tbody></table></div></div>
  </section>;
}
