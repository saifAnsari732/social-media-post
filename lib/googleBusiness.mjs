const roots = {
  accounts: "https://mybusinessaccountmanagement.googleapis.com/v1",
  info: "https://mybusinessbusinessinformation.googleapis.com/v1",
  verifications: "https://mybusinessverifications.googleapis.com/v1",
  performance: "https://businessprofileperformance.googleapis.com/v1",
  notifications: "https://mybusinessnotifications.googleapis.com/v1",
  qanda: "https://mybusinessqanda.googleapis.com/v1",
  placeActions: "https://mybusinessplaceactions.googleapis.com/v1",
  business: "https://mybusiness.googleapis.com/v4"
};

export const GBP_OAUTH_SCOPE = "https://www.googleapis.com/auth/business.manage";

export const GBP_OFFICIAL_SETUP_URL = "https://business.google.com/create";
export const GBP_OFFICIAL_MANAGE_URL = "https://business.google.com/locations";

export const ALLOWED_PLACE_ACTION_TYPES = new Set([
  "APPOINTMENT",
  "ONLINE_APPOINTMENT",
  "DINING_RESERVATION",
  "FOOD_ORDERING",
  "FOOD_DELIVERY",
  "FOOD_TAKEOUT",
  "SHOP_ONLINE"
]);

export const GBP_API_ENDPOINTS = {
  accounts: `${roots.accounts}/accounts`,
  locationsList: `${roots.info}/{accountName}/locations`,
  locationCreate: `${roots.info}/{accountName}/locations?validateOnly={bool}&requestId={uuid}`,
  locationGet: `${roots.info}/{locationName}`,
  locationPatch: `${roots.info}/{locationName}?updateMask={mask}`,
  locationGoogleUpdated: `${roots.info}/{locationName}:getGoogleUpdated`,
  googleLocationsSearch: `${roots.info}/googleLocations:search`,
  categoriesList: `${roots.info}/categories`,
  attributesList: `${roots.info}/attributes`,
  locationAttributes: `${roots.info}/{locationName}/attributes`,
  voiceOfMerchantState: `${roots.verifications}/{locationName}/VoiceOfMerchantState`,
  fetchVerificationOptions: `${roots.verifications}/{locationName}:fetchVerificationOptions`,
  verifyLocation: `${roots.verifications}/{locationName}:verify`,
  completeVerification: `${roots.verifications}/{verificationName}:complete`,
  listVerifications: `${roots.verifications}/{locationName}/verifications`,
  performanceDailyMetrics: `${roots.performance}/{locationName}:fetchMultiDailyMetricsTimeSeries`,
  performanceSearchKeywords: `${roots.performance}/{locationName}/searchkeywords/impressions/monthly`,
  notificationSetting: `${roots.notifications}/{accountName}/notificationSetting`,
  questionsList: `${roots.qanda}/{locationName}/questions`,
  questionAnswerUpsert: `${roots.qanda}/{questionName}/answers:upsert`,
  placeActionLinks: `${roots.placeActions}/{locationName}/placeActionLinks`,
  reviewsList: `${roots.business}/{accountName}/{locationName}/reviews`,
  reviewReply: `${roots.business}/{accountName}/{locationName}/reviews/{reviewId}/reply`,
  localPosts: `${roots.business}/{accountName}/{locationName}/localPosts`,
  media: `${roots.business}/{accountName}/{locationName}/media`
};

export const FULL_LOCATION_READ_MASK = [
  "name",
  "title",
  "storeCode",
  "languageCode",
  "storefrontAddress",
  "serviceArea",
  "categories",
  "websiteUri",
  "phoneNumbers",
  "regularHours",
  "specialHours",
  "moreHours",
  "openInfo",
  "metadata",
  "profile",
  "serviceItems",
  "latlng",
  "labels",
  "relationshipData"
].join(",");

export const ALLOWED_LOCATION_UPDATE_FIELDS = new Set([
  "title",
  "storeCode",
  "languageCode",
  "profile.description",
  "categories",
  "categories.primaryCategory",
  "categories.additionalCategories",
  "phoneNumbers",
  "phoneNumbers.primaryPhone",
  "phoneNumbers.additionalPhones",
  "websiteUri",
  "storefrontAddress",
  "serviceArea",
  "regularHours",
  "specialHours",
  "moreHours",
  "openInfo",
  "serviceItems",
  "labels"
]);

export const DEFAULT_PERFORMANCE_METRICS = [
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "WEBSITE_CLICKS",
  "CALL_CLICKS",
  "BUSINESS_DIRECTION_REQUESTS",
  "BUSINESS_CONVERSATIONS",
  "BUSINESS_BOOKINGS"
];

export const INELIGIBLE_BUSINESS_TYPES = new Set([
  "online_only",
  "rental_vacation_property",
  "ongoing_class_non_owned",
  "lead_gen_virtual_office"
]);

export const SUPPORTED_VERIFICATION_METHODS = new Set([
  "PHONE_CALL",
  "SMS",
  "EMAIL",
  "ADDRESS",
  "AUTO"
]);

export const ALLOWED_POST_TYPES = new Set(["STANDARD", "EVENT", "OFFER", "ALERT"]);
export const ALLOWED_CTA_TYPES = new Set(["BOOK", "ORDER", "SHOP", "LEARN_MORE", "SIGN_UP", "CALL"]);

