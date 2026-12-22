import clientPromise from "./mongodb";
import crypto from "crypto";
import { hasActivePaidPlan } from "./billing/subscriptionStatus.mjs";
import { hashPasswordArgon2id, verifyPassword, validatePasswordPolicy } from "./security/password";
import { encryptAccountTokens, decryptAccountTokens } from "./security/socialIntegration";
import { encryptSecret, decryptSecret } from "./security/crypto";
import { ensureUserOrganization } from "./security/tenant";
import { normalizeRole, isPlatformAdminRole, ROLES } from "./security/rbac";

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

  const { passwordHash: _, totpSecretEncrypted: _s, totpBackupCodes: _b, ...safeUser } = newUser;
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

  const { passwordHash: _, totpSecretEncrypted: _s, totpBackupCodes: _b, ...safeUser } = updatedUser;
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
  const { passwordHash: _, totpSecretEncrypted: _s, totpBackupCodes: _b, ...safeUser } = user;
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
  const role = existingUser?.role || (isSuperAdmin ? "admin" : "user");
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
  const isRootId = userId === SUPER_ADMIN_ID || userId === "super_admin";

  let user = await db.collection("users").findOne({ 
    $or: [{ userId }, { email: String(userId).toLowerCase() }] 
  });

  if (!user && isRootId) {
    const adminDoc = {
      userId: SUPER_ADMIN_ID,
      name: "Saifuddin Ansari",
      email: SUPER_ADMIN_EMAIL,
      role: "admin",
      plan: "Super Admin (Unrestricted)",
      status: "Active",
      trialStartDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await db.collection("users").updateOne(
      { email: SUPER_ADMIN_EMAIL },
      { $set: adminDoc },
      { upsert: true }
    );
    user = await db.collection("users").findOne({ email: SUPER_ADMIN_EMAIL });
  }

  return user;
}

