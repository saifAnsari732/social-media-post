import clientPromise from "./mongodb";
import crypto from "crypto";
import { workspaceAccess } from "./billing/accessPolicy.mjs";
import { organizationScope } from "./security/organizationScope.mjs";
import { hashPasswordArgon2id, verifyPassword, validatePasswordPolicy } from "./security/password";
import { encryptAccountTokens, decryptAccountTokens } from "./security/socialIntegration";
import { encryptSecret, decryptSecret } from "./security/crypto";
import { ensureUserOrganization } from "./security/tenant";
import { normalizeRole, isPlatformAdminRole, ROLES } from "./security/rbac";
import { sanitizeUser } from "./security/userSanitizer.mjs";

async function getDb() {
  const client = await clientPromise;
  return client.db("postfly");
}

export function hashPassword(password) {
  if (!password) return "";
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

export async function addSystemLog(logData) {
  try {
    const db = await getDb();
    const newLog = {
      logId: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: logData.timestamp || new Date().toISOString(),
      type: logData.type || "SYSTEM_EVENT",
      level: logData.level || "INFO",
      source: logData.source || "System",
      message: logData.message || "Event recorded",
      details: logData.details || {}
    };
    await db.collection("system_logs").insertOne(newLog);
    return newLog;
  } catch (err) {
    console.error("Failed to insert system log:", err);
  }
}

export const SUPER_ADMIN_EMAIL = "ansarisaifuddin732@gmail.com";
export const SUPER_ADMIN_ID = "eb994f0c8e6f7fb4c2629561";

export function isAdminUser(user, userId = null) {
  const uid = userId || user?.userId;
  if (uid === SUPER_ADMIN_ID || uid === "super_admin") return true;
  if (user?.role && isPlatformAdminRole(user.role)) return true;
  const emailLower = (user?.email || "").toLowerCase().trim();
  return emailLower === SUPER_ADMIN_EMAIL;
}

export async function registerUser({ name, email, password }) {
  const db = await getDb();
  const cleanEmail = (email || "").toLowerCase().trim();
  const cleanName = (name || "").trim();

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("A valid email address is required.");
  }
  if (!cleanName || cleanName.length < 2) {
    throw new Error("Full name must be at least 2 characters.");
  }

  const policy = validatePasswordPolicy(password, { email: cleanEmail, name: cleanName });
  if (!policy.valid) {
    throw new Error(policy.errors[0]);
  }

  const existing = await db.collection("users").findOne({ email: cleanEmail });
  if (existing) {
    throw new Error("An account with this email already exists. Please Sign In instead!");
  }

  const userId = `usr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
  // Platform privileges must be provisioned by an authorized administrator.
  const isSuperAdmin = false;

  const role = isSuperAdmin ? ROLES.SUPER_ADMIN : ROLES.ORG_OWNER;
  const plan = isSuperAdmin ? "Super Admin (Unrestricted)" : "5-Day Trial";
  const passwordHash = await hashPasswordArgon2id(password);

  const newUser = {
    userId,
    name: cleanName,
    email: cleanEmail,
    role,
    plan,
    status: "Active",
    emailVerified: false,
    mfaEnabled: false,
    passwordHash,
    passwordAlgo: "argon2id",
    trialStartDate: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString()
  };

  await db.collection("users").insertOne(newUser);
  const orgContext = await ensureUserOrganization(newUser);
  newUser.organizationId = orgContext?.organization?.organizationId || null;
  newUser.workspaceId = orgContext?.workspace?.workspaceId || null;

  await addSystemLog({
    type: "USER_REGISTERED",
    level: "SUCCESS",
    source: "Authentication Service",
    message: `New user account registered: ${cleanName} (${cleanEmail}) as [${role.toUpperCase()}]`,
    details: { userId, email: cleanEmail, role, plan, organizationId: newUser.organizationId }
  });

  const safeUser = sanitizeUser(newUser);
  return safeUser;
}

export async function authenticateUser({ email, password }) {
  const db = await getDb();
  const cleanEmail = (email || "").toLowerCase().trim();

  if (!cleanEmail) throw new Error("Email address is required.");
  if (!password) throw new Error("Password is required.");

  const user = await db.collection("users").findOne({ email: cleanEmail });

  if (!user) {
    throw new Error("Invalid email or password.");
  }
  if (user.firebaseUid && !isPlatformAdminRole(user.role)) {
    throw new Error("Use Firebase sign-in for this account.");
  }

  if (user.status === "Blocked" || user.status === "Suspended") {
    throw new Error(`Your account has been ${user.status.toLowerCase()} by the administrator. Please contact support.`);
  }

  if (!user.passwordHash) {
    throw new Error("Password login is not configured for this account. Please reset your password.");
  }

  const verification = await verifyPassword(password, user.passwordHash);
  if (!verification.valid) {
    throw new Error("Invalid email or password.");
  }

  const updateFields = {
    lastLoginAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  // Transparently upgrade legacy SHA-256 hashes to Argon2id on successful login
  if (verification.needsRehash) {
    updateFields.passwordHash = await hashPasswordArgon2id(password);
    updateFields.passwordAlgo = "argon2id";
  }

  await db.collection("users").updateOne({ email: cleanEmail }, { $set: updateFields });

  const updatedUser = await db.collection("users").findOne({ email: cleanEmail });
  const orgContext = await ensureUserOrganization(updatedUser);

  await addSystemLog({
    type: "AUTH_SESSION",
    level: "INFO",
    source: "Identity Gateway",
    message: `User session authenticated for ${updatedUser.name || cleanEmail} (${normalizeRole(updatedUser.role)})`,
    details: { email: cleanEmail, userId: updatedUser.userId, role: normalizeRole(updatedUser.role), organizationId: orgContext?.organization?.organizationId }
  });

  const safeUser = sanitizeUser(updatedUser);
  return {
    ...safeUser,
    organizationId: orgContext?.organization?.organizationId || safeUser.organizationId || null,
    workspaceId: orgContext?.workspace?.workspaceId || safeUser.workspaceId || null
  };
}

export async function findUserByEmail(email) {
  const db = await getDb();
  const cleanEmail = (email || "").toLowerCase().trim();
  if (!cleanEmail) return null;
  const user = await db.collection("users").findOne({ email: cleanEmail });
  if (!user) return null;
  const safeUser = sanitizeUser(user);
  return safeUser;
}

export async function resetPasswordByEmail({ email, newPassword, allowFirebaseLinked = false }) {
  const db = await getDb();
  const cleanEmail = (email || "").toLowerCase().trim();
  if (!cleanEmail) throw new Error("Email address is required.");

  const policy = validatePasswordPolicy(newPassword, { email: cleanEmail });
  if (!policy.valid) {
    throw new Error(policy.errors[0]);
  }

  const user = await db.collection("users").findOne({ email: cleanEmail });
  if (!user) {
    throw new Error("No account found with this email address.");
  }
  if (user.firebaseUid && !allowFirebaseLinked) {
    throw new Error("Use Firebase password reset for this account.");
  }

  const passwordHash = await hashPasswordArgon2id(newPassword);
  await db.collection("users").updateOne(
    { email: cleanEmail },
    { $set: { passwordHash, passwordAlgo: "argon2id", updatedAt: new Date().toISOString() } }
  );

  // Revoke all existing sessions & refresh tokens on password reset
  const revokeIso = new Date().toISOString();
  await Promise.all([
    db.collection("sessions").updateMany(
      { userId: user.userId, revokedAt: null },
      { $set: { revokedAt: revokeIso, revokeReason: "PASSWORD_RESET" } }
    ),
    db.collection("refresh_tokens").updateMany(
      { userId: user.userId, revokedAt: null },
      { $set: { revokedAt: revokeIso, revokeReason: "PASSWORD_RESET" } }
    )
  ]);

  await addSystemLog({
    type: "PASSWORD_RESET",
    level: "SUCCESS",
    source: "Authentication Service",
    message: `Password reset successfully for ${user.name || cleanEmail} (all active sessions revoked)`,
    details: { email: cleanEmail, userId: user.userId }
  });

  return { success: true, message: "Password updated successfully." };
}

// ── USERS ──
export async function upsertUser(user) {
  const db = await getDb();
  
  const emailLower = (user.email || "").toLowerCase().trim();
  const isSuperAdmin = emailLower === SUPER_ADMIN_EMAIL;

  const existingUser = await db.collection("users").findOne({ email: emailLower });
  // Privileges must be assigned by an authorized administrator, never inferred from email literal.
  const role = existingUser?.role || "user";
  const plan = existingUser?.plan || user.plan || "5-Day Trial";
  const trialStartDate = existingUser?.trialStartDate || user.trialStartDate || new Date().toISOString();

  const userDoc = {
    ...user,
    email: emailLower,
    role,
    plan,
    trialStartDate,
    updatedAt: new Date().toISOString()
  };

  await db.collection("users").updateOne(
    { email: emailLower },
    { $set: userDoc },
    { upsert: true }
  );
  return db.collection("users").findOne({ email: emailLower });
}

export async function getUserById(userId) {
  if (!userId) return null;
  const db = await getDb();

  const user = await db.collection("users").findOne({
    $or: [{ userId }, { email: String(userId).toLowerCase() }] 
  });
  return sanitizeUser(user);
}

export function isUserTrialExpired(user) {
  return !workspaceAccess(user, Date.now(), Boolean(user && isPlatformAdminRole(user.role))).allowed;
}

export async function updateUserPlan(userId, planName, transactionDetails = {}) {
  const db = await getDb();
  const cleanId = String(userId || "").trim();
  const user = await db.collection("users").findOne({ 
    $or: [{ userId: cleanId }, { email: cleanId.toLowerCase() }] 
  });

  const isPro = planName.toLowerCase().includes("pro") || planName.toLowerCase().includes("unlimited");
  const isGrowth = planName.toLowerCase().includes("growth");
  const baseMonthlyPrice = isPro ? 7999 : isGrowth ? 4999 : 2999;

  const cycle = transactionDetails.billingCycle || "monthly";
  const defaultOriginal = baseMonthlyPrice * (cycle === "yearly" ? 12 : cycle === "quarterly" ? 3 : 1);

  const originalAmount = transactionDetails.originalAmount !== undefined && transactionDetails.originalAmount > 0 
    ? transactionDetails.originalAmount 
    : defaultOriginal;

  const amountPaid = transactionDetails.amountPaid !== undefined 
    ? transactionDetails.amountPaid 
    : originalAmount;

  const discountAmount = transactionDetails.discountAmount !== undefined 
    ? transactionDetails.discountAmount 
    : Math.max(0, originalAmount - amountPaid);

  const durationDays = cycle === "yearly" ? 365 : cycle === "quarterly" ? 90 : 30;

  const userEmail = (user?.email || cleanId).toLowerCase();

  // Update ALL user documents matching userId OR email
  await db.collection("users").updateMany(
    { 
      $or: [
        { userId: cleanId }, 
        { email: userEmail },
        { email: cleanId.toLowerCase() }
      ] 
    },
    { 
      $set: { 
        plan: planName,
        isPaid: true,
        trialStartDate: null,      // Remove trial status completely!
        isTrialExpired: false,
        planPurchasedAt: new Date().toISOString(),
        planExpiresAt: new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString(),
        planUpdatedAt: new Date().toISOString()
      } 
    }
  );

  // Record transaction in billing_history collection with full invoice details for Admin & User
  if (transactionDetails.orderId || transactionDetails.paymentId) {
    const invoiceId = `INV-${new Date().getFullYear()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    
    await db.collection("billing_history").insertOne({
      invoiceId,
      userId: cleanId,
      organizationId: transactionDetails.organizationId || user?.organizationId || null,
      userName: user?.name || cleanId.split("@")[0] || "Subscriber",
      userEmail: userEmail,
      planName,
      billingCycle: cycle,
      originalAmount,
      discountAmount,
      amountPaid,
      couponCode: transactionDetails.couponCode || "NONE",
      paymentId: transactionDetails.paymentId || `pay_${Date.now().toString().slice(-8)}`,
      orderId: transactionDetails.orderId || `order_${Date.now().toString().slice(-8)}`,
      paymentMethod: transactionDetails.paymentMethod || "Razorpay (Online Payment)",
      status: "PAID",
      createdAt: new Date().toISOString(),
      billingAddress: transactionDetails.billingAddress || "India"
    });
  }

  return db.collection("users").findOne({ 
    $or: [{ userId: cleanId }, { email: userEmail }] 
  });
}