const PO_BOX_RE = /\b(p\.?\s*o\.?\s*box|post\s+office\s+box|pmb\s*#?\d+|virtual\s+office)\b/i;
const PROMO_SPAM_NAME_RE = /\b(best\s+#?1|cheapest|100%\s+guaranteed|free\s+quotes|call\s+now)\b/i;

export function normalizeAccountResource(accountId) {
  const value = String(accountId || "").trim();
  if (/^\d+$/.test(value)) return `accounts/${value}`;
  if (/^accounts\/\d+$/.test(value)) return value;
  throw Object.assign(new Error("Invalid Google Business account resource name."), {
    status: 400,
    code: "validation_error"
  });
}

export function normalizeLocationResource(locationId) {
  const value = String(locationId || "").trim();
  if (/^\d+$/.test(value)) return `locations/${value}`;
  if (/^locations\/\d+$/.test(value)) return value;
  const nested = value.match(/^accounts\/\d+\/(locations\/\d+)$/);
  if (nested) return nested[1];
  throw Object.assign(new Error("Invalid Google Business location resource name."), {
    status: 400,
    code: "validation_error"
  });
}

export function buildV4LocationPath(accountId, locationId) {
  const account = normalizeAccountResource(accountId);
  const location = normalizeLocationResource(locationId);
  return `/${account}/${location}`;
}

export function classifyGoogleBusinessError(status, payload = {}, headers = null) {
  const gErr = payload?.error || {};
  const rawMessage = String(gErr?.message || payload?.message || "").trim();
  const statusText = String(gErr?.status || "").toUpperCase();
  const detailReasons = Array.isArray(gErr?.details)
    ? gErr.details.map((d) => String(d?.reason || d?.["@type"] || "")).join(" ")
    : "";
  const combined = `${rawMessage} ${statusText} ${detailReasons}`;

  const retryHeader = headers?.get ? headers.get("retry-after") : headers?.["retry-after"];
  const retryAfterSeconds = retryHeader && /^\d+$/.test(String(retryHeader))
    ? Number(retryHeader)
    : status === 429 ? 60 : null;

  if (status === 401 || /UNAUTHENTICATED|invalid_grant|expired/i.test(combined)) {
    return {
      code: "unauthorized",
      status: 401,
      message: "Google OAuth token is expired or revoked. Reconnect your Google Business account.",
      retryAfterSeconds: null,
      uncertainDelivery: false
    };
  }

  if (status === 429 || /RESOURCE_EXHAUSTED|RATE_LIMIT|QUOTA/i.test(combined)) {
    const isZeroQuota = /limit\s+['"]?0['"]?|quota\s+limit\s+0|not\s+approved/i.test(combined);
    return {
      code: isZeroQuota ? "approval_required" : "quota_exhausted",
      status: isZeroQuota ? 403 : 429,
      message: isZeroQuota
        ? "Google Business Profile API quota is 0 (API access approval required in Google Cloud Console)."
        : "Google Business Profile API quota is exhausted. Check the project's quota in Google Cloud Console: if it is 0 QPM, request GBP API access; otherwise retry after backoff.",
      retryAfterSeconds: isZeroQuota ? null : (retryAfterSeconds || 60),
      uncertainDelivery: false
    };
  }

  if (status === 403 || /PERMISSION_DENIED/i.test(combined)) {
    const isApiDisabledOrUnapproved = /not\s+been\s+used|is\s+disabled|accessNotConfigured|API_NOT_ENABLED|quota\s+limit\s+0|not\s+approved/i.test(combined);
    return {
      code: isApiDisabledOrUnapproved ? "approval_required" : "permission_denied",
      status: 403,
      message: isApiDisabledOrUnapproved
        ? "Google Business Profile API access is not enabled or approved for this Google Cloud project. Enable the Business Profile APIs and request API access approval."
        : "Permission denied by Google Business Profile. Ensure the connected Google account is an Owner or Manager of this profile and granted business.manage scope.",
      retryAfterSeconds: null,
      uncertainDelivery: false
    };
  }

  if (status === 409 || /ALREADY_EXISTS|DUPLICATE/i.test(combined)) {
    return {
      code: "duplicate_conflict",
      status: 409,
      message: rawMessage || "A matching Google Business Profile already exists. Request ownership instead of creating a duplicate listing.",
      retryAfterSeconds: null,
      uncertainDelivery: false
    };
  }

  if (status === 400 || /INVALID_ARGUMENT|FAILED_PRECONDITION/i.test(combined)) {
    const violations = Array.isArray(gErr?.details)
      ? gErr.details.flatMap((d) =>
          Array.isArray(d?.fieldViolations)
            ? d.fieldViolations.map((v) => `${v.field || "field"}: ${v.description || "invalid"}`)
            : []
        )
      : [];
    return {
      code: "validation_error",
      status: 400,
      message: violations.length
        ? `Google rejected the request: ${violations.join("; ")}`
        : (rawMessage || "Google Business API rejected the request payload. Check required fields."),
      retryAfterSeconds: null,
      violations,
      uncertainDelivery: false
    };
  }

  if (status === 404 || /NOT_FOUND/i.test(combined)) {
    return {
      code: "not_found",
      status: 404,
      message: rawMessage || "The requested Google Business resource was not found or is no longer accessible.",
      retryAfterSeconds: null,
      uncertainDelivery: false
    };
  }

  return {
    code: "unavailable",
    status: status || 503,
    message: rawMessage || `Google Business API returned HTTP ${status || "error"}. Service temporarily unavailable.`,
    retryAfterSeconds: 30,
    uncertainDelivery: true
  };
}

export async function businessRequest(root, path, token, { method = "GET", body, timeoutMs = 15000 } = {}, fetcher = fetch) {
  if (!Object.hasOwn(roots, root)) {
    throw Object.assign(new Error("Invalid Google Business API root."), { status: 400, code: "validation_error" });
  }
  const cleanPath = String(path || "");
  if (
    !cleanPath.startsWith("/") ||
    cleanPath.includes("..") ||
    cleanPath.includes("//") ||
    /[\r\n\s@]/.test(cleanPath) ||
    !/^\/[a-zA-Z0-9/_.:-]+(?:\?[a-zA-Z0-9_.,%=&:+-]+)?$/.test(cleanPath)
  ) {
    throw Object.assign(new Error("Invalid Google Business resource path."), { status: 400, code: "validation_error" });
  }
  if (!token) {
    throw Object.assign(new Error("Missing Google OAuth access token."), { status: 401, code: "unauthorized" });
  }

  let res;
  try {
    res = await fetcher(roots[root] + cleanPath, {
      method,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: "Bearer " + token,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
  } catch (err) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    throw Object.assign(
      new Error(
        isTimeout
          ? "Google Business API request timed out before confirmation."
          : "Network error communicating with Google Business API."
      ),
      {
        status: 504,
        code: "unavailable",
        uncertainDelivery: true,
        retryAfterSeconds: 30
      }
    );
  }

  const text = typeof res.text === "function" ? await res.text().catch(() => "") : "";
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { rawText: text.slice(0, 500) };
    }
  } else if (typeof res.json === "function" && typeof res.text !== "function") {
    data = await res.json().catch(() => ({}));
  }

  if (!res.ok) {
    const classified = classifyGoogleBusinessError(res.status, data, res.headers);
    const isWrite = method !== "GET";
    throw Object.assign(new Error(classified.message), {
      status: classified.status,
      code: classified.code,
      retryAfterSeconds: classified.retryAfterSeconds,
      violations: classified.violations || [],
      uncertainDelivery: isWrite && classified.uncertainDelivery
    });
  }

  return data;
}

export async function authorizedBusinessCall(account, refresh, fn) {
  let token = account?.accessToken;
  const expiresAt = account?.tokenExpiresAt ? Date.parse(account.tokenExpiresAt) : NaN;
  const needsRefresh = !token || (!Number.isNaN(expiresAt) && expiresAt <= Date.now() + 60000);

  if (needsRefresh && account?.refreshToken && typeof refresh === "function") {
    token = await refresh(account);
    const result = await fn(token);
    return { token, refreshed: true, result };
  }

  if (!token) {
    throw Object.assign(new Error("Reconnect Google Business account."), {
      status: 401,
      code: "unauthorized"
    });
  }

  try {
    const result = await fn(token);
    return { token, refreshed: false, result };
  } catch (error) {
    if ((error?.status === 401 || error?.code === "unauthorized") && account?.refreshToken && typeof refresh === "function") {
      token = await refresh(account);
      const result = await fn(token);
      return { token, refreshed: true, result };
    }
    throw error;
  }
}

export async function businessAccounts(token, request = businessRequest) {
  const accounts = [];
  let pageToken = "";
  let pages = 0;
  do {
    const qs = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : "";
    const data = await request("accounts", `/accounts${qs}`, token);
    accounts.push(...(data.accounts || []));
    pageToken = data.nextPageToken || "";
    pages += 1;
  } while (pageToken && pages < 50);
  return accounts;
}

export async function businessLocations(token, request = businessRequest, { accountFilter = null, readMask = FULL_LOCATION_READ_MASK } = {}) {
  const accounts = await businessAccounts(token, request);
  const locations = [];
  const partialErrors = [];

  for (const account of accounts) {
    if (!/^accounts\/\d+$/.test(account?.name || "")) continue;
    if (accountFilter && account.name !== accountFilter) continue;
    let pageToken = "";
    let pages = 0;
    try {
      do {
        const qs = new URLSearchParams({
          readMask,
          pageSize: "100",
          ...(pageToken ? { pageToken } : {})
        });
        const data = await request("info", `/${account.name}/locations?${qs.toString()}`, token);
        for (const location of data.locations || []) {
          if (!/^locations\/\d+$/.test(location?.name || "")) continue;
          locations.push({
            locationId: location.name,
            accountId: account.name,
            accountName: account.accountName || account.name,
            accountRole: account.role || null,
            accountType: account.type || null,
            title: location.title || "Untitled Business",
            raw: location
          });
        }
        pageToken = data.nextPageToken || "";
        pages += 1;
      } while (pageToken && pages < 50);
    } catch (err) {
      partialErrors.push({
        accountId: account.name,
        accountName: account.accountName || account.name,
        code: err?.code || "unavailable",
        status: err?.status || 500,
        message: err?.message || "Failed to list locations for account."
      });
    }
  }

  return { accounts, locations, partialErrors };
}

export async function authorizedBusinessLocations(account, refresh, list = businessLocations) {
  const { token, result } = await authorizedBusinessCall(account, refresh, (tk) => list(tk));
  return { token, ...result };
}

export async function getBusinessLocation(token, locationId, request = businessRequest, readMask = FULL_LOCATION_READ_MASK) {
  const loc = normalizeLocationResource(locationId);
  const qs = new URLSearchParams({ readMask });
  return request("info", `/${loc}?${qs.toString()}`, token);
}

export async function getGoogleUpdatedLocation(token, locationId, request = businessRequest, readMask = FULL_LOCATION_READ_MASK) {
  const loc = normalizeLocationResource(locationId);
  const qs = new URLSearchParams({ readMask });
  return request("info", `/${loc}:getGoogleUpdated?${qs.toString()}`, token);
}

export async function searchGoogleLocations(token, { query = "", location = null, pageSize = 10 } = {}, request = businessRequest) {
  const body = { pageSize: Math.min(Math.max(Number(pageSize) || 10, 1), 10) };
  if (query && String(query).trim()) {
    body.query = String(query).trim().slice(0, 200);
  } else if (location && typeof location === "object") {
    body.location = location;
  } else {
    throw Object.assign(new Error("Provide a business name/address query or location object to search."), {
      status: 400,
      code: "validation_error"
    });
  }

  const data = await request("info", "/googleLocations:search", token, { method: "POST", body });
  const matches = (data.googleLocations || []).map((entry) => {
    const loc = entry.location || {};
    const addr = loc.storefrontAddress || {};
    const formattedAddress = [
      ...(addr.addressLines || []),
      addr.locality,
      addr.administrativeArea,
      addr.postalCode,
      addr.regionCode
    ].filter(Boolean).join(", ");
    return {
      name: entry.name || loc.name || "",
      title: loc.title || "Existing Google Listing",
      formattedAddress,
      primaryPhone: loc.phoneNumbers?.primaryPhone || "",
      websiteUri: loc.websiteUri || "",
      primaryCategory: loc.categories?.primaryCategory?.displayName || "",
      placeId: loc.metadata?.placeId || "",
      requestAdminRightsUri: entry.requestAdminRightsUri || null,
      raw: entry
    };
  });

  return { matches, raw: data };
}

export async function listBusinessCategories(
  token,
  { regionCode = "US", languageCode = "en", filter = "", view = "FULL", pageSize = 50, pageToken = "" } = {},
  request = businessRequest
) {
  const qs = new URLSearchParams({
    regionCode: String(regionCode || "US").toUpperCase().slice(0, 2),
    languageCode: String(languageCode || "en").slice(0, 10),
    view: view === "BASIC" ? "BASIC" : "FULL",
    pageSize: String(Math.min(Math.max(Number(pageSize) || 50, 1), 100))
  });
  if (filter && String(filter).trim()) {
    const clean = String(filter).trim().replace(/[^\w\s&/-]/g, "").slice(0, 80);
    if (clean) qs.set("filter", `displayName=${clean}`);
  }
  if (pageToken) qs.set("pageToken", String(pageToken));

  const data = await request("info", `/categories?${qs.toString()}`, token);
  return {
    categories: (data.categories || []).map((c) => ({
      name: c.name,
      displayName: c.displayName,
      serviceTypes: c.serviceTypes || [],
      moreHoursTypes: c.moreHoursTypes || []
    })),
    nextPageToken: data.nextPageToken || null
  };
}

export async function listCategoryAttributes(
  token,
  { categoryName, regionCode = "US", languageCode = "en", pageSize = 50, pageToken = "" } = {},
  request = businessRequest
) {
  const qs = new URLSearchParams({
    regionCode: String(regionCode || "US").toUpperCase().slice(0, 2),
    languageCode: String(languageCode || "en").slice(0, 10),
    pageSize: String(Math.min(Math.max(Number(pageSize) || 50, 1), 100))
  });
  if (categoryName) qs.set("categoryName", String(categoryName).trim());
  if (pageToken) qs.set("pageToken", String(pageToken));

  const data = await request("info", `/attributes?${qs.toString()}`, token);
  return {
    attributes: data.attributeMetadata || [],
    nextPageToken: data.nextPageToken || null
  };
}

export async function getLocationAttributes(token, locationId, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  return request("info", `/${loc}/attributes`, token);
}

export async function updateLocationAttributes(token, locationId, { attributes = [], attributeMask = "" }, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  const mask = String(attributeMask || attributes.map((a) => a.name).filter(Boolean).join(",")).trim();
  if (!mask) {
    throw Object.assign(new Error("attributeMask is required when updating business attributes."), {
      status: 400,
      code: "validation_error"
    });
  }
  const qs = new URLSearchParams({ attributeMask: mask });
  return request("info", `/${loc}/attributes?${qs.toString()}`, token, {
    method: "PATCH",
    body: { name: `${loc}/attributes`, attributes }
  });
}

export function validateBusinessProfilePayload(input = {}) {
  const errors = [];
  const warnings = [];

  const title = String(input.title || input.businessName || "").trim();
  const businessType = String(input.businessType || "storefront").toLowerCase();
  const languageCode = String(input.languageCode || "en").trim() || "en";
  const description = String(input.description ?? input.profile?.description ?? "").trim();
  const websiteUri = String(input.websiteUri || input.website || "").trim();
  const primaryPhone = String(input.primaryPhone || input.phoneNumbers?.primaryPhone || "").trim();
  const storeCode = String(input.storeCode || "").trim();
  const primaryCategory = input.primaryCategory || input.categories?.primaryCategory || null;
  const additionalCategories = Array.isArray(input.additionalCategories)
    ? input.additionalCategories
    : (Array.isArray(input.categories?.additionalCategories) ? input.categories.additionalCategories : []);

  if (INELIGIBLE_BUSINESS_TYPES.has(businessType)) {
    errors.push(
      "This business model is not eligible for a Google Business Profile under Google's Guidelines (online-only brands, vacation rentals, virtual offices, or non-owned venues cannot be listed)."
    );
  }
  if (!["storefront", "service_area", "hybrid"].includes(businessType) && !INELIGIBLE_BUSINESS_TYPES.has(businessType)) {
    errors.push("Select a valid business type: storefront, service_area, or hybrid.");
  }

  if (title.length < 2 || title.length > 120) {
    errors.push("Business name must be between 2 and 120 characters.");
  }
  if (/^https?:\/\//i.test(title)) {
    errors.push("Business name must reflect your real-world signage and cannot be a URL.");
  }
  if (PROMO_SPAM_NAME_RE.test(title)) {
    warnings.push("Avoid promotional taglines or keyword stuffing in the business name; Google may suspend non-compliant titles.");
  }

  const catName = typeof primaryCategory === "string"
    ? primaryCategory.trim()
    : String(primaryCategory?.name || "").trim();
  const catDisplay = typeof primaryCategory === "object" && primaryCategory
    ? String(primaryCategory.displayName || "").trim()
    : "";

  if (!catName && !catDisplay) {
    errors.push("Primary business category is required.");
  }

  if (description.length > 750) {
    errors.push("Business description cannot exceed 750 characters.");
  }
  if (/(https?:\/\/|<script|<\/?[a-z]+>)/i.test(description)) {
    errors.push("Business description cannot include URLs or HTML tags per Google guidelines.");
  }

  if (websiteUri) {
    try {
      const parsed = new URL(websiteUri);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        errors.push("Website URL must start with http:// or https://.");
      }
    } catch {
      errors.push("Website URL is not a valid URL.");
    }
  }

  if (primaryPhone && !/^[+\d][\d\s().-]{6,22}$/.test(primaryPhone)) {
    errors.push("Primary phone number format is invalid. Include country/area code.");
  }

  const addr = input.storefrontAddress || input.address || {};
  const addressLines = Array.isArray(addr.addressLines)
    ? addr.addressLines.map((l) => String(l || "").trim()).filter(Boolean)
    : (addr.streetAddress ? [String(addr.streetAddress).trim()] : []);
  const regionCode = String(addr.regionCode || input.regionCode || "US").trim().toUpperCase();
  const locality = String(addr.locality || addr.city || "").trim();
  const administrativeArea = String(addr.administrativeArea || addr.state || "").trim();
  const postalCode = String(addr.postalCode || "").trim();

  const fullAddrText = addressLines.join(" ");
  if (PO_BOX_RE.test(fullAddrText)) {
    errors.push("P.O. Boxes and virtual mailbox addresses are prohibited by Google Business Profile guidelines.");
  }

  if (businessType === "storefront" || businessType === "hybrid") {
    if (!addressLines.length) errors.push("Street address is required for storefront and hybrid businesses.");
    if (!locality) errors.push("City / locality is required for storefront and hybrid businesses.");
    if (!/^[A-Z]{2}$/.test(regionCode)) errors.push("Valid 2-letter ISO country/region code is required (e.g., US, IN, GB).");
    if (!postalCode) warnings.push("Adding a postal code improves address validation and postcard/instant verification accuracy.");
  }

  const serviceAreaInput = input.serviceArea || {};
  const servicePlaces = Array.isArray(serviceAreaInput.places?.placeInfos)
    ? serviceAreaInput.places.placeInfos.filter((p) => p?.placeName || p?.placeId)
    : (Array.isArray(input.serviceAreas)
        ? input.serviceAreas.map((s) => (typeof s === "string" ? { placeName: s.trim() } : s)).filter((p) => p?.placeName || p?.placeId)
        : []);

  if (businessType === "service_area" || businessType === "hybrid") {
    if (!servicePlaces.length) {
      errors.push("At least one service area (city, postal code, or region) is required for service-area businesses.");
    }
  }

  const normalizedPayload = {
    languageCode,
    title,
    ...(storeCode ? { storeCode } : {}),
    categories: {
      primaryCategory: catName
        ? { name: catName, ...(catDisplay ? { displayName: catDisplay } : {}) }
        : { displayName: catDisplay },
      ...(additionalCategories.length
        ? {
            additionalCategories: additionalCategories
              .slice(0, 9)
              .map((c) => (typeof c === "string" ? { name: c } : c))
          }
        : {})
    },
    ...(description ? { profile: { description } } : {}),
    ...(websiteUri ? { websiteUri } : {}),
    ...(primaryPhone
      ? {
          phoneNumbers: {
            primaryPhone,
            ...(Array.isArray(input.additionalPhones) && input.additionalPhones.length
              ? { additionalPhones: input.additionalPhones.slice(0, 2) }
              : {})
          }
        }
      : {})
  };

  if (businessType === "storefront" || businessType === "hybrid") {
    normalizedPayload.storefrontAddress = {
      regionCode,
      languageCode,
      ...(postalCode ? { postalCode } : {}),
      ...(administrativeArea ? { administrativeArea } : {}),
      ...(locality ? { locality } : {}),
      addressLines
    };
  }

  if (businessType === "service_area" || businessType === "hybrid") {
    normalizedPayload.serviceArea = {
      businessType: businessType === "service_area" ? "CUSTOMER_LOCATION_ONLY" : "CUSTOMER_AND_BUSINESS_LOCATION",
      regionCode,
      places: {
        placeInfos: servicePlaces.slice(0, 20).map((p) => ({
          ...(p.placeName ? { placeName: String(p.placeName).trim() } : {}),
          ...(p.placeId ? { placeId: String(p.placeId).trim() } : {})
        }))
      }
    };
  }

  if (input.regularHours?.periods?.length) {
    normalizedPayload.regularHours = { periods: input.regularHours.periods };
  }
  if (input.specialHours?.specialHourPeriods?.length) {
    normalizedPayload.specialHours = { specialHourPeriods: input.specialHours.specialHourPeriods };
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalizedPayload
  };
}

export async function createBusinessLocation(
  token,
  accountId,
  payload,
  { validateOnly = false, requestId = "" } = {},
  request = businessRequest
) {
  const account = normalizeAccountResource(accountId);
  const validation = validateBusinessProfilePayload(payload);
  if (!validation.valid) {
    throw Object.assign(new Error(validation.errors[0]), {
      status: 400,
      code: "validation_error",
      errors: validation.errors
    });
  }

  const qs = new URLSearchParams();
  if (validateOnly) qs.set("validateOnly", "true");
  if (requestId) qs.set("requestId", String(requestId).trim().slice(0, 64));

  const path = `/${account}/locations${qs.toString() ? `?${qs.toString()}` : ""}`;
  const created = await request("info", path, token, {
    method: "POST",
    body: validation.normalizedPayload,
    timeoutMs: 20000
  });

  return {
    location: created,
    validateOnly: Boolean(validateOnly),
    warnings: validation.warnings
  };
}

export async function patchBusinessLocation(
  token,
  locationId,
  patch,
  updateMask,
  { validateOnly = false } = {},
  request = businessRequest
) {
  const loc = normalizeLocationResource(locationId);
  const maskFields = (Array.isArray(updateMask) ? updateMask : String(updateMask || "").split(","))
    .map((f) => f.trim())
    .filter(Boolean);

  if (!maskFields.length) {
    throw Object.assign(new Error("updateMask is required to prevent overwriting unrelated profile fields."), {
      status: 400,
      code: "validation_error"
    });
  }

  const disallowed = maskFields.filter((f) => !ALLOWED_LOCATION_UPDATE_FIELDS.has(f));
  if (disallowed.length) {
    throw Object.assign(new Error(`Unsupported updateMask fields: ${disallowed.join(", ")}`), {
      status: 400,
      code: "validation_error"
    });
  }

  if (patch?.profile?.description && String(patch.profile.description).length > 750) {
    throw Object.assign(new Error("Business description cannot exceed 750 characters."), {
      status: 400,
      code: "validation_error"
    });
  }

  const qs = new URLSearchParams({
    updateMask: maskFields.join(","),
    ...(validateOnly ? { validateOnly: "true" } : {})
  });

  const updated = await request("info", `/${loc}?${qs.toString()}`, token, {
    method: "PATCH",
    body: patch
  });

  return { location: updated, updateMask: maskFields, validateOnly: Boolean(validateOnly) };
}

export async function getVoiceOfMerchantState(token, locationId, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  return request("verifications", `/${loc}/VoiceOfMerchantState`, token);
}

export async function fetchVerificationOptions(token, locationId, { languageCode = "en" } = {}, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  const data = await request("verifications", `/${loc}:fetchVerificationOptions`, token, {
    method: "POST",
    body: { languageCode: String(languageCode || "en").slice(0, 10) }
  });
  const options = (data.options || []).map((opt) => ({
    ...opt,
    apiSupported: SUPPORTED_VERIFICATION_METHODS.has(String(opt.verificationMethod || "").toUpperCase())
  }));
  return { options, raw: data };
}

export async function startLocationVerification(token, locationId, options = {}, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  const method = String(options.method || "").toUpperCase();
  if (!SUPPORTED_VERIFICATION_METHODS.has(method)) {
    throw Object.assign(
      new Error(
        `Verification method "${method || "unknown"}" is not supported via the Google Business Verifications API. Complete verification directly in Google Business Profile.`
      ),
      { status: 400, code: "unsupported_verification_method" }
    );
  }

  const body = {
    method,
    languageCode: String(options.languageCode || "en").slice(0, 10)
  };
  if (method === "PHONE_CALL" || method === "SMS") {
    if (options.phoneNumber) body.phoneNumber = String(options.phoneNumber).trim();
  } else if (method === "EMAIL") {
    if (options.emailAddress) body.emailAddress = String(options.emailAddress).trim();
  } else if (method === "ADDRESS") {
    if (options.mailerContact) body.mailerContact = String(options.mailerContact).trim();
  }

  return request("verifications", `/${loc}:verify`, token, { method: "POST", body });
}

export async function completeLocationVerification(token, verificationName, pin, request = businessRequest) {
  const cleanName = String(verificationName || "").trim();
  if (!/^locations\/\d+\/verifications\/[a-zA-Z0-9_-]+$/.test(cleanName)) {
    throw Object.assign(new Error("Invalid Google verification resource name."), {
      status: 400,
      code: "validation_error"
    });
  }
  const cleanPin = String(pin || "").trim();
  if (!/^[a-zA-Z0-9]{4,12}$/.test(cleanPin)) {
    throw Object.assign(new Error("Enter the real verification PIN provided by Google (4–12 characters)."), {
      status: 400,
      code: "validation_error"
    });
  }
  return request("verifications", `/${cleanName}:complete`, token, {
    method: "POST",
    body: { pin: cleanPin }
  });
}

export async function listLocationVerifications(token, locationId, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  const data = await request("verifications", `/${loc}/verifications`, token);
  return data.verifications || [];
}

export function deriveLocationStatus(locationRaw = {}, voiceState = null, verifications = []) {
  const meta = locationRaw?.metadata || {};
  const activeVerif = (verifications || []).find((v) => v?.state === "PENDING");

  if (meta.duplicateLocation) {
    return {
      code: "duplicate",
      label: "Duplicate",
      verified: false,
      recovery: "Google flagged this location as a duplicate. Resolve or merge the duplicate in Google Business Profile.",
      externalUrl: GBP_OFFICIAL_MANAGE_URL
    };
  }
  if (voiceState?.complyWithGuidelines) {
    return {
      code: "suspended",
      label: "Suspended",
      verified: false,
      recovery: `This profile is suspended or disabled (${voiceState.complyWithGuidelines.recommendationReason || "guideline violation"}). Review Google Business Profile guidelines and submit a reinstatement appeal.`,
      externalUrl: GBP_OFFICIAL_MANAGE_URL
    };
  }
  if (voiceState?.resolveOwnershipConflict) {
    return {
      code: "access_required",
      label: "Access required",
      verified: false,
      recovery: "Another verified owner controls this listing. Request ownership transfer or manager access through Google Business Profile.",
      externalUrl: GBP_OFFICIAL_MANAGE_URL
    };
  }
  if (voiceState?.hasVoiceOfMerchant === true) {
    if (meta.hasPendingEdits) {
      return {
        code: "pending_review",
        label: "Pending review",
        verified: true,
        recovery: "Profile is verified; recent edits are pending Google review."
      };
    }
    return {
      code: "verified",
      label: "Verified",
      verified: true,
      recovery: null
    };
  }
  if (voiceState?.waitForVoiceOfMerchant) {
    return {
      code: "pending_review",
      label: "Pending review",
      verified: false,
      recovery: "Verification has been submitted and is currently under Google review. No further action required until Google completes review."
    };
  }
  if (activeVerif) {
    return {
      code: "verification_pending",
      label: "Verification pending",
      verified: false,
      recovery: `Verification via ${activeVerif.method || "Google"} is in progress. Enter the PIN received from Google to complete verification.`
    };
  }
  if (voiceState?.verify || meta.hasVoiceOfMerchant === false) {
    return {
      code: "verification_required",
      label: "Verification required",
      verified: false,
      recovery: "Start verification using an eligible Google method (phone, SMS, email, or postcard) or complete verification directly in Google Business Profile.",
      externalUrl: GBP_OFFICIAL_MANAGE_URL
    };
  }
  if (meta.hasVoiceOfMerchant === true) {
    return {
      code: "verified",
      label: "Verified",
      verified: true,
      recovery: null
    };
  }
  return {
    code: "created",
    label: "Created",
    verified: false,
    recovery: "Fetch VoiceOfMerchant status to check whether Google requires verification."
  };
}

export function validateLocalPostPayload(post = {}) {
  const errors = [];
  const warnings = [];
  const topicType = String(post.topicType || "STANDARD").toUpperCase();
  if (!ALLOWED_POST_TYPES.has(topicType)) {
    errors.push(`Unsupported GBP post type "${topicType}". Allowed: STANDARD, EVENT, OFFER, ALERT.`);
  }

  const summary = String(post.summary || post.content || "").trim();
  if (!summary) errors.push("Post summary text is required.");
  if (summary.length > 1500) errors.push("Google Business Post summary cannot exceed 1,500 characters.");
  if (summary.length > 30 && summary === summary.toUpperCase() && /[A-Z]/.test(summary)) {
    warnings.push("Avoid writing the entire post in ALL CAPS; Google may reject spam-like formatting.");
  }

  const body = {
    languageCode: String(post.languageCode || "en").slice(0, 10),
    topicType,
    summary
  };

  if (post.callToAction?.actionType) {
    const actionType = String(post.callToAction.actionType).toUpperCase();
    if (!ALLOWED_CTA_TYPES.has(actionType)) {
      errors.push(`Invalid CTA actionType "${actionType}".`);
    } else if (actionType !== "CALL") {
      const url = String(post.callToAction.url || "").trim();
      if (!url) {
        errors.push(`CTA "${actionType}" requires a valid destination URL.`);
      } else {
        try {
          const parsed = new URL(url);
          if (!["http:", "https:"].includes(parsed.protocol)) errors.push("CTA URL must use http or https.");
          body.callToAction = { actionType, url };
        } catch {
          errors.push("CTA URL is not valid.");
        }
      }
    } else {
      body.callToAction = { actionType: "CALL" };
    }
  }

  const parseDateObj = (val) => {
    if (!val) return null;
    if (typeof val === "object" && val.year && val.month && val.day) return val;
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return null;
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  };

  if (topicType === "EVENT" || topicType === "OFFER") {
    const eventTitle = String(post.event?.title || post.title || "").trim();
    const startDate = parseDateObj(post.event?.schedule?.startDate || post.startDate);
    const endDate = parseDateObj(post.event?.schedule?.endDate || post.endDate || post.startDate);
    if (!eventTitle) {
      errors.push(`${topicType} posts require a title.`);
    }
    if (!startDate) {
      errors.push(`${topicType} posts require a valid start date.`);
    }
    const effectiveEndDate = endDate || startDate;
    if (startDate && effectiveEndDate) {
      const startOrd = startDate.year * 10000 + startDate.month * 100 + startDate.day;
      const endOrd = effectiveEndDate.year * 10000 + effectiveEndDate.month * 100 + effectiveEndDate.day;
      if (endOrd < startOrd) {
        errors.push("End date cannot be earlier than start date.");
      }
    }
    if (eventTitle && startDate) {
      body.event = {
        title: eventTitle.slice(0, 58),
        schedule: {
          startDate,
          endDate: effectiveEndDate,
          ...(post.event?.schedule?.startTime ? { startTime: post.event.schedule.startTime } : {}),
          ...(post.event?.schedule?.endTime ? { endTime: post.event.schedule.endTime } : {})
        }
      };
    }
  }

  if (topicType === "OFFER" && post.offer) {
    const offer = {};
    if (post.offer.couponCode) offer.couponCode = String(post.offer.couponCode).trim().slice(0, 58);
    if (post.offer.redeemOnlineUrl) {
      try {
        const parsed = new URL(post.offer.redeemOnlineUrl);
        if (["http:", "https:"].includes(parsed.protocol)) offer.redeemOnlineUrl = post.offer.redeemOnlineUrl;
        else errors.push("Offer redemption URL must use http or https.");
      } catch {
        errors.push("Offer redemption URL is invalid.");
      }
    }
    if (post.offer.termsConditions) offer.termsConditions = String(post.offer.termsConditions).trim().slice(0, 5000);
    if (Object.keys(offer).length) body.offer = offer;
  }

  if (topicType === "ALERT") {
    body.alertType = String(post.alertType || "COVID_19").toUpperCase();
  }

  const mediaList = Array.isArray(post.media)
    ? post.media
    : (post.mediaUrl ? [{ mediaFormat: post.mediaType === "video" ? "VIDEO" : "PHOTO", sourceUrl: post.mediaUrl }] : []);
  if (mediaList.length) {
    const validatedMedia = [];
    for (const item of mediaList.slice(0, 10)) {
      const sourceUrl = String(item?.sourceUrl || "").trim();
      if (!sourceUrl) continue;
      try {
        const parsed = new URL(sourceUrl);
        if (!["http:", "https:"].includes(parsed.protocol)) {
          errors.push("Post media URL must be a public http(s) URL.");
          continue;
        }
        validatedMedia.push({
          mediaFormat: String(item.mediaFormat || "PHOTO").toUpperCase() === "VIDEO" ? "VIDEO" : "PHOTO",
          sourceUrl
        });
      } catch {
        errors.push("Post media URL is invalid.");
      }
    }
    if (validatedMedia.length) body.media = validatedMedia;
  }

  return { valid: errors.length === 0, errors, warnings, body };
}

export async function listLocalPosts(token, accountId, locationId, { pageSize = 50, pageToken = "" } = {}, request = businessRequest) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const qs = new URLSearchParams({ pageSize: String(Math.min(Math.max(Number(pageSize) || 50, 1), 100)) });
  if (pageToken) qs.set("pageToken", String(pageToken));
  const data = await request("business", `${basePath}/localPosts?${qs.toString()}`, token);
  return {
    localPosts: data.localPosts || [],
    nextPageToken: data.nextPageToken || null
  };
}

