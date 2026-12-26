"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload
} from "lucide-react";
import toast from "react-hot-toast";
import { GmbConfirmModal, GmbEmptyState, GmbSkeleton, GmbStatusBadge } from "./GmbStatusBadge";

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

export function GmbVerificationPanel({ locations = [], selectedLocationId, onSelectLocation, officialManageUrl, onRefresh }) {
  const [loading, setLoading] = useState(false);
  const [statusData, setStatusData] = useState(null);
  const [options, setOptions] = useState([]);
  const [selectedVerifName, setSelectedVerifName] = useState("");
  const [pin, setPin] = useState("");
  const [confirmState, setConfirmState] = useState(null);

  const location = locations.find((l) => l.locationId === selectedLocationId) || locations[0] || null;

  async function loadStatus(locId) {
    if (!locId) return;
    setLoading(true);
    try {
      const [stRes, optRes] = await Promise.all([
        fetch("/api/gmb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "get_verification_status", locationId: locId })
        }),
        fetch("/api/gmb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "fetch_verification_options", locationId: locId })
        })
      ]);
      const st = await stRes.json();
      const opt = await optRes.json();
      if (stRes.ok) {
        setStatusData(st);
        const pending = (st.verifications || []).find((v) => v.state === "PENDING");
        if (pending?.name) setSelectedVerifName(pending.name);
      } else {
        toast.error(st.error || "Could not load verification status.");
      }
      if (optRes.ok) setOptions(opt.options || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (location?.locationId) {
      setStatusData({
        derivedStatus: {
          code: location.status,
          label: location.statusLabel,
          verified: location.verified,
          recovery: location.statusRecovery
        },
        voiceOfMerchantState: location.voiceOfMerchantState,
        verifications: location.verifications || []
      });
    }
  }, [location?.locationId]);

  if (!locations.length) {
    return (
      <GmbEmptyState
        icon={ShieldCheck}
        title="No Business Locations to Verify"
        description="Connect a Google Business account and sync your locations, or create a new Business Profile first."
        secondaryHref={officialManageUrl}
        secondaryLabel="Open Google Business Profile"
      />
    );
  }

  async function executeStart(opt) {
    setLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_verification",
          locationId: location.locationId,
          method: opt.verificationMethod,
          phoneNumber: opt.phoneData?.phoneNumber,
          emailAddress: opt.emailData?.userName ? `${opt.emailData.userName}@${opt.emailData.domainName}` : undefined,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start verification.");
      toast.success("Verification started via Google Verifications API.");
      if (data.verification?.name) setSelectedVerifName(data.verification.name);
      await loadStatus(location.locationId);
      onRefresh?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
      setConfirmState(null);
    }
  }

  async function handleCompletePin() {
    if (!selectedVerifName || !pin.trim()) {
      toast.error("Select a pending verification and enter the PIN received from Google.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete_verification",
          locationId: location.locationId,
          verificationName: selectedVerifName,
          pin: pin.trim(),
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification PIN rejected by Google.");
      toast.success("PIN submitted. Verification status refreshed from Google.");
      setPin("");
      await loadStatus(location.locationId);
      onRefresh?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1">
          <label className="block text-xs font-semibold text-slate-600 mb-1">Select Location</label>
          <select
            value={location?.locationId || ""}
            onChange={(e) => onSelectLocation?.(e.target.value)}
            className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
          >
            {locations.map((l) => (
              <option key={l.locationId} value={l.locationId}>
                {l.title} ({l.statusLabel || l.status})
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadStatus(location.locationId)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Check Live Google Status
          </button>
          <a
            href={officialManageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50"
          >
            Google Portal
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {statusData?.derivedStatus && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">{location.title}</h3>
              <p className="text-xs font-mono text-slate-500">{location.locationId}</p>
            </div>
            <GmbStatusBadge status={statusData.derivedStatus.code} label={statusData.derivedStatus.label} />
          </div>
          {statusData.derivedStatus.recovery && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {statusData.derivedStatus.recovery}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Voice of Merchant</span>
              <p className="font-semibold text-slate-900 mt-0.5">
                {statusData.voiceOfMerchantState?.hasVoiceOfMerchant === true
                  ? "Confirmed by Google"
                  : statusData.voiceOfMerchantState?.hasVoiceOfMerchant === false
                    ? "Not yet verified"
                    : "Not checked live yet"}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Business Authority</span>
              <p className="font-semibold text-slate-900 mt-0.5">
                {statusData.voiceOfMerchantState?.hasBusinessAuthority === true ? "Authorized" : "Pending / Unknown"}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-500">Active Verifications</span>
              <p className="font-semibold text-slate-900 mt-0.5">{(statusData.verifications || []).length}</p>
            </div>
          </div>
        </div>
      )}

      {/* Verification options */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Available Google Verification Methods</h3>
        {options.length === 0 ? (
          <p className="text-xs text-slate-600">
            Click &ldquo;Check Live Google Status&rdquo; to fetch eligible API verification options from Google. If Google requires video or document verification, use the Google Portal button above.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {options.map((opt, idx) => (
              <div key={idx} className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-slate-900">{opt.verificationMethod}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {opt.phoneData?.phoneNumber || opt.emailData?.domainName || opt.addressData?.businessName || "Provided by Google"}
                  </p>
                </div>
                {opt.apiSupported ? (
                  <button
                    type="button"
                    onClick={() => setConfirmState(opt)}
                    className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Start
                  </button>
                ) : (
                  <a
                    href={officialManageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                  >
                    Manual on Google
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* PIN completion */}
      {(statusData?.verifications || []).some((v) => v.state === "PENDING") && (
        <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Complete Pending Verification with Real Google PIN</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={selectedVerifName}
              onChange={(e) => setSelectedVerifName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            >
              {(statusData.verifications || [])
                .filter((v) => v.state === "PENDING")
                .map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.method} ({v.createTime?.slice(0, 10) || "Pending"})
                  </option>
                ))}
            </select>
            <input
              type="text"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter real Google PIN"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <button
              type="button"
              onClick={handleCompletePin}
              disabled={loading || !pin.trim()}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              Submit PIN to Google
            </button>
          </div>
        </div>
      )}

      <GmbConfirmModal
        open={Boolean(confirmState)}
        title="Initiate Google Verification"
        description={`Start ${confirmState?.verificationMethod} verification for "${location?.title}"? Google will deliver a verification code via this channel.`}
        confirmLabel="Start Verification"
        busy={loading}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => executeStart(confirmState)}
      />
    </div>
  );
}

export function GmbProfileEditorPanel({ locations = [], selectedLocationId, onSelectLocation, onUpdated }) {
  const location = locations.find((l) => l.locationId === selectedLocationId) || locations[0] || null;
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [profileMeta, setProfileMeta] = useState(null);
  const [mediaItems, setMediaItems] = useState([]);
  const [newMediaUrl, setNewMediaUrl] = useState("");
  const [newMediaCategory, setNewMediaCategory] = useState("ADDITIONAL");
  const [diffModal, setDiffModal] = useState(null);

  const [form, setForm] = useState({
    title: "",
    storeCode: "",
    description: "",
    primaryPhone: "",
    websiteUri: "",
    streetAddress: "",
    locality: "",
    administrativeArea: "",
    postalCode: "",
    regionCode: "US",
    openStatus: "OPEN"
  });

  useEffect(() => {
    if (!location) return;
    setForm({
      title: location.title || "",
      storeCode: location.storeCode || "",
      description: location.description || "",
      primaryPhone: location.primaryPhone || location.phone || "",
      websiteUri: location.websiteUri || location.website || "",
      streetAddress: location.storefrontAddress?.addressLines?.[0] || "",
      locality: location.storefrontAddress?.locality || location.city || "",
      administrativeArea: location.storefrontAddress?.administrativeArea || "",
      postalCode: location.storefrontAddress?.postalCode || "",
      regionCode: location.storefrontAddress?.regionCode || "US",
      openStatus: location.openInfo?.status || "OPEN"
    });
  }, [location?.locationId]);

  async function loadFullProfile(live = true) {
    if (!location?.locationId) return;
    setLoading(true);
    try {
      const [profRes, mediaRes] = await Promise.all([
        fetch("/api/gmb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "get_business_profile", locationId: location.locationId, live })
        }),
        fetch("/api/gmb", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "list_media", locationId: location.locationId })
        })
      ]);
      const prof = await profRes.json();
      if (profRes.ok) setProfileMeta(prof);
      if (mediaRes.ok) {
        const mData = await mediaRes.json();
        setMediaItems(mData.mediaItems || []);
      }
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    if (location?.locationId) loadFullProfile(false);
  }, [location?.locationId]);

  if (!locations.length) {
    return (
      <GmbEmptyState
        icon={Save}
        title="No Business Locations Available to Edit"
        description="Connect and sync a Google Business Profile location first to manage business details, hours, attributes, and media."
      />
    );
  }

  function computePatchAndMask() {
    const patch = {};
    const mask = [];
    const changes = [];

    if (form.title.trim() !== (location.title || "")) {
      patch.title = form.title.trim();
      mask.push("title");
      changes.push({ field: "Business Name", before: location.title || "—", after: form.title.trim() });
    }
    if (form.storeCode.trim() !== (location.storeCode || "")) {
      patch.storeCode = form.storeCode.trim();
      mask.push("storeCode");
      changes.push({ field: "Store Code", before: location.storeCode || "—", after: form.storeCode.trim() });
    }
    if (form.description.trim() !== (location.description || "")) {
      patch.profile = { description: form.description.trim() };
      mask.push("profile.description");
      changes.push({ field: "Description", before: location.description || "—", after: form.description.trim() });
    }
    if (form.primaryPhone.trim() !== (location.primaryPhone || location.phone || "")) {
      patch.phoneNumbers = { primaryPhone: form.primaryPhone.trim() };
      mask.push("phoneNumbers");
      changes.push({ field: "Primary Phone", before: location.primaryPhone || location.phone || "—", after: form.primaryPhone.trim() });
    }
    if (form.websiteUri.trim() !== (location.websiteUri || location.website || "")) {
      patch.websiteUri = form.websiteUri.trim();
      mask.push("websiteUri");
      changes.push({ field: "Website URL", before: location.websiteUri || location.website || "—", after: form.websiteUri.trim() });
    }
    const prevAddr = location.storefrontAddress || {};
    if (
      form.streetAddress.trim() !== (prevAddr.addressLines?.[0] || "") ||
      form.locality.trim() !== (prevAddr.locality || "") ||
      form.administrativeArea.trim() !== (prevAddr.administrativeArea || "") ||
      form.postalCode.trim() !== (prevAddr.postalCode || "")
    ) {
      patch.storefrontAddress = {
        regionCode: form.regionCode.trim().toUpperCase() || "US",
        languageCode: "en",
        addressLines: form.streetAddress.trim() ? [form.streetAddress.trim()] : [],
        locality: form.locality.trim(),
        administrativeArea: form.administrativeArea.trim(),
        postalCode: form.postalCode.trim()
      };
      mask.push("storefrontAddress");
      changes.push({
        field: "Storefront Address",
        before: location.formattedAddress || location.address || "—",
        after: [form.streetAddress, form.locality, form.administrativeArea, form.postalCode, form.regionCode].filter(Boolean).join(", ")
      });
    }
    if (form.openStatus !== (location.openInfo?.status || "OPEN")) {
      patch.openInfo = { status: form.openStatus };
      mask.push("openInfo");
      changes.push({ field: "Open Status", before: location.openInfo?.status || "OPEN", after: form.openStatus });
    }

    return { patch, mask, changes };
  }

  function handleRequestSave() {
    const { patch, mask, changes } = computePatchAndMask();
    if (!mask.length) {
      toast("No changes detected to submit.");
      return;
    }
    if (form.description.length > 750) {
      toast.error("Business description cannot exceed 750 characters.");
      return;
    }
    setDiffModal({ patch, mask, changes });
  }

  async function confirmSave() {
    if (!diffModal) return;
    setSaving(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_business_profile",
          locationId: location.locationId,
          patch: diffModal.patch,
          updateMask: diffModal.mask,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update profile.");
      toast.success(
        data.hasPendingEdits
          ? "Profile updated! Google marked changes as pending review."
          : "Profile updated and verified with Google."
      );
      setDiffModal(null);
      onUpdated?.();
      await loadFullProfile(true);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadMedia() {
    if (!newMediaUrl.trim()) {
      toast.error("Provide a public HTTPS image or video URL.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upload_media",
          locationId: location.locationId,
          sourceUrl: newMediaUrl.trim(),
          category: newMediaCategory,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Media upload failed.");
      toast.success("Media uploaded to Google Business Profile.");
      setNewMediaUrl("");
      await loadFullProfile(true);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMedia(mediaName) {
    setSaving(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_media",
          locationId: location.locationId,
          mediaName,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Media delete failed.");
      toast.success("Media item removed from Google Business Profile.");
      setMediaItems((prev) => prev.filter((m) => m.name !== mediaName));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1">
          <label className="block text-xs font-semibold text-slate-600 mb-1">Editing Business Location</label>
          <select
            value={location.locationId}
            onChange={(e) => onSelectLocation?.(e.target.value)}
            className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
          >
            {locations.map((l) => (
              <option key={l.locationId} value={l.locationId}>
                {l.title} {l.city ? `— ${l.city}` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <GmbStatusBadge status={location.status} label={location.statusLabel} />
          <button
            type="button"
            onClick={() => loadFullProfile(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Fetch Live Google State
          </button>
        </div>
      </div>

      {/* Pending Google updates / conflicts banner */}
      {(location.hasPendingEdits || profileMeta?.googleUpdated?.diffMask) && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-semibold">Google Pending Edits / Suggested Updates Detected</p>
            <p className="mt-0.5">
              {profileMeta?.googleUpdated?.diffMask
                ? `Google suggested updates on fields: ${profileMeta.googleUpdated.diffMask}. Review carefully before overwriting.`
                : "Recent edits are currently pending Google moderation review."}
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <GmbSkeleton rows={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Core Profile Form */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Core Profile Details</h3>
                <p className="text-xs text-slate-500">Uses strict Google updateMask so unchanged fields are never overwritten.</p>
              </div>
              <button
                type="button"
                onClick={handleRequestSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                Review & Save Changes
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Store Code</label>
                <input
                  type="text"
                  value={form.storeCode}
                  onChange={(e) => setForm({ ...form, storeCode: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Business Description</label>
                  <span className={`text-xs ${form.description.length > 750 ? "text-red-600 font-semibold" : "text-slate-500"}`}>
                    {form.description.length}/750
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Phone</label>
                <input
                  type="tel"
                  value={form.primaryPhone}
                  onChange={(e) => setForm({ ...form, primaryPhone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Website URL</label>
                <input
                  type="url"
                  value={form.websiteUri}
                  onChange={(e) => setForm({ ...form, websiteUri: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Street Address</label>
                <input
                  type="text"
                  value={form.streetAddress}
                  onChange={(e) => setForm({ ...form, streetAddress: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={form.locality}
                  onChange={(e) => setForm({ ...form, locality: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">State / Postal / Country</label>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={form.administrativeArea}
                    onChange={(e) => setForm({ ...form, administrativeArea: e.target.value })}
                    placeholder="State"
                    className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                  <input
                    type="text"
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    placeholder="ZIP"
                    className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                  <input
                    type="text"
                    maxLength={2}
                    value={form.regionCode}
                    onChange={(e) => setForm({ ...form, regionCode: e.target.value.toUpperCase() })}
                    placeholder="US"
                    className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Open Status</label>
                <select
                  value={form.openStatus}
                  onChange={(e) => setForm({ ...form, openStatus: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="OPEN">Open</option>
                  <option value="CLOSED_TEMPORARILY">Temporarily Closed</option>
                  <option value="CLOSED_PERMANENTLY">Permanently Closed</option>
                </select>
              </div>
            </div>
          </div>

          {/* Right sidebar: Completeness + Hours + Media */}
          <div className="space-y-4">
            {profileMeta?.completeness && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">Profile Completeness</h3>
                  <span className="text-sm font-bold text-blue-700">{profileMeta.completeness.score}/100</span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-700 rounded-full transition-all"
                    style={{ width: `${profileMeta.completeness.score}%` }}
                  />
                </div>
                <ul className="space-y-1.5 text-xs">
                  {profileMeta.completeness.checks.map((c) => (
                    <li key={c.key} className="flex items-center gap-2 text-slate-700">
                      <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${c.passed ? "text-emerald-600" : "text-slate-300"}`} />
                      <span>{c.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-blue-700" />
                Regular Hours ({(location.regularHours?.periods || location.regularHours || []).length} periods)
              </h3>
              <div className="space-y-1 text-xs text-slate-600">
                {DAYS.map((day) => {
                  const periods = (location.regularHours?.periods || location.regularHours || []).filter((p) => p.openDay === day);
                  return (
                    <div key={day} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
                      <span className="font-medium text-slate-800">{day.slice(0, 3)}</span>
                      <span>
                        {periods.length
                          ? periods
                              .map(
                                (p) =>
                                  `${String(p.openTime?.hours ?? 0).padStart(2, "0")}:${String(p.openTime?.minutes ?? 0).padStart(2, "0")}–${String(p.closeTime?.hours ?? 0).padStart(2, "0")}:${String(p.closeTime?.minutes ?? 0).padStart(2, "0")}`
                              )
                              .join(", ")
                          : "Closed / Not set"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-blue-700" />
                Business Photos & Media ({mediaItems.length})
              </h3>
              <div className="space-y-2">
                <input
                  type="url"
                  value={newMediaUrl}
                  onChange={(e) => setNewMediaUrl(e.target.value)}
                  placeholder="https://cdn.example.com/storefront.jpg"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={newMediaCategory}
                    onChange={(e) => setNewMediaCategory(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  >
                    <option value="ADDITIONAL">General</option>
                    <option value="EXTERIOR">Exterior</option>
                    <option value="INTERIOR">Interior</option>
                    <option value="PRODUCT">Product</option>
                    <option value="TEAM">Team</option>
                    <option value="LOGO">Logo</option>
                    <option value="COVER">Cover</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleUploadMedia}
                    disabled={saving || !newMediaUrl.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              </div>
              {mediaItems.length > 0 && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {mediaItems.slice(0, 9).map((m) => (
                    <div key={m.name} className="relative group rounded-lg overflow-hidden border border-slate-200 aspect-square bg-slate-100">
                      {m.googleUrl || m.thumbnailUrl ? (
                        <img src={m.thumbnailUrl || m.googleUrl} alt={m.description || "Business media"} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">Media</div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteMedia(m.name)}
                        aria-label="Delete media"
                        className="absolute top-1 right-1 p-1 rounded bg-red-600/90 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <GmbConfirmModal
        open={Boolean(diffModal)}
        title="Confirm Business Profile Updates"
        description={`Review the exact before/after changes to be sent to Google Business Information API with updateMask: ${diffModal?.mask?.join(", ")}`}
        details={
          diffModal?.changes
            ?.map((c) => `${c.field}\n  Before: ${c.before}\n  After:  ${c.after}`)
            .join("\n\n") || ""
        }
        confirmLabel="Approve & Update on Google"
        busy={saving}
        onCancel={() => setDiffModal(null)}
        onConfirm={confirmSave}
      />
    </div>
  );
}