export async function adminUpdateUser(userId, updates) {
  const db = await getDb();
  if (await db.collection("users").findOne({userId,deletionPending:true})) throw new Error("Client deletion is pending.");
  await db.collection("users").updateOne(
    { userId, deletionPending: {$ne:true} },
    { 
      $set: { 
        ...updates,
        updatedAt: new Date().toISOString()
      } 
    }
  );
  return db.collection("users").findOne({ userId });
}

export async function getUserBillingHistory(userId) {
  if (!userId) return [];
  const db = await getDb();
  const clean = String(userId).trim();
  const cleanLower = clean.toLowerCase();
  return db.collection("billing_history").find({
    $or: [
      { userId: clean },
      { userId: cleanLower },
      { userEmail: cleanLower }
    ]
  }).sort({ createdAt: -1 }).toArray();
}

export async function getAllInvoices() {
  const db = await getDb();
  return db.collection("billing_history").find({}).sort({ createdAt: -1 }).toArray();
}

export async function getAllUsers() {
  const db = await getDb();
  const users = await db.collection("users").find({}).sort({ createdAt: -1 }).toArray();

  const withCounts = await Promise.all(
    users.map(async (u) => {
      const [accountsCount, postsCount] = await Promise.all([
        db.collection("accounts").countDocuments({ 
          $or: [{ userId: u.userId }, { userId: String(u.userId) }] 
        }),
        db.collection("posts").countDocuments({ 
          $or: [{ userId: u.userId }, { userId: String(u.userId) }] 
        })
      ]);
      const safeU = sanitizeUser(u);
      return {
        ...safeU,
        accountsCount,
        postsCount
      };
    })
  );
  return withCounts;
}