export async function createLocalPost(token, accountId, locationId, post, request = businessRequest) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const validation = validateLocalPostPayload(post);
  if (!validation.valid) {
    throw Object.assign(new Error(validation.errors[0]), {
      status: 400,
      code: "validation_error",
      errors: validation.errors
    });
  }
  const created = await request("business", `${basePath}/localPosts`, token, {
    method: "POST",
    body: validation.body,
    timeoutMs: 20000
  });
  return { post: created, warnings: validation.warnings };
}

export async function patchLocalPost(token, postName, post, updateMask, request = businessRequest) {
  const cleanName = String(postName || "").trim();
  if (!/^accounts\/\d+\/locations\/\d+\/localPosts\/[a-zA-Z0-9_-]+$/.test(cleanName)) {
    throw Object.assign(new Error("Invalid localPost resource name."), { status: 400, code: "validation_error" });
  }
  const mask = Array.isArray(updateMask) ? updateMask.join(",") : String(updateMask || "summary").trim();
  const qs = new URLSearchParams({ updateMask: mask });
  return request("business", `/${cleanName}?${qs.toString()}`, token, { method: "PATCH", body: post });
}

export async function deleteLocalPost(token, postName, request = businessRequest) {
  const cleanName = String(postName || "").trim();
  if (!/^accounts\/\d+\/locations\/\d+\/localPosts\/[a-zA-Z0-9_-]+$/.test(cleanName)) {
    throw Object.assign(new Error("Invalid localPost resource name."), { status: 400, code: "validation_error" });
  }
  return request("business", `/${cleanName}`, token, { method: "DELETE" });
}