export function isUserTrialExpired(user) {
  if (!user) return true;
  const planName = (user.plan || "").toLowerCase().trim();
  
  // Super Admin / Root is unrestricted
  if (
    isAdminUser(user) ||
    planName.includes("super admin") ||
    planName.includes("unrestricted")
  ) {
    return false;
  }
  
  // Paid plans (Starter, Growth, Pro, Agency) are active
  const isPaidPlan = 
    (planName.includes("starter") || planName.includes("growth") || planName.includes("pro") || planName.includes("agency") || planName.includes("unlimited")) &&
    !planName.includes("trial");

  if (isPaidPlan) {
    return !hasActivePaidPlan(user);
  }

  // 5-Day Free Trial calculation
  const start = new Date(user.trialStartDate || user.createdAt || Date.now());
  const now = new Date();
  const diffDays = Math.floor((now - start) / (1000 * 60 * 60 * 24));
  return diffDays >= 5 || planName.includes("expired") || planName.includes("blocked");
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
    const invCount = await db.collection("billing_history").countDocuments();
    const invoiceId = `INV-${new Date().getFullYear()}-${String(invCount + 1).padStart(4, "0")}`;
    
    await db.collection("billing_history").insertOne({
      invoiceId,
      userId: cleanId,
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
  await db.collection("users").updateOne(
    { userId },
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
  
  // Ensure Super Admin user exists in DB if empty
  const superAdminEmail = "ansarisaifuddin732@gmail.com";
  const existingAdmin = await db.collection("users").findOne({ email: superAdminEmail });
  if (!existingAdmin) {
    await db.collection("users").insertOne({
      userId: "eb994f0c8e6f7fb4c2629561",
      name: "Saifuddin Ansari",
      email: superAdminEmail,
      role: "admin",
      plan: "Super Admin (Unrestricted)",
      status: "Active",
      trialStartDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }

  // Clean up any legacy dummy tenants if present
  await db.collection("users").deleteMany({
    email: { $in: ["brook.sim@example.com", "dwayne.t@agency.com", "rahul.s@business.in"] }
  });
  await db.collection("billing_history").deleteMany({
    userEmail: { $in: ["brook.sim@example.com", "dwayne.t@agency.com", "rahul.s@business.in"] }
  });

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
      const { passwordHash, totpSecretEncrypted, totpBackupCodes, ...safeU } = u;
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

  const existing = await db.collection("coupons").findOne({ code });
  if (existing) {
    throw new Error(`Coupon "${code}" already exists`);
  }

  const newCoupon = {
    couponId: `cpn_${Date.now().toString(36)}`,
    code,
    type: couponData.type === "fixed" ? "fixed" : "percentage",
    value: Number(couponData.value) || 10,
    description: couponData.description || `${couponData.value}${couponData.type === "fixed" ? " INR" : "%"} discount`,
    maxUses: Number(couponData.maxUses) || 0,
    usedCount: 0,
    minAmount: Number(couponData.minAmount) || 0,
    expiryDate: couponData.expiryDate || null,
    status: couponData.status || "active",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  await db.collection("coupons").insertOne(newCoupon);
  return newCoupon;
}

export async function updateCoupon(couponId, updates) {
  const db = await getDb();
  await db.collection("coupons").updateOne(
    { $or: [{ couponId }, { code: couponId }] },
    { 
      $set: { 
        ...updates,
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

export async function validateCoupon(code, planPrice = 0) {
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
  const scopeFilter = organizationId
    ? { $or: [{ organizationId }, { userId, organizationId: { $exists: false } }] }
    : { userId };

  let accounts = await db.collection("accounts").find(scopeFilter).toArray();
  if (accounts.length === 0 && userId && !organizationId) {
    const userDoc = await db.collection("users").findOne({ userId });
    if (isAdminUser(userDoc, userId)) {
      accounts = await db.collection("accounts").find({
        $or: [
          { userId: SUPER_ADMIN_ID },
          { userId: "f4ec583336e491d21d8f7f55" },
          { userId: { $exists: false } }
        ]
      }).toArray();
    }
  }

  // Deduplicate by platform + providerAccountId and decrypt tokens for server-side use
  const uniqueMap = new Map();
  accounts.forEach(acc => {
    const key = `${acc.platform || ''}:${acc.providerAccountId || acc._id || (acc.name || '').toLowerCase().trim()}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, decryptAccountTokens(acc));
    }
  });

  return Array.from(uniqueMap.values());
}

export async function getAccountById(id) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  let doc = null;
  if (ObjectId.isValid(id)) {
    doc = await db.collection("accounts").findOne({ _id: new ObjectId(id) });
  }
  if (!doc) {
    doc = await db.collection("accounts").findOne({
      $or: [{ _id: id }, { pageId: id }, { igUserId: id }, { providerAccountId: id }]
    });
  }
  return doc ? decryptAccountTokens(doc) : null;
}

export async function upsertAccount(account) {
  const db = await getDb();

  if (!account.providerAccountId) {
    account.providerAccountId = `manual_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  const filter = { platform: account.platform, providerAccountId: account.providerAccountId };
  if (account.organizationId) {
    filter.organizationId = account.organizationId;
  } else if (account.userId) {
    filter.userId = account.userId;
  }

  const safeAccount = encryptAccountTokens({ ...account });
  delete safeAccount._id;

  await db.collection("accounts").updateOne(
    filter,
    { $set: safeAccount },
    { upsert: true }
  );
  return account;
}

export async function removeAccount(id, userId) {
  const db = await getDb();
  const { ObjectId } = await import("mongodb");
  try {
    const filter = { _id: new ObjectId(id) };
    if (userId) filter.userId = userId;
    await db.collection("accounts").deleteOne(filter);
  } catch (e) {
    const filter = { platform: id };
    if (userId) filter.userId = userId;
    await db.collection("accounts").deleteOne(filter);
  }
}

// ── META AD ACCOUNTS ──

export async function getAdAccounts(userId, organizationId = null) {
  if (!userId) return [];
  const db = await getDb();
  const filter = organizationId ? { userId, organizationId } : { $or: [{ userId }, { user: userId }] };
  const accounts = await db.collection("ad_accounts").find(filter).toArray();
  return accounts.map(account => ({
    ...account,
    accessToken: decryptSecret(account.accessToken)
  }));
}

export async function upsertAdAccount(adAccount) {
  const db = await getDb();
  const filter = { accountId: adAccount.accountId };
  if (adAccount.userId) {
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
  if (userId) {
    filter.userId = userId;
  }
  if (organizationId) filter.organizationId = organizationId;
  await db.collection("ad_accounts").deleteOne(filter);
}

// ── META AD CAMPAIGNS ──

export async function getAdCampaigns(accountId, userId, organizationId = null) {
  if (!userId) return [];
  const db = await getDb();
  const filter = { userId };
  if (organizationId) filter.organizationId = organizationId;
  if (accountId) {
    filter.$or = [{ accountId }, { adAccountId: accountId }];
  }
  return db.collection("ad_campaigns").find(filter).sort({ createdAt: -1 }).toArray();
}

export async function upsertAdCampaign(campaign) {
  const db = await getDb();
  const filter = { id: campaign.id };
  if (campaign.userId) filter.userId = campaign.userId;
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
  if (userId) {
    filter.userId = userId;
  }
  if (organizationId) filter.organizationId = organizationId;
  await db.collection("ad_campaigns").deleteOne(filter);
}

// ── RULES ──

export async function getRules(userId) {
  if (!userId) return [];
  const db = await getDb();
  let rules = await db.collection("rules").find({
    $or: [{ user: userId }, { userId: userId }]
  }).toArray();

  if (rules.length === 0) {
    const userDoc = await db.collection("users").findOne({ userId });
    if (isAdminUser(userDoc, userId)) {
      rules = await db.collection("rules").find({}).toArray();
    }
  }
  return rules;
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
  const filter = convData.userId
    ? { externalId: convData.externalId, userId: convData.userId }
    : { externalId: convData.externalId }; // Meta thread ID scoped by tenant
  
  // If no externalId (e.g. manual creation), insert new
  if (!convData.externalId) {
     convData.createdAt = new Date().toISOString();
     const res = await db.collection("conversations").insertOne(convData);
     return { ...convData, _id: res.insertedId };
  }

  const existing = await db.collection("conversations").findOne(filter);
  if (existing) {
    // Append new messages, update lastMessageAt
    await db.collection("conversations").updateOne(filter, { 
      $set: { 
        lastMessageAt: convData.lastMessageAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      $push: { messages: { $each: convData.messages || [] } }
    });
    return await db.collection("conversations").findOne(filter);
  } else {
    convData.createdAt = new Date().toISOString();
    convData.updatedAt = new Date().toISOString();
    await db.collection("conversations").insertOne(convData);
    return convData;
  }
}

// ── LOGS & WEBHOOKS ──

export async function logWebhookEvent(logData) {
  const db = await getDb();
  logData.receivedAt = new Date().toISOString();
  await db.collection("webhook_logs").insertOne(logData);
}

export async function getPosts(userId) {
  if (!userId) return [];
  const db = await getDb();
  
  let posts = await db.collection("posts").find({ userId }).sort({ createdAt: -1 }).toArray();
  if (posts.length === 0) {
    const userDoc = await db.collection("users").findOne({ userId });
    if (isAdminUser(userDoc, userId)) {
      posts = await db.collection("posts").find({
        $or: [
          { userId: SUPER_ADMIN_ID },
          { userId: "f4ec583336e491d21d8f7f55" },
          { userId: { $exists: false } }
        ]
      }).sort({ createdAt: -1 }).toArray();
    }
  }
  return posts;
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

