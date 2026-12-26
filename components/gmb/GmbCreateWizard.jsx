"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  Search,
  ShieldCheck,
  Store
} from "lucide-react";
import toast from "react-hot-toast";
import { GmbStatusBadge } from "./GmbStatusBadge";

const WIZARD_STEPS = [
  { id: 1, title: "Eligibility" },
  { id: 2, title: "Duplicate Check" },
  { id: 3, title: "Business Info" },
  { id: 4, title: "Preview" },
  { id: 5, title: "Create" },
  { id: 6, title: "Verification" },
  { id: 7, title: "Status Tracking" }
];

const ELIGIBILITY_TYPES = [
  {
    id: "storefront",
    label: "Storefront Business",
    eligible: true,
    desc: "Customers visit your physical business address during stated business hours (retail, clinic, restaurant, office)."
  },
  {
    id: "service_area",
    label: "Service-Area Business",
    eligible: true,
    desc: "You travel directly to customers at their location (plumber, electrician, cleaning, delivery) without a public storefront."
  },
  {
    id: "hybrid",
    label: "Hybrid Business",
    eligible: true,
    desc: "You serve customers both at your physical address and across surrounding service areas."
  },
  {
    id: "online_only",
    label: "Online-Only / E-Commerce Brand",
    eligible: false,
    desc: "Not eligible under Google Business Profile guidelines (no in-person customer contact)."
  },
  {
    id: "rental_vacation_property",
    label: "Rental / Vacation Property or Virtual Office",
    eligible: false,
    desc: "Not eligible under Google Business Profile guidelines (P.O. boxes, virtual mailboxes, and properties you do not own/staff)."
  }
];

function createUuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `req_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export default function GmbCreateWizard({ accounts = [], officialSetupUrl, officialManageUrl, onCreated, onSwitchTab }) {
  const [step, setStep] = useState(1);
  const [selectedAccountDbId, setSelectedAccountDbId] = useState(accounts[0]?.id || "");
  const [selectedGoogleAccountId, setSelectedGoogleAccountId] = useState(
    accounts[0]?.googleBusinessAccounts?.[0]?.name || ""
  );
  const [businessType, setBusinessType] = useState("storefront");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchMatches, setSearchMatches] = useState([]);
  const [searchError, setSearchError] = useState("");

  const [form, setForm] = useState({
    title: "",
    primaryCategoryName: "",
    primaryCategoryDisplay: "",
    additionalCategories: "",
    description: "",
    streetAddress: "",
    locality: "",
    administrativeArea: "",
    postalCode: "",
    regionCode: "US",
    serviceAreas: "",
    primaryPhone: "",
    websiteUri: "",
    storeCode: "",
    languageCode: "en"
  });

  const [categorySearch, setCategorySearch] = useState("");
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);

  const [ownerAuthorized, setOwnerAuthorized] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [validating, setValidating] = useState(false);

  const [requestId, setRequestId] = useState(() => createUuid());
  const [creating, setCreating] = useState(false);
  const [createdLocation, setCreatedLocation] = useState(null);
  const [createError, setCreateError] = useState(null);

  const [verifOptions, setVerifOptions] = useState([]);
  const [verifLoading, setVerifLoading] = useState(false);
  const [activeVerification, setActiveVerification] = useState(null);
  const [pinInput, setPinInput] = useState("");
  const [derivedStatus, setDerivedStatus] = useState(null);

  const activeAccount = accounts.find((a) => a.id === selectedAccountDbId) || accounts[0] || null;
  const eligibilityOption = ELIGIBILITY_TYPES.find((t) => t.id === businessType);
  const isEligible = Boolean(eligibilityOption?.eligible);

  function buildProfilePayload() {
    return {
      title: form.title.trim(),
      businessType,
      languageCode: form.languageCode || "en",
      description: form.description.trim(),
      storeCode: form.storeCode.trim(),
      websiteUri: form.websiteUri.trim(),
      primaryPhone: form.primaryPhone.trim(),
      primaryCategory: form.primaryCategoryName
        ? { name: form.primaryCategoryName, displayName: form.primaryCategoryDisplay || form.primaryCategoryName }
        : form.primaryCategoryDisplay
          ? { displayName: form.primaryCategoryDisplay }
          : null,
      additionalCategories: form.additionalCategories
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((displayName) => ({ displayName })),
      storefrontAddress: {
        addressLines: form.streetAddress ? [form.streetAddress.trim()] : [],
        locality: form.locality.trim(),
        administrativeArea: form.administrativeArea.trim(),
        postalCode: form.postalCode.trim(),
        regionCode: form.regionCode.trim().toUpperCase() || "US"
      },
      serviceAreas: form.serviceAreas
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    };
  }

  async function handleSearchDuplicates() {
    if (!searchQuery.trim()) {
      toast.error("Enter a business name and city/address to check existing Google listings.");
      return;
    }
    setSearchLoading(true);
    setSearchError("");
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "search_existing_locations",
          accountDbId: activeAccount?.id,
          query: searchQuery.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not search existing Google listings.");
      setSearchMatches(data.matches || []);
      if (!(data.matches || []).length) {
        toast.success("No duplicate listings found for that query.");
      }
    } catch (err) {
      setSearchError(err.message);
    } finally {
      setSearchLoading(false);
    }
  }

  async function handleSearchCategories() {
    setCategoriesLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_categories",
          accountDbId: activeAccount?.id,
          regionCode: form.regionCode || "US",
          languageCode: form.languageCode || "en",
          filter: categorySearch.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load Google categories.");
      setCategories(data.categories || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCategoriesLoading(false);
    }
  }

  async function handleValidate(liveValidate = false) {
    setValidating(true);
    setValidationResult(null);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "validate_location_payload",
          accountDbId: activeAccount?.id,
          accountId: selectedGoogleAccountId || activeAccount?.googleBusinessAccounts?.[0]?.name,
          liveValidate,
          profile: buildProfilePayload()
        })
      });
      const data = await res.json();
      setValidationResult(data);
      if (data.valid) {
        toast.success(liveValidate ? "Google validateOnly preflight passed." : "Local eligibility & field validation passed.");
      } else {
        toast.error(data.errors?.[0] || data.error || "Validation found issues to fix.");
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setValidating(false);
    }
  }

  async function handleCreateLocation() {
    if (!ownerAuthorized) {
      toast.error("Confirm that you are the authorized business owner or manager before submitting.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_business_location",
          accountDbId: activeAccount?.id,
          accountId: selectedGoogleAccountId || activeAccount?.googleBusinessAccounts?.[0]?.name,
          ownerAuthorized: true,
          requestId,
          profile: buildProfilePayload()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError({
          message: data.error || "Could not create business location.",
          code: data.code || "error",
          officialSetupUrl: data.officialSetupUrl || officialSetupUrl
        });
        return;
      }
      setCreatedLocation(data.location);
      setDerivedStatus(data.derivedStatus || null);
      toast.success(data.deduplicated ? "Returned previously created location (duplicate prevented)." : "Google Business Profile created.");
      if (onCreated) onCreated(data.location);
      setStep(6);
      await loadVerificationOptions(data.location.locationId);
    } catch (err) {
      setCreateError({ message: err.message, code: "network_error", officialSetupUrl });
    } finally {
      setCreating(false);
    }
  }

  async function loadVerificationOptions(locId) {
    if (!locId) return;
    setVerifLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "fetch_verification_options",
          locationId: locId,
          languageCode: form.languageCode || "en"
        })
      });
      const data = await res.json();
      if (res.ok) setVerifOptions(data.options || []);
    } catch {}
    setVerifLoading(false);
  }

  async function handleStartVerification(option) {
    if (!createdLocation?.locationId) return;
    setVerifLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_verification",
          locationId: createdLocation.locationId,
          method: option.verificationMethod,
          languageCode: form.languageCode || "en",
          phoneNumber: option.phoneData?.phoneNumber,
          emailAddress: option.emailData?.userName ? `${option.emailData.userName}@${option.emailData.domainName}` : undefined,
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification could not start.");
      setActiveVerification(data.verification);
      toast.success("Verification initiated. Enter the PIN once received from Google.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setVerifLoading(false);
    }
  }

  async function handleCompletePin() {
    if (!createdLocation?.locationId || !activeVerification?.name || !pinInput.trim()) return;
    setVerifLoading(true);
    try {
      const res = await fetch("/api/gmb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete_verification",
          locationId: createdLocation.locationId,
          verificationName: activeVerification.name,
          pin: pinInput.trim(),
          approved: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "PIN verification failed.");
      setDerivedStatus(data.derivedStatus);
      toast.success("PIN submitted. Status updated from Google VoiceOfMerchantState.");
      setStep(7);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setVerifLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Stepper */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1">
          {WIZARD_STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-blue-700 text-white"
                    : done
                      ? "bg-blue-50 text-blue-700 border border-blue-200"
                      : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold ${active ? "bg-white/20 text-white" : done ? "bg-blue-700 text-white" : "bg-slate-200 text-slate-700"}`}>
                  {done ? "✓" : s.id}
                </span>
                <span>{s.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Connected account selector / fallback banner */}
      {accounts.length === 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-900">
              <p className="font-semibold">Connect a Google account first to submit via API</p>
              <p className="text-xs text-amber-800 mt-0.5">
                You can still prepare your business eligibility and profile details below, or create your listing directly on Google Business Profile and connect it here afterward.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/api/auth/connect/gmb?returnTo=/gmb"
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              Connect Google
            </a>
            <a
              href={officialSetupUrl || "https://business.google.com/create"}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-amber-300 bg-white text-amber-900 text-xs font-semibold"
            >
              Official GBP Setup
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Google OAuth Identity</label>
            <select
              value={activeAccount?.id || ""}
              onChange={(e) => {
                setSelectedAccountDbId(e.target.value);
                const acc = accounts.find((a) => a.id === e.target.value);
                setSelectedGoogleAccountId(acc?.googleBusinessAccounts?.[0]?.name || "");
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email} ({a.connectionStatus})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Google Business Account Group</label>
            <select
              value={selectedGoogleAccountId}
              onChange={(e) => setSelectedGoogleAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              {(activeAccount?.googleBusinessAccounts || []).length === 0 ? (
                <option value="">No business account discovered yet (use official GBP setup fallback)</option>
              ) : (
                activeAccount.googleBusinessAccounts.map((ga) => (
                  <option key={ga.name} value={ga.name}>
                    {ga.accountName} ({ga.name} · {ga.role})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>
      )}

      {/* STEP 1: ELIGIBILITY */}
      {step === 1 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Step 1: Verify Google Business Profile Eligibility</h2>
            <p className="text-sm text-slate-600 mt-1">
              Google requires legitimate in-person contact with customers either at a staffed storefront or across a defined local service area. Never use P.O. boxes, virtual offices, or fabricated addresses.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ELIGIBILITY_TYPES.map((item) => {
              const selected = businessType === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setBusinessType(item.id)}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    selected
                      ? item.eligible
                        ? "border-blue-700 bg-blue-50/60 ring-1 ring-blue-700"
                        : "border-red-500 bg-red-50/70 ring-1 ring-red-500"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                      <Store className="w-4 h-4 text-blue-700" />
                      {item.label}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        item.eligible ? "bg-emerald-50 text-emerald-700" : "bg-red-100 text-red-700"
                      }`}
                    >
                      {item.eligible ? "Eligible" : "Ineligible"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5">{item.desc}</p>
                </button>
              );
            })}
          </div>
          {!isEligible && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Google Business Profile does not permit online-only brands, rental properties, or virtual offices. Creating an ineligible listing risks immediate suspension.
              </span>
            </div>
          )}
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={!isEligible}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              Continue to Duplicate Check
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: EXISTING LISTING DISCOVERY */}
      {step === 2 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Step 2: Search Existing Google Listings</h2>
            <p className="text-sm text-slate-600 mt-1">
              Prevent duplicate listings by searching Google Business Profile first. If your business already exists on Google, request ownership instead of creating a duplicate.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Business name and city or street address (e.g., Acme Dental Austin TX)"
              className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSearchDuplicates}
              disabled={searchLoading || accounts.length === 0}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              <Search className="w-4 h-4" />
              {searchLoading ? "Searching..." : "Search Google Listings"}
            </button>
          </div>
          {searchError && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {searchError}
            </div>
          )}
          {searchMatches.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Potential Matching Listings ({searchMatches.length})
              </p>
              {searchMatches.map((m, idx) => (
                <div key={m.name || idx} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-slate-900">{m.title}</p>
                    <p className="text-xs text-slate-600 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {m.formattedAddress || "Address not returned"}
                    </p>
                    {m.primaryPhone && <p className="text-xs text-slate-500 mt-0.5">{m.primaryPhone}</p>}
                  </div>
                  {m.requestAdminRightsUri ? (
                    <a
                      href={m.requestAdminRightsUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 shrink-0"
                    >
                      Claim / Request Ownership
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <span className="text-xs text-slate-500">Existing match detected</span>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              My Business Isn&apos;t Listed — Continue
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: BUSINESS INFORMATION */}
      {step === 3 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Step 3: Business Information</h2>
            <p className="text-sm text-slate-600 mt-1">
              Provide accurate real-world signage, official Google category, contact details, and address/service area.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name *</label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Exact real-world business name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Store Code (optional)</label>
              <input
                type="text"
                value={form.storeCode}
                onChange={(e) => setForm({ ...form, storeCode: e.target.value })}
                placeholder="e.g., NYC-01"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Primary Google Category *</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  placeholder="Search official Google categories (e.g., Plumber, Dental clinic, Cafe)"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSearchCategories}
                  disabled={categoriesLoading || accounts.length === 0}
                  className="px-3.5 py-2 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {categoriesLoading ? "Loading..." : "Lookup Google Categories"}
                </button>
              </div>
              {categories.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-slate-50 rounded-lg border border-slate-200">
                  {categories.slice(0, 30).map((cat) => (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() =>
                        setForm({ ...form, primaryCategoryName: cat.name, primaryCategoryDisplay: cat.displayName })
                      }
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                        form.primaryCategoryName === cat.name
                          ? "bg-blue-700 text-white"
                          : "bg-white border border-slate-200 text-slate-700 hover:border-blue-500"
                      }`}
                    >
                      {cat.displayName}
                    </button>
                  ))}
                </div>
              )}
              <input
                type="text"
                value={form.primaryCategoryDisplay}
                onChange={(e) => setForm({ ...form, primaryCategoryDisplay: e.target.value })}
                placeholder="Selected or typed category name (e.g., Marketing agency)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">Business Description (no URLs/HTML)</label>
                <span className={`text-xs ${form.description.length > 750 ? "text-red-600 font-semibold" : "text-slate-500"}`}>
                  {form.description.length}/750
                </span>
              </div>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Describe your services, mission, and local area cleanly..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            {(businessType === "storefront" || businessType === "hybrid") && (
              <>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Street Address * (No P.O. Boxes)</label>
                  <input
                    type="text"
                    value={form.streetAddress}
                    onChange={(e) => setForm({ ...form, streetAddress: e.target.value })}
                    placeholder="123 Main Street, Suite 200"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City / Locality *</label>
                  <input
                    type="text"
                    value={form.locality}
                    onChange={(e) => setForm({ ...form, locality: e.target.value })}
                    placeholder="Austin"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">State / Province</label>
                  <input
                    type="text"
                    value={form.administrativeArea}
                    onChange={(e) => setForm({ ...form, administrativeArea: e.target.value })}
                    placeholder="TX"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Postal Code</label>
                  <input
                    type="text"
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    placeholder="78701"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Country ISO Code *</label>
              <input
                type="text"
                maxLength={2}
                value={form.regionCode}
                onChange={(e) => setForm({ ...form, regionCode: e.target.value.toUpperCase() })}
                placeholder="US"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 uppercase focus:border-blue-700 focus:outline-none"
              />
            </div>

            {(businessType === "service_area" || businessType === "hybrid") && (
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Service Areas * (comma-separated cities/regions)</label>
                <input
                  type="text"
                  value={form.serviceAreas}
                  onChange={(e) => setForm({ ...form, serviceAreas: e.target.value })}
                  placeholder="Austin, Round Rock, Cedar Park"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Phone Number</label>
              <input
                type="tel"
                value={form.primaryPhone}
                onChange={(e) => setForm({ ...form, primaryPhone: e.target.value })}
                placeholder="+1 512-555-0199"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Website URL</label>
              <input
                type="url"
                value={form.websiteUri}
                onChange={(e) => setForm({ ...form, websiteUri: e.target.value })}
                placeholder="https://example.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => {
                setStep(4);
                handleValidate(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              Review & Preview
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: PREVIEW & OWNER AUTHORIZATION */}
      {step === 4 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Step 4: Preview & Owner Authorization</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Inspect the exact payload that will be submitted to Google Business Information API.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleValidate(true)}
              disabled={validating || accounts.length === 0}
              className="px-3.5 py-2 rounded-lg border border-blue-700 text-blue-700 hover:bg-blue-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {validating ? "Validating..." : "Run Google validateOnly Preflight"}
            </button>
          </div>

          {validationResult && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                validationResult.valid
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-800"
              }`}
            >
              <p className="font-semibold">
                {validationResult.valid
                  ? validationResult.liveValidated
                    ? "Google validateOnly preflight succeeded."
                    : "Local eligibility and field validation passed."
                  : "Fix these issues before creating the profile:"}
              </p>
              {(validationResult.errors || []).map((e, i) => (
                <p key={i}>• {e}</p>
              ))}
              {(validationResult.warnings || []).map((w, i) => (
                <p key={i} className="text-amber-800">
                  ⚠ {w}
                </p>
              ))}
            </div>
          )}

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-xs font-semibold text-slate-500">Business Name</span>
              <p className="font-semibold text-slate-900">{form.title || "—"}</p>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Model / Primary Category</span>
              <p className="font-semibold text-slate-900">
                {businessType} · {form.primaryCategoryDisplay || form.primaryCategoryName || "—"}
              </p>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Address / Service Areas</span>
              <p className="text-slate-800">
                {[form.streetAddress, form.locality, form.administrativeArea, form.postalCode, form.regionCode]
                  .filter(Boolean)
                  .join(", ") || form.serviceAreas || "—"}
              </p>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Phone & Website</span>
              <p className="text-slate-800">
                {form.primaryPhone || "—"} {form.websiteUri ? `· ${form.websiteUri}` : ""}
              </p>
            </div>
            <div className="md:col-span-2">
              <span className="text-xs font-semibold text-slate-500">Idempotency Request ID</span>
              <p className="font-mono text-xs text-slate-600">{requestId}</p>
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-blue-200 bg-blue-50/50 cursor-pointer">
            <input
              type="checkbox"
              checked={ownerAuthorized}
              onChange={(e) => setOwnerAuthorized(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
            />
            <span className="text-xs text-slate-800">
              I confirm that I am the legitimate owner or authorized representative of this business, all details represent our real-world business, and I authorize Postflyr to submit this profile to Google Business Profile.
            </span>
          </label>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Edit Info
            </button>
            <button
              type="button"
              disabled={!ownerAuthorized || (validationResult && !validationResult.valid)}
              onClick={() => setStep(5)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              Proceed to Submit
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: CREATE */}
      {step === 5 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Step 5: Submit Business Profile to Google</h2>
            <p className="text-sm text-slate-600 mt-1">
              Submissions use a unique <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">requestId</code> so network timeouts never create accidental duplicate listings.
            </p>
          </div>

          {createError && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-2.5">
              <div className="flex items-start gap-2 text-red-800 text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Google API could not create the profile</p>
                  <p className="text-xs mt-0.5">{createError.message}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={createError.officialSetupUrl || officialSetupUrl || "https://business.google.com/create"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800"
                >
                  Create on Official Google Business Profile
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setRequestId(createUuid());
                    setCreateError(null);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Reset Idempotency Key
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Back to Preview
            </button>
            <div className="flex items-center gap-2.5">
              <a
                href={officialSetupUrl || "https://business.google.com/create"}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                Official Google Setup
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                disabled={creating || !ownerAuthorized || accounts.length === 0}
                onClick={handleCreateLocation}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                {creating ? "Creating on Google..." : "Create Google Business Profile"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: VERIFICATION */}
      {step === 6 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Step 6: Complete Google Verification</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                API creation never automatically verifies a business. Complete one of Google&apos;s eligible verification methods below or finish directly in Google Business Profile.
              </p>
            </div>
            {derivedStatus && <GmbStatusBadge status={derivedStatus.code} label={derivedStatus.label} />}
          </div>

          {!createdLocation ? (
            <p className="text-sm text-slate-600">
              Create a location in Step 5 or manage verification for an existing location from the{" "}
              <button type="button" onClick={() => onSwitchTab?.("verification")} className="text-blue-700 font-semibold underline cursor-pointer">
                Verification screen
              </button>
              .
            </p>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{createdLocation.title}</p>
                  <p className="text-xs font-mono text-slate-500">{createdLocation.locationId}</p>
                </div>
                <button
                  type="button"
                  onClick={() => loadVerificationOptions(createdLocation.locationId)}
                  disabled={verifLoading}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Refresh Methods
                </button>
              </div>

              {verifOptions.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {verifOptions.map((opt, idx) => (
                    <div key={idx} className="p-4 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-slate-900">{opt.verificationMethod}</span>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${opt.apiSupported ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
                          {opt.apiSupported ? "API Supported" : "Manual Google Required"}
                        </span>
                      </div>
                      {opt.apiSupported ? (
                        <button
                          type="button"
                          onClick={() => handleStartVerification(opt)}
                          disabled={verifLoading}
                          className="w-full py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Start {opt.verificationMethod} Verification
                        </button>
                      ) : (
                        <a
                          href={officialManageUrl || "https://business.google.com/locations"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 w-full py-2 rounded-lg border border-blue-700 text-blue-700 text-xs font-semibold hover:bg-blue-50"
                        >
                          Complete on Google Business Profile
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 text-xs text-slate-700 flex items-center justify-between gap-3">
                  <span>No API-based verification options were returned. Complete verification directly in Google Business Profile (e.g., live video or business documents).</span>
                  <a
                    href={officialManageUrl || "https://business.google.com/locations"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold shrink-0"
                  >
                    Open Google
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {activeVerification && (
                <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-2.5">
                  <p className="text-sm font-semibold text-slate-900">Enter Real Verification PIN from Google</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="Enter PIN received via phone, SMS, email, or postcard"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={handleCompletePin}
                      disabled={verifLoading || !pinInput.trim()}
                      className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Submit PIN
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(7)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              View Status Tracking
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 7: STATUS TRACKING */}
      {step === 7 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Step 7: Google Status Tracking</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Track all Google-reported verification and compliance states cleanly.
              </p>
            </div>
            {derivedStatus && <GmbStatusBadge status={derivedStatus.code} label={derivedStatus.label} />}
          </div>

          {derivedStatus?.recovery && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-semibold">Next Action Required</p>
                <p className="text-xs mt-0.5">{derivedStatus.recovery}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { code: "created", desc: "Submitted to Google" },
              { code: "verification_required", desc: "Needs method selection" },
              { code: "verification_pending", desc: "Awaiting Google PIN" },
              { code: "verified", desc: "VoiceOfMerchant confirmed" },
              { code: "pending_review", desc: "Google quality review" },
              { code: "duplicate", desc: "Merge/remove duplicate" },
              { code: "suspended", desc: "Appeal reinstatement" },
              { code: "access_required", desc: "Request owner access" }
            ].map((st) => (
              <div
                key={st.code}
                className={`p-3 rounded-xl border ${
                  derivedStatus?.code === st.code ? "border-blue-700 bg-blue-50/60" : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <GmbStatusBadge status={st.code} />
                <p className="text-[11px] text-slate-600 mt-1.5">{st.desc}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => onSwitchTab?.("locations")}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              Go to Locations
            </button>
            <a
              href={officialManageUrl || "https://business.google.com/locations"}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              Open Google Business Profile
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