export async function listLocationReviews(
  token,
  accountId,
  locationId,
  { pageSize = 50, pageToken = "", orderBy = "updateTime desc" } = {},
  request = businessRequest
) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const qs = new URLSearchParams({
    pageSize: String(Math.min(Math.max(Number(pageSize) || 50, 1), 50))
  });
  if (pageToken) qs.set("pageToken", String(pageToken));
  if (orderBy && /^[a-zA-Z0-9_ ]+$/.test(orderBy)) {
    qs.set("orderBy", orderBy);
  }
  const data = await request("business", `${basePath}/reviews?${qs.toString()}`, token);
  return {
    reviews: data.reviews || [],
    averageRating: data.averageRating ?? null,
    totalReviewCount: data.totalReviewCount ?? (data.reviews?.length || 0),
    nextPageToken: data.nextPageToken || null
  };
}

export async function replyToReview(token, accountId, locationId, reviewId, comment, request = businessRequest) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const cleanReviewId = String(reviewId || "").split("/").pop();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanReviewId || "")) {
    throw Object.assign(new Error("Invalid Google review ID."), { status: 400, code: "validation_error" });
  }
  const text = String(comment || "").trim();
  if (!text) throw Object.assign(new Error("Review reply comment is required."), { status: 400, code: "validation_error" });
  if (text.length > 4096) throw Object.assign(new Error("Review reply cannot exceed 4,096 characters."), { status: 400, code: "validation_error" });
  return request("business", `${basePath}/reviews/${cleanReviewId}/reply`, token, {
    method: "PUT",
    body: { comment: text }
  });
}