export async function adminCreateUser(userData) {
  const db = await getDb();
  const userId = `usr_${Date.now().toString(36)}`;
  const emailLower = (userData.email || "").toLowerCase().trim();
  const newUser = {
    userId,
    name: userData.name || "New Tenant",
    email: emailLower,
    role: userData.role || "user",
    plan: userData.plan || "5-Day Trial",
    status: userData.status || "Active",
    trialStartDate: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  await db.collection("users").insertOne(newUser);
  return newUser;
}

export async function adminDeleteUser(userId) {
  const db = await getDb();
  await Promise.all([
    db.collection("users").deleteOne({ userId }),
    db.collection("accounts").deleteMany({ userId }),
    db.collection("posts").deleteMany({ userId })
  ]);
  return { success: true };
}

export async function getAdminStats() {
  const db = await getDb();
  const [totalUsers, totalPosts, totalAccounts, totalRules, totalCoupons, paidUsersCount] = await Promise.all([
    db.collection("users").countDocuments(),
    db.collection("posts").countDocuments(),
    db.collection("accounts").countDocuments(),
    db.collection("rules").countDocuments(),
    db.collection("coupons").countDocuments({ status: "active" }),
    db.collection("users").countDocuments({ 
      plan: { $nin: ["5-Day Trial", "Starter Free", "trial", null, ""] } 
    })
  ]);

  return {
    totalUsers,
    totalPosts,
    totalAccounts,
    totalRules,
    activeCoupons: totalCoupons,
    paidUsers: paidUsersCount
  };
}

// ── COUPONS & DISCOUNTS ──

export async function getAllCoupons() {
  const db = await getDb();
  return db.collection("coupons").find({}).sort({ createdAt: -1 }).toArray();
}

export async function createCoupon(couponData) {
  const db = await getDb();
  const code = (couponData.code || "").toUpperCase().trim().replace(/[^A-Z0-9_-]/g, "");
  if (!code) throw new Error("Coupon code is required");

  const type = couponData.type === "fixed" ? "fixed" : "percentage";
  const value = Number(couponData.value);
  if (!Number.isFinite(value) || value <= 0 || (type === "percentage" && value > 100)) {
    throw new Error(type === "percentage" ? "Percentage discount must be between 1 and 100." : "Fixed discount must be greater than zero.");
  }
  const allowedPlans = Array.isArray(couponData.allowedPlans)
    ? [...new Set(couponData.allowedPlans.map((plan) => String(plan).toLowerCase()).filter((plan) => ["starter", "growth", "pro"].includes(plan)))]
    : [];
  if (Array.isArray(couponData.allowedPlans) && couponData.allowedPlans.length !== allowedPlans.length) {
    throw new Error("Select valid subscription plans for this coupon.");
  }
  const allowedCycles = Array.isArray(couponData.allowedCycles)
    ? [...new Set(couponData.allowedCycles.map((cycle) => String(cycle).toLowerCase()).filter((cycle) => ["monthly", "quarterly", "yearly"].includes(cycle)))]
    : [];
  if (Array.isArray(couponData.allowedCycles) && couponData.allowedCycles.length !== allowedCycles.length) {
    throw new Error("Select valid billing cycles for this coupon.");
  }
  const maxUses = Number(couponData.maxUses || 0);
  const minAmount = Number(couponData.minAmount || 0);
  if (!Number.isInteger(maxUses) || maxUses < 0 || !Number.isFinite(minAmount) || minAmount < 0) {
    throw new Error("Usage limit and minimum amount must be non-negative.");
  }
  const expiryDate = couponData.expiryDate ? new Date(couponData.expiryDate) : null;
  if (expiryDate && (Number.isNaN(expiryDate.getTime()) || expiryDate <= new Date())) {
    throw new Error("Choose a future expiry date.");
  }

  const existing = await db.collection("coupons").findOne({ code });
  if (existing) {
    throw new Error(`Coupon "${code}" already exists`);
  }

  const newCoupon = {
    couponId: `cpn_${Date.now().toString(36)}`,
    code,
    type,
    value,
    description: couponData.description || `${couponData.value}${couponData.type === "fixed" ? " INR" : "%"} discount`,
    maxUses,
    usedCount: 0,
    minAmount,
    allowedPlans,
    allowedCycles,
    expiryDate: expiryDate?.toISOString() || null,
    status: "active",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  await db.collection("coupons").insertOne(newCoupon);
  return newCoupon;
}

export async function updateCoupon(couponId, updates) {
  const db = await getDb();
  if (!["active", "inactive"].includes(updates?.status)) throw new Error("Invalid coupon status.");
  await db.collection("coupons").updateOne(
    { $or: [{ couponId }, { code: couponId }] },
    { 
      $set: { 
        status: updates.status,
        updatedAt: new Date().toISOString()
      } 
    }
  );
  return db.collection("coupons").findOne({ $or: [{ couponId }, { code: couponId }] });
}

export async function deleteCoupon(couponId) {
  const db = await getDb();
  await db.collection("coupons").deleteOne({ $or: [{ couponId }, { code: couponId }] });
  return { success: true };
}

export async function validateCoupon(code, planPrice = 0, planId = null, billingCycle = null) {
  const db = await getDb();
  const cleanCode = (code || "").toUpperCase().trim();
  if (!cleanCode) return { valid: false, error: "Please enter a coupon code" };

  const coupon = await db.collection("coupons").findOne({ code: cleanCode });
  if (!coupon) {
    return { valid: false, error: `Invalid coupon code "${cleanCode}"` };
  }

  if (coupon.status !== "active") {
    return { valid: false, error: `Coupon "${cleanCode}" is no longer active` };
  }

  if (coupon.expiryDate && new Date(coupon.expiryDate) < new Date()) {
    return { valid: false, error: `Coupon "${cleanCode}" has expired` };
  }

  if (coupon.maxUses > 0 && (coupon.usedCount || 0) >= coupon.maxUses) {
    return { valid: false, error: `Coupon usage limit has been reached` };
  }

  if (Array.isArray(coupon.allowedPlans) && coupon.allowedPlans.length && !coupon.allowedPlans.includes(planId)) {
    return { valid: false, error: `Coupon "${cleanCode}" is not available for this plan.` };
  }
  if (Array.isArray(coupon.allowedCycles) && coupon.allowedCycles.length && !coupon.allowedCycles.includes(billingCycle)) {
    return { valid: false, error: `Coupon "${cleanCode}" is not available for this billing cycle.` };
  }

  const numPrice = Number(planPrice) || 0;
  if (coupon.minAmount && numPrice < coupon.minAmount) {
    return { valid: false, error: `Coupon requires a minimum purchase of ₹${coupon.minAmount}` };
  }

  let discountAmount = 0;
  if (coupon.type === "percentage") {
    discountAmount = Math.round((numPrice * coupon.value) / 100);
  } else {
    discountAmount = Math.min(numPrice, coupon.value);
  }

  let finalPrice = numPrice - discountAmount;
  if (finalPrice <= 0) {
    finalPrice = 1; // Minimum 1 INR default for 100% discount
  }

  return {
    valid: true,
    code: coupon.code,
    type: coupon.type,
    value: coupon.value,
    minAmount: Number(coupon.minAmount || 0),
    discountAmount,
    finalPrice,
    discountLabel: coupon.type === "percentage" ? `${coupon.value}% OFF` : `₹${coupon.value} OFF`,
    description: coupon.description
  };
}

export async function incrementCouponUsage(code) {
  if (!code) return;
  const db = await getDb();
  const cleanCode = code.toUpperCase().trim();
  await db.collection("coupons").updateOne(
    { code: cleanCode },
    { $inc: { usedCount: 1 } }
  );
}


// ── ACCOUNTS ──

export async function getAccounts(userId, organizationId = null) {
  if (!userId && !organizationId) return [];
  const db = await getDb();
  const scopeFilter = organizationId ? await organizationScope(db, userId, organizationId) : { userId };

  let accounts = await db.collection("accounts")
    .find({ ...scopeFilter, connectionStatus: { $ne: "disconnected" } })
    .sort({ updatedAt: -1, tokenRefreshedAt: -1, connectedAt: -1 })
    .toArray();

  // Deduplicate by platform + providerAccountId (newest-first) and decrypt tokens for server-side use
  const uniqueMap = new Map();
  accounts.forEach(acc => {
    const key = `${acc.platform || ''}:${acc.providerAccountId || acc._id || (acc.name || '').toLowerCase().trim()}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, decryptAccountTokens(acc));
    }
  });

  return Array.from(uniqueMap.values());
}

export async function getAccountById(id, scope = null) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  const normalizedScope = typeof scope === "string" ? { organizationId: scope } : scope;
  const tenantFilter = normalizedScope?.organizationId
    ? await organizationScope(db, normalizedScope.userId, normalizedScope.organizationId)
    : normalizedScope?.userId
      ? { userId: normalizedScope.userId }
      : null;
  let doc = null;
  if (ObjectId.isValid(id)) {
    const idQuery = { _id: new ObjectId(id) };
    doc = await db.collection("accounts").findOne(tenantFilter ? { $and: [idQuery, tenantFilter] } : idQuery);
  }
  if (!doc) {
    const fallbackQuery = {
      $or: [{ _id: id }, { pageId: id }, { igUserId: id }, { providerAccountId: id }]
    };
    doc = await db.collection("accounts").findOne(tenantFilter ? { $and: [fallbackQuery, tenantFilter] } : fallbackQuery);
  }
  return doc ? decryptAccountTokens(doc) : null;
}

export async function upsertAccount(account) {
  const db = await getDb();

  if (!account.providerAccountId) {
    account.providerAccountId = `manual_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  let filter = { platform: account.platform, providerAccountId: account.providerAccountId };
  let existing = null;
  if (account.organizationId) {
    const orgScope = await organizationScope(db, account.userId, account.organizationId);
    existing = await db.collection("accounts").findOne({
      platform: account.platform,
      providerAccountId: account.providerAccountId,
      ...orgScope
    });
    filter = existing?._id
      ? { _id: existing._id }
      : { platform: account.platform, providerAccountId: account.providerAccountId, organizationId: account.organizationId };
  } else if (account.userId) {
    filter.userId = account.userId;
  } else {
    throw new Error("Account upsert requires userId or organizationId for tenant isolation.");
  }

  const safeAccount = encryptAccountTokens({ ...account });
  delete safeAccount._id;
  safeAccount.updatedAt = safeAccount.updatedAt || new Date().toISOString();
  // Preserve original creator userId on same-org reconnect so historical user-scoped views stay intact.
  if (existing?.userId && existing.organizationId === account.organizationId) {
    safeAccount.userId = existing.userId;
  }

  await db.collection("accounts").updateOne(
    filter,
    { $set: safeAccount },
    { upsert: !existing?._id }
  );
  return existing?._id ? { ...account, _id: existing._id, userId: safeAccount.userId } : account;
}

export async function updateAccountTokens(accountId, tokenFields = {}) {
  if (!accountId) return false;
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  const filter = ObjectId.isValid(accountId) ? { _id: new ObjectId(accountId) } : { _id: accountId };
  const safeFields = encryptAccountTokens({
    ...(tokenFields.accessToken ? { accessToken: tokenFields.accessToken } : {}),
    ...(tokenFields.refreshToken ? { refreshToken: tokenFields.refreshToken } : {}),
    ...(tokenFields.tokenExpiresAt ? { tokenExpiresAt: tokenFields.tokenExpiresAt } : {}),
    tokenRefreshedAt: new Date().toISOString()
  });
  const res = await db.collection("accounts").updateOne(filter, { $set: safeFields });
  return res.matchedCount > 0;
}

export async function removeAccount(id, userId, organizationId = null) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  if (!id || typeof id !== "string" || !ObjectId.isValid(id)) {
    return { deletedCount: 0 };
  }
  const objectId = new ObjectId(id);
  const scope = organizationId
    ? await organizationScope(db, userId, organizationId)
    : userId
      ? { userId }
      : null;
  if (!scope) {
    throw new Error("Tenant scope required to remove social account.");
  }
  return db.collection("accounts").deleteOne({ _id: objectId, ...scope });
}

// ── META AD ACCOUNTS ──

export async function getAdAccounts(userId, organizationId = null) {
  if (!userId) return [];
  const db = await getDb();
  const filter = organizationId ? { organizationId } : { $or: [{ userId }, { user: userId }] };
  const accounts = await db.collection("ad_accounts").find(filter).toArray();
  return accounts.map(account => ({
    ...account,
    accessToken: decryptSecret(account.accessToken)
  }));
}

export async function upsertAdAccount(adAccount) {
  const db = await getDb();
  const filter = { accountId: adAccount.accountId };
  if (adAccount.userId && !adAccount.organizationId) {
    filter.userId = adAccount.userId;
  }
  if (adAccount.organizationId) filter.organizationId = adAccount.organizationId;
  await db.collection("ad_accounts").updateOne(
    filter,
    { $set: { ...adAccount, accessToken: encryptSecret(adAccount.accessToken), updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
  return adAccount;
}

export async function removeAdAccount(accountId, userId, organizationId = null) {
  const db = await getDb();
  const filter = { accountId };
  if (userId && !organizationId) {
    filter.userId = userId;
  }
  if (organizationId) filter.organizationId = organizationId;
  if (!organizationId && !userId) throw new Error("Workspace required to disconnect ads.");
  if (!organizationId) filter.organizationId = null;
  const removed = await db.collection("ad_accounts").deleteOne(filter);
  if (organizationId && removed.deletedCount) {
    const links = db.collection("meta_lead_page_links");
    await links.updateMany({ organizationId, sourceAccountIds: accountId }, {
      $pull: { sourceAccountIds: accountId }, $unset: { token: "" }, $set: { updatedAt: new Date() }
    });
    await links.deleteMany({ organizationId, sourceAccountIds: { $size: 0 } });
  }
}

// ── META AD CAMPAIGNS ──

export async function getAdCampaigns(accountId, userId, organizationId = null) {
  if (!userId) return [];
  const db = await getDb();
  const filter = organizationId ? { organizationId } : { userId };
  if (accountId) {
    filter.$or = [{ accountId }, { adAccountId: accountId }];
  }
  return db.collection("ad_campaigns").find(filter).sort({ createdAt: -1 }).toArray();
}

export async function upsertAdCampaign(campaign) {
  const db = await getDb();
  const filter = { id: campaign.id };
  if (campaign.userId && !campaign.organizationId) filter.userId = campaign.userId;
  if (campaign.organizationId) filter.organizationId = campaign.organizationId;
  await db.collection("ad_campaigns").updateOne(
    filter,
    { $set: { ...campaign, updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
  return campaign;
}

export async function removeAdCampaign(id, userId, organizationId = null) {
  const db = await getDb();
  const filter = { id };
  if (userId && !organizationId) {
    filter.userId = userId;
  }
  if (organizationId) filter.organizationId = organizationId;
  await db.collection("ad_campaigns").deleteOne(filter);
}

// ── RULES ──

export async function getRules(userId, organizationId = null) {
  if (!userId && !organizationId) return [];
  const db = await getDb();
  if (organizationId) {
    const orgFilter = await organizationScope(db, userId, organizationId);
    if (orgFilter.$or && userId) {
      return db.collection("rules").find({
        $or: [
          { organizationId },
          { userId, organizationId: { $exists: false } },
          { user: userId, organizationId: { $exists: false } }
        ]
      }).toArray();
    }
    return db.collection("rules").find(orgFilter).toArray();
  }
  return db.collection("rules").find({
    $or: [{ user: userId }, { userId: userId }]
  }).toArray();
}

function buildRuleIdFilter(id, ObjectId) {
  if (ObjectId.isValid(id)) {
    return { $or: [{ _id: new ObjectId(id) }, { _id: id }, { id }] };
  }
  return { $or: [{ _id: id }, { id }] };
}

export async function getRuleById(id, userId = null) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  const idFilter = buildRuleIdFilter(id, ObjectId);
  if (userId) {
    return db.collection("rules").findOne({
      $and: [idFilter, { $or: [{ user: userId }, { userId }] }]
    });
  }
  return db.collection("rules").findOne(idFilter);
}

export async function createRule(ruleData) {
  const db = await getDb();
  ruleData.createdAt = new Date().toISOString();
  ruleData.updatedAt = new Date().toISOString();
  if (!ruleData.stats) {
    ruleData.stats = { totalTriggered: 0, totalRepliesSent: 0, totalFailed: 0 };
  }
  const result = await db.collection("rules").insertOne(ruleData);
  return { ...ruleData, _id: result.insertedId };
}

export async function updateRule(id, updates, userId = null) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  const safeUpdates = { ...updates, updatedAt: new Date().toISOString() };
  delete safeUpdates._id;
  const idFilter = buildRuleIdFilter(id, ObjectId);
  const filter = userId
    ? { $and: [idFilter, { $or: [{ user: userId }, { userId }] }] }
    : idFilter;
  const res = await db.collection("rules").updateOne(filter, { $set: safeUpdates });
  if (res.matchedCount === 0) return null;
  return getRuleById(id, userId);
}

export async function deleteRule(id, userId = null) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  const idFilter = buildRuleIdFilter(id, ObjectId);
  const filter = userId
    ? { $and: [idFilter, { $or: [{ user: userId }, { userId }] }] }
    : idFilter;
  return db.collection("rules").deleteOne(filter);
}

// ── INBOX & CONVERSATIONS ──

export async function getConversations(userId) {
  if (!userId) return [];
  const db = await getDb();
  return db.collection("conversations").find({ userId }).sort({ lastMessageAt: -1 }).toArray();
}

export async function upsertConversation(convData) {
  const db = await getDb();
  const filter = convData.organizationId
    ? { $and: [await organizationScope(db, convData.userId, convData.organizationId), { externalId: convData.externalId }] }
    : convData.userId
    ? { externalId: convData.externalId, userId: convData.userId }
    : { externalId: convData.externalId }; // Meta thread ID scoped by tenant
  
  // If no externalId (e.g. manual creation), insert new
  if (!convData.externalId) {
     convData.createdAt = new Date().toISOString();
     const res = await db.collection("conversations").insertOne(convData);
     return { ...convData, _id: res.insertedId };
  }

  const nowIso = new Date().toISOString();
  const existing = await db.collection("conversations").findOne(filter);
  const incomingMsgs = Array.isArray(convData.messages) ? convData.messages : [];
  if (existing) {
    // Merge & deduplicate messages by ID so repeated webhook/API calls never duplicate items.
    const existingMsgs = Array.isArray(existing.messages) ? existing.messages : [];
    const byId = new Map();
    const unnamed = [];
    for (const m of existingMsgs) {
      if (m?.id) byId.set(String(m.id), m);
      else if (m) unnamed.push(m);
    }
    for (const m of incomingMsgs) {
      if (m?.id) byId.set(String(m.id), m);
      else if (m) unnamed.push(m);
    }
    const merged = [...byId.values(), ...unnamed].sort(
      (a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime()
    );
    const setFields = {
      updatedAt: nowIso,
      messages: merged,
      ...(convData.organizationId ? { organizationId: convData.organizationId } : {}),
      ...(convData.accountId ? { accountId: convData.accountId } : {}),
      ...(convData.accountName ? { accountName: convData.accountName } : {}),
      ...(convData.recipientId ? { recipientId: convData.recipientId } : {}),
      ...(convData.unreadCount !== undefined ? { unreadCount: convData.unreadCount } : {})
    };
    const maxFields = {
      lastMessageAt: convData.lastMessageAt || nowIso,
      ...(convData.lastIncomingAt ? { lastIncomingAt: convData.lastIncomingAt } : {})
    };
    await db.collection("conversations").updateOne({ _id: existing._id }, { $set: setFields, $max: maxFields });
    return await db.collection("conversations").findOne({ _id: existing._id });
  } else {
    const doc = { ...convData, messages: incomingMsgs, createdAt: nowIso, updatedAt: nowIso };
    try {
      await db.collection("conversations").insertOne(doc);
      return doc;
    } catch (err) {
      if (err?.code === 11000) return db.collection("conversations").findOne(filter);
      throw err;
    }
  }
}

// ── LOGS & WEBHOOKS ──

export async function logWebhookEvent(logData) {
  const db = await getDb();
  logData.receivedAt = new Date().toISOString();
  // Message bodies and attachment URLs belong in the scoped inbox only.
  const { platform, eventType, organizationId, account, receivedAt } = logData;
  await db.collection("webhook_logs").insertOne({ platform, eventType, organizationId, account, receivedAt });
}

export async function getPosts(userId, organizationId = null) {
  if (!userId && !organizationId) return [];
  const db = await getDb();
  const filter = organizationId ? await organizationScope(db, userId, organizationId) : { userId };
  return db.collection("posts").find(filter).sort({ createdAt: -1 }).toArray();
}

export async function addPost(post) {
  const db = await getDb();
  await db.collection("posts").insertOne(post);
  return post;
}

export async function updatePost(id, updates, userId = null) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  let idFilter = { id: id };
  try {
    if (ObjectId.isValid(id)) {
      idFilter = { $or: [{ _id: new ObjectId(id) }, { id: id }] };
    }
  } catch (e) {}

  const filter = userId ? { $and: [idFilter, { userId }] } : idFilter;

  const safeUpdates = { ...updates };
  delete safeUpdates._id;
  delete safeUpdates.id;

  const res = await db.collection("posts").updateOne(
    filter,
    { $set: safeUpdates }
  );
  if (res.matchedCount === 0) return null;
  return db.collection("posts").findOne(filter);
}

export async function getPostById(id, userId) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  let filter = { id: id };
  try {
    if (ObjectId.isValid(id)) {
      filter = { $or: [{ _id: new ObjectId(id) }, { id: id }] };
    }
  } catch (e) {}
  if (userId) filter.userId = userId;
  return db.collection("posts").findOne(filter);
}

export async function deletePost(id, userId) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  let filter = { id: id };
  try {
    if (ObjectId.isValid(id)) {
      filter = { $or: [{ _id: new ObjectId(id) }, { id: id }] };
    }
  } catch (e) {}
  if (userId) filter.userId = userId;
  await db.collection("posts").deleteOne(filter);
}

// ── SYSTEM SETTINGS & GLOBAL ANNOUNCEMENTS ──

export async function getSystemSettings() {
  const db = await getDb();
  let settings = await db.collection("system_settings").findOne({ settingKey: "global_config" });
  if (!settings) {
    settings = {
      settingKey: "global_config",
      announcement: {
        enabled: true,
        message: "🎉 Launch Offer: Use coupon WELCOME50 at checkout to get 50% OFF all plans!",
        type: "promo"
      },
      defaultTrialDays: 5,
      autoLockExpired: true,
      maintenanceMode: false,
      updatedAt: new Date().toISOString()
    };
    await db.collection("system_settings").insertOne(settings);
  }
  return settings;
}

export async function updateSystemSettings(updates) {
  const db = await getDb();
  await db.collection("system_settings").updateOne(
    { settingKey: "global_config" },
    { 
      $set: { 
        ...updates, 
        updatedAt: new Date().toISOString() 
      } 
    },
    { upsert: true }
  );
  return db.collection("system_settings").findOne({ settingKey: "global_config" });
}