export async function deleteReviewReply(token, accountId, locationId, reviewId, request = businessRequest) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const cleanReviewId = String(reviewId || "").split("/").pop();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanReviewId || "")) {
    throw Object.assign(new Error("Invalid Google review ID."), { status: 400, code: "validation_error" });
  }
  return request("business", `${basePath}/reviews/${cleanReviewId}/reply`, token, { method: "DELETE" });
}

export async function listLocationMedia(token, accountId, locationId, { pageSize = 50, pageToken = "" } = {}, request = businessRequest) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const qs = new URLSearchParams({ pageSize: String(Math.min(Math.max(Number(pageSize) || 50, 1), 100)) });
  if (pageToken) qs.set("pageToken", String(pageToken));
  const data = await request("business", `${basePath}/media?${qs.toString()}`, token);
  return {
    mediaItems: data.mediaItems || [],
    totalMediaItemCount: data.totalMediaItemCount ?? (data.mediaItems?.length || 0),
    nextPageToken: data.nextPageToken || null
  };
}

export async function createLocationMedia(token, accountId, locationId, { sourceUrl, mediaFormat = "PHOTO", category = "ADDITIONAL", description = "" }, request = businessRequest) {
  const basePath = buildV4LocationPath(accountId, locationId);
  const url = String(sourceUrl || "").trim();
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("invalid");
  } catch {
    throw Object.assign(new Error("A valid public http(s) media URL is required."), { status: 400, code: "validation_error" });
  }
  return request("business", `${basePath}/media`, token, {
    method: "POST",
    body: {
      mediaFormat: String(mediaFormat).toUpperCase() === "VIDEO" ? "VIDEO" : "PHOTO",
      locationAssociation: { category: String(category || "ADDITIONAL").toUpperCase() },
      sourceUrl: url,
      ...(description ? { description: String(description).trim().slice(0, 500) } : {})
    }
  });
}

export async function deleteLocationMedia(token, mediaName, request = businessRequest) {
  const cleanName = String(mediaName || "").trim();
  if (!/^accounts\/\d+\/locations\/\d+\/media\/[a-zA-Z0-9_-]+$/.test(cleanName)) {
    throw Object.assign(new Error("Invalid Google media resource name."), { status: 400, code: "validation_error" });
  }
  return request("business", `/${cleanName}`, token, { method: "DELETE" });
}

function toYmdParts(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) throw new Error("Invalid performance date.");
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export async function fetchLocationPerformance(
  token,
  locationId,
  { startDate, endDate, metrics = DEFAULT_PERFORMANCE_METRICS } = {},
  request = businessRequest
) {
  const loc = normalizeLocationResource(locationId);
  const end = endDate ? toYmdParts(endDate) : toYmdParts(new Date(Date.now() - 2 * 86400000));
  const start = startDate ? toYmdParts(startDate) : toYmdParts(new Date(Date.now() - 32 * 86400000));

  const qs = new URLSearchParams();
  for (const metric of metrics) {
    qs.append("dailyMetrics", String(metric));
  }
  qs.set("dailyRange.start_date.year", String(start.year));
  qs.set("dailyRange.start_date.month", String(start.month));
  qs.set("dailyRange.start_date.day", String(start.day));
  qs.set("dailyRange.end_date.year", String(end.year));
  qs.set("dailyRange.end_date.month", String(end.month));
  qs.set("dailyRange.end_date.day", String(end.day));

  const data = await request("performance", `/${loc}:fetchMultiDailyMetricsTimeSeries?${qs.toString()}`, token);

  const totals = {};
  const seriesByMetric = {};
  const dailyMap = new Map();

  for (const multi of data.multiDailyMetricTimeSeries || []) {
    for (const item of multi.dailyMetricTimeSeries || []) {
      const metric = item.dailyMetric;
      const points = [];
      let sum = 0;
      for (const dv of item.timeSeries?.datedValues || []) {
        const dt = dv.date;
        if (!dt) continue;
        const isoDate = `${dt.year}-${String(dt.month).padStart(2, "0")}-${String(dt.day).padStart(2, "0")}`;
        const val = Number(dv.value || 0);
        sum += val;
        points.push({ date: isoDate, value: val });
        const row = dailyMap.get(isoDate) || { date: isoDate };
        row[metric] = val;
        dailyMap.set(isoDate, row);
      }
      totals[metric] = sum;
      seriesByMetric[metric] = points;
    }
  }

  const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const searchImpressions =
    (totals.BUSINESS_IMPRESSIONS_DESKTOP_SEARCH || 0) +
    (totals.BUSINESS_IMPRESSIONS_MOBILE_SEARCH || 0);
  const mapsImpressions =
    (totals.BUSINESS_IMPRESSIONS_DESKTOP_MAPS || 0) +
    (totals.BUSINESS_IMPRESSIONS_MOBILE_MAPS || 0);

  return {
    locationId: loc,
    range: { start, end },
    totals: {
      ...totals,
      SEARCH_IMPRESSIONS: searchImpressions,
      MAPS_IMPRESSIONS: mapsImpressions,
      TOTAL_IMPRESSIONS: searchImpressions + mapsImpressions
    },
    seriesByMetric,
    daily,
    reportingDelayNote: "Google Business Profile Performance metrics typically lag by 24–72 hours."
  };
}

export async function fetchSearchKeywords(
  token,
  locationId,
  { startMonth, endMonth, pageSize = 25, pageToken = "" } = {},
  request = businessRequest
) {
  const loc = normalizeLocationResource(locationId);
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const start = startMonth || { year: prev.getUTCFullYear(), month: prev.getUTCMonth() + 1 };
  const end = endMonth || { year: prev.getUTCFullYear(), month: prev.getUTCMonth() + 1 };

  const qs = new URLSearchParams({
    "monthlyRange.start_month.year": String(start.year),
    "monthlyRange.start_month.month": String(start.month),
    "monthlyRange.end_month.year": String(end.year),
    "monthlyRange.end_month.month": String(end.month),
    pageSize: String(Math.min(Math.max(Number(pageSize) || 25, 1), 100))
  });
  if (pageToken) qs.set("pageToken", String(pageToken));

  const data = await request("performance", `/${loc}/searchkeywords/impressions/monthly?${qs.toString()}`, token);
  return {
    keywords: (data.searchKeywordsCounts || []).map((k) => ({
      keyword: k.searchKeyword,
      impressions: Number(k.insightsValue?.value ?? k.insightsValue?.threshold ?? 0),
      isThreshold: Boolean(k.insightsValue?.threshold && !k.insightsValue?.value)
    })),
    nextPageToken: data.nextPageToken || null
  };
}

export async function getNotificationSetting(token, accountId, request = businessRequest) {
  const account = normalizeAccountResource(accountId);
  return request("notifications", `/${account}/notificationSetting`, token);
}

export async function updateNotificationSetting(token, accountId, { pubsubTopic = "", notificationTypes = [] }, request = businessRequest) {
  const account = normalizeAccountResource(accountId);
  const qs = new URLSearchParams({ updateMask: "pubsubTopic,notificationTypes" });
  return request("notifications", `/${account}/notificationSetting?${qs.toString()}`, token, {
    method: "PATCH",
    body: {
      name: `${account}/notificationSetting`,
      pubsubTopic: String(pubsubTopic || "").trim(),
      notificationTypes: Array.isArray(notificationTypes) ? notificationTypes : []
    }
  });
}

// ── Google Business Profile Q&A API (mybusinessqanda.googleapis.com/v1) ──────
function normalizeQuestionResource(locationId, questionIdOrName) {
  const loc = normalizeLocationResource(locationId);
  const raw = String(questionIdOrName || "").trim();
  if (!raw) {
    throw Object.assign(new Error("Question ID is required."), { status: 400, code: "validation_error" });
  }
  if (/^locations\/\d+\/questions\/[A-Za-z0-9._-]+$/.test(raw)) {
    if (!raw.startsWith(`${loc}/questions/`)) {
      throw Object.assign(new Error("Question does not belong to the authorized location."), { status: 403, code: "forbidden" });
    }
    return raw;
  }
  if (/^[A-Za-z0-9._-]+$/.test(raw)) {
    return `${loc}/questions/${raw}`;
  }
  throw Object.assign(new Error("Invalid Google Business Q&A resource name."), { status: 400, code: "validation_error" });
}

export async function listLocationQuestions(
  token,
  locationId,
  { pageSize = 20, pageToken = "", answersPerQuestion = 5, orderBy = "updateTime desc" } = {},
  request = businessRequest
) {
  const loc = normalizeLocationResource(locationId);
  const qs = new URLSearchParams({
    pageSize: String(Math.min(Math.max(Number(pageSize) || 20, 1), 50)),
    answersPerQuestion: String(Math.min(Math.max(Number(answersPerQuestion) || 5, 0), 10)),
    orderBy: String(orderBy || "updateTime desc")
  });
  if (pageToken) qs.set("pageToken", String(pageToken));
  const data = await request("qanda", `/${loc}/questions?${qs.toString()}`, token);
  const questions = (data.questions || []).map((q) => {
    const topAnswers = Array.isArray(q.topAnswers) ? q.topAnswers : [];
    const ownerAnswer = topAnswers.find((a) => String(a?.author?.type || "").toUpperCase() === "MERCHANT") || null;
    return {
      name: q.name,
      questionId: String(q.name || "").split("/").pop(),
      text: String(q.text || ""),
      authorName: q.author?.displayName || "Google User",
      authorType: q.author?.type || "REGULAR_USER",
      upvoteCount: Number(q.upvoteCount || 0),
      totalAnswerCount: Number(q.totalAnswerCount || topAnswers.length),
      createTime: q.createTime || null,
      updateTime: q.updateTime || null,
      answeredByOwner: Boolean(ownerAnswer),
      ownerAnswer: ownerAnswer
        ? {
            name: ownerAnswer.name,
            text: ownerAnswer.text || "",
            updateTime: ownerAnswer.updateTime || ownerAnswer.createTime || null
          }
        : null,
      topAnswers: topAnswers.map((a) => ({
        name: a.name,
        text: a.text || "",
        authorName: a.author?.displayName || "User",
        authorType: a.author?.type || "REGULAR_USER",
        upvoteCount: Number(a.upvoteCount || 0),
        updateTime: a.updateTime || a.createTime || null
      }))
    };
  });
  return {
    questions,
    totalSize: Number(data.totalSize ?? questions.length),
    nextPageToken: data.nextPageToken || null
  };
}

export async function createLocationQuestion(token, locationId, text, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  const clean = String(text || "").trim();
  if (clean.length < 5 || clean.length > 4000) {
    throw Object.assign(new Error("Question text must be between 5 and 4,000 characters."), {
      status: 400,
      code: "validation_error"
    });
  }
  return request("qanda", `/${loc}/questions`, token, {
    method: "POST",
    body: { text: clean }
  });
}

export async function upsertQuestionAnswer(token, locationId, questionIdOrName, answerText, request = businessRequest) {
  const questionName = normalizeQuestionResource(locationId, questionIdOrName);
  const clean = String(answerText || "").trim();
  if (clean.length < 2 || clean.length > 4000) {
    throw Object.assign(new Error("Answer text must be between 2 and 4,000 characters."), {
      status: 400,
      code: "validation_error"
    });
  }
  return request("qanda", `/${questionName}/answers:upsert`, token, {
    method: "POST",
    body: { answer: { text: clean } }
  });
}

export async function deleteQuestionAnswer(token, locationId, questionIdOrName, request = businessRequest) {
  const questionName = normalizeQuestionResource(locationId, questionIdOrName);
  return request("qanda", `/${questionName}/answers:delete`, token, { method: "DELETE" });
}

export async function deleteLocationQuestion(token, locationId, questionIdOrName, request = businessRequest) {
  const questionName = normalizeQuestionResource(locationId, questionIdOrName);
  return request("qanda", `/${questionName}`, token, { method: "DELETE" });
}

// ── Google Place Actions / Booking & Action Links API ────────────────────────
export async function listPlaceActionLinks(
  token,
  locationId,
  { pageSize = 50, pageToken = "" } = {},
  request = businessRequest
) {
  const loc = normalizeLocationResource(locationId);
  const qs = new URLSearchParams({
    pageSize: String(Math.min(Math.max(Number(pageSize) || 50, 1), 100))
  });
  if (pageToken) qs.set("pageToken", String(pageToken));
  const data = await request("placeActions", `/${loc}/placeActionLinks?${qs.toString()}`, token);
  return {
    placeActionLinks: (data.placeActionLinks || []).map((link) => ({
      name: link.name,
      linkId: String(link.name || "").split("/").pop(),
      placeActionType: link.placeActionType || "APPOINTMENT",
      uri: link.uri || "",
      isPreferred: Boolean(link.isPreferred),
      providerType: link.providerType || "MERCHANT",
      createTime: link.createTime || null,
      updateTime: link.updateTime || null
    })),
    nextPageToken: data.nextPageToken || null
  };
}

export async function createPlaceActionLink(
  token,
  locationId,
  { placeActionType = "APPOINTMENT", uri = "", isPreferred = true } = {},
  request = businessRequest
) {
  const loc = normalizeLocationResource(locationId);
  const type = String(placeActionType || "").trim().toUpperCase();
  if (!ALLOWED_PLACE_ACTION_TYPES.has(type)) {
    throw Object.assign(
      new Error(`Unsupported Place Action type "${type}". Supported: ${Array.from(ALLOWED_PLACE_ACTION_TYPES).join(", ")}.`),
      { status: 400, code: "validation_error" }
    );
  }
  const cleanUri = String(uri || "").trim();
  let parsed;
  try {
    parsed = new URL(cleanUri);
  } catch {
    throw Object.assign(new Error("A valid HTTPS booking or action URL is required."), {
      status: 400,
      code: "validation_error"
    });
  }
  if (parsed.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(parsed.hostname)) {
    throw Object.assign(new Error("Action link must use a public HTTPS URL."), {
      status: 400,
      code: "validation_error"
    });
  }
  return request("placeActions", `/${loc}/placeActionLinks`, token, {
    method: "POST",
    body: {
      placeActionType: type,
      uri: parsed.toString(),
      isPreferred: Boolean(isPreferred)
    }
  });
}

export async function deletePlaceActionLink(token, locationId, linkNameOrId, request = businessRequest) {
  const loc = normalizeLocationResource(locationId);
  const raw = String(linkNameOrId || "").trim();
  let fullName = "";
  if (/^locations\/\d+\/placeActionLinks\/[A-Za-z0-9._-]+$/.test(raw)) {
    if (!raw.startsWith(`${loc}/placeActionLinks/`)) {
      throw Object.assign(new Error("Place action link does not belong to the authorized location."), {
        status: 403,
        code: "forbidden"
      });
    }
    fullName = raw;
  } else if (/^[A-Za-z0-9._-]+$/.test(raw)) {
    fullName = `${loc}/placeActionLinks/${raw}`;
  } else {
    throw Object.assign(new Error("Invalid place action link resource name."), {
      status: 400,
      code: "validation_error"
    });
  }
  return request("placeActions", `/${fullName}`, token, { method: "DELETE" });
}

// ── Deterministic Local SEO & Profile Power Scorecard ────────────────────────
export function buildLocalSeoScorecard({
  location = null,
  reviews = [],
  posts = [],
  questions = [],
  actionLinks = []
} = {}) {
  if (!location) {
    return { overallScore: 0, grade: "N/A", checks: [], summary: "Select a location to calculate its Local SEO scorecard." };
  }
  const locReviews = reviews.filter((r) => !location.locationId || r.locationId === location.locationId);
  const locPosts = posts.filter((p) => !location.locationId || p.locationId === location.locationId);
  const answeredReviews = locReviews.filter((r) => r.replied || r.reviewReply?.comment).length;
  const replyRate = locReviews.length ? Math.round((answeredReviews / locReviews.length) * 100) : 100;
  const recentCutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const hasRecentPost = locPosts.some((p) => {
    const ts = Date.parse(p.createTime || p.publishedAt || "");
    return Number.isFinite(ts) && ts >= recentCutoff;
  });
  const descriptionLen = String(location.description || location.profile?.description || "").trim().length;
  const hasHours = Boolean(location.regularHours?.periods?.length);
  const hasPhone = Boolean(location.primaryPhone || location.phone || location.phoneNumbers?.primaryPhone);
  const hasWebsite = Boolean(location.websiteUri || location.website);
  const hasCategory = Boolean(location.primaryCategory || location.category || location.categories?.primaryCategory);
  const unansweredQa = questions.filter((q) => !q.answeredByOwner).length;

  const checks = [
    {
      id: "verification",
      label: "Google Verification Authority",
      weight: 20,
      passed: Boolean(location.verified || location.status === "verified"),
      detail: location.verified ? "Profile is verified on Google Search & Maps." : `Current status: ${location.statusLabel || location.status || "Unverified"}. Complete verification first.`,
      targetTab: "verification"
    },
    {
      id: "core_nap",
      label: "Core NAP & Category Completeness",
      weight: 20,
      passed: hasPhone && hasWebsite && hasCategory && hasHours,
      detail: [
        !hasCategory ? "Missing primary category" : null,
        !hasPhone ? "Missing primary phone" : null,
        !hasWebsite ? "Missing website URL" : null,
        !hasHours ? "Missing regular hours" : null
      ].filter(Boolean).join(" · ") || "Primary category, phone, website, and business hours are populated.",
      targetTab: "editor"
    },
    {
      id: "description",
      label: "Rich Business Description (250+ chars)",
      weight: 15,
      passed: descriptionLen >= 250,
      detail: descriptionLen >= 250
        ? `Description is ${descriptionLen} characters (well-optimized within Google's 750-char limit).`
        : `Description is ${descriptionLen} characters. Expand to 250–750 characters with real services and service area.`,
      targetTab: "editor"
    },
    {
      id: "review_response",
      label: "Customer Review Response Rate (>= 80%)",
      weight: 20,
      passed: replyRate >= 80,
      detail: locReviews.length
        ? `${answeredReviews}/${locReviews.length} reviews answered (${replyRate}%).`
        : "No reviews synced yet — encourage customers to leave authentic feedback.",
      targetTab: "reviews"
    },
    {
      id: "post_freshness",
      label: "Active Google Business Posts (Last 14 Days)",
      weight: 10,
      passed: hasRecentPost,
      detail: hasRecentPost
        ? "A live Google Business post was published in the last 14 days."
        : "No recent post in the last 14 days. Publish an Update, Offer, or Event to keep your listing active.",
      targetTab: "posts"
    },
    {
      id: "qa_coverage",
      label: "Google Q&A Coverage",
      weight: 8,
      passed: questions.length > 0 && unansweredQa === 0,
      detail: questions.length === 0
        ? "No Q&A entries yet. Seed 3–5 common customer FAQs directly on your Google listing."
        : unansweredQa > 0
          ? `${unansweredQa} customer question(s) awaiting an official owner answer.`
          : `All ${questions.length} Q&A question(s) have an official owner answer.`,
      targetTab: "growth"
    },
    {
      id: "action_links",
      label: "Direct Booking / Action Links",
      weight: 7,
      passed: actionLinks.length > 0,
      detail: actionLinks.length > 0
        ? `${actionLinks.length} official Place Action link(s) configured (Booking / Appointment / Order).`
        : "No booking, appointment, or order action links configured yet.",
      targetTab: "growth"
    }
  ];

  const overallScore = checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0);
  const grade = overallScore >= 90 ? "A+" : overallScore >= 80 ? "A" : overallScore >= 65 ? "B" : overallScore >= 50 ? "C" : "Needs Work";

  return {
    locationId: location.locationId,
    locationTitle: location.title,
    overallScore,
    grade,
    passedCount: checks.filter((c) => c.passed).length,
    totalChecks: checks.length,
    checks,
    note: "Calculated strictly from your verified profile fields, synced reviews, posts, Q&A, and action links. Google Maps ranking itself is controlled exclusively by Google."
  };
}
