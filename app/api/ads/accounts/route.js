import { NextResponse } from "next/server";
import { getAdAccounts, upsertAdAccount, removeAdAccount, getUserById, getAccounts } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ });
    if (auth.error) return auth.error;
    const userId = auth.userId;

    // 1. Fetch user profile from DB
    let userDoc = null;
    if (userId) {
      try {
        userDoc = await getUserById(userId);
      } catch (uErr) {
        console.warn("[Ads Accounts] User lookup warning:", uErr);
      }
    }

    const userName = userDoc?.name || "Kisan Kumar";

    // 2. Fetch connected ad accounts from MongoDB
    const dbAccounts = await getAdAccounts(userId);

    const dummyIds = new Set(["act_982402198", "act_40912830", "act_77123901"]);
    let validAccounts = (dbAccounts || []).filter(
      (a) => !dummyIds.has(a.accountId) && !dummyIds.has(a.id)
    );

    // 3. Check for any connected Meta OAuth Access Tokens (Facebook / Instagram) to discover live Meta ad accounts
    try {
      const socialAccounts = await getAccounts(userId);
      const metaTokens = (socialAccounts || [])
        .filter((s) => (s.platform === "facebook" || s.platform === "instagram" || s.platform === "meta" || s.platform === "meta_ads") && s.accessToken)
        .map((s) => s.accessToken);

      // Also check if any existing ad account has an accessToken
      (dbAccounts || []).forEach((a) => {
        if (a.accessToken && !metaTokens.includes(a.accessToken)) {
          metaTokens.push(a.accessToken);
        }
      });

      for (const token of metaTokens) {
        try {
          const metaRes = await fetch(
            `https://graph.facebook.com/v20.0/me/adaccounts?fields=id,name,account_id,account_status,currency,amount_spent,balance&limit=50&access_token=${token}`
          );
          const metaData = await metaRes.json();
          if (metaData?.data && Array.isArray(metaData.data) && metaData.data.length > 0) {
            for (const adAcc of metaData.data) {
              const formattedId = adAcc.id.startsWith("act_") ? adAcc.id : `act_${adAcc.account_id || adAcc.id}`;
              const newAdAccount = {
                accountId: formattedId,
                id: formattedId,
                name: adAcc.name || `${userName} Meta Ad Account`,
                currency: adAcc.currency || "INR",
                status: adAcc.account_status === 1 ? "Active" : "Inactive",
                spent: adAcc.amount_spent ? Number(adAcc.amount_spent) / 100 : 0,
                accessToken: token,
                userId: userId || "current_user",
                isMetaLive: true,
                updatedAt: new Date().toISOString()
              };
              await upsertAdAccount(newAdAccount);

              // Add to validAccounts if not present
              if (!validAccounts.some((a) => a.id === formattedId || a.accountId === formattedId)) {
                validAccounts.push(newAdAccount);
              }
            }
          }
        } catch (metaErr) {
          console.warn("[Ads Accounts] Meta Graph API discovery warning:", metaErr);
        }
      }
    } catch (sErr) {
      console.warn("[Ads Accounts] Social accounts lookup warning:", sErr);
    }

    const accounts = validAccounts.filter(account => account.accessToken).map(({ accessToken, refreshToken, raw, ...account }) => ({
      ...account, id:account.accountId || account.id
    }));
    return NextResponse.json({ success:true,accounts });
  } catch (err) {
    console.error("[Ads Accounts GET] Lookup failed",err.name);
    return NextResponse.json({ success:false,error:"Could not load Meta ad accounts." },{ status:502 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS });
    if (auth.error) return auth.error;
    const userId = auth.userId;

    const body = await req.json();
    const { accountId, name, currency = "INR", accessToken = null } = body;

    if (!accountId || typeof accountId !== "string" || !accountId.trim()) {
      return NextResponse.json({ success: false, error: "Ad Account ID is required" }, { status: 400 });
    }

    const cleanId = accountId.trim();
    const formattedId = cleanId.startsWith("act_") ? cleanId : `act_${cleanId}`;
    let cleanName = (name && name.trim()) ? name.trim() : `Meta Ad Account (${formattedId})`;

    if (!/^act_\d+$/.test(formattedId) || typeof accessToken !== "string" || !accessToken.trim())
      return NextResponse.json({ error:"Provide a valid Meta account ID and access token." },{ status:400 });
    const metaRes = await fetch("https://graph.facebook.com/v20.0/"+formattedId+"?fields=id,name,account_status,currency,amount_spent",{
      headers:{ Authorization:"Bearer "+accessToken },cache:"no-store",signal:AbortSignal.timeout(12000)
    });
    const metaData = await metaRes.json();
    if (!metaRes.ok || metaData.error || metaData.id !== formattedId)
      return NextResponse.json({ error:"Meta did not verify access to this ad account." },{ status:422 });
    cleanName = metaData.name || cleanName;
    const liveSpent = Number(metaData.amount_spent || 0)/100;
    const liveCurrency = metaData.currency || currency;

    const newAdAccount = {
      accountId: formattedId,
      id: formattedId,
      name: cleanName,
      currency: liveCurrency,
      status: metaData.account_status === 1 ? "Active" : "Inactive",
      spent: liveSpent,
      accessToken: accessToken || null,
      userId: userId || "current_user",
      connectedAt: new Date().toISOString()
    };

    await upsertAdAccount(newAdAccount);

    const { accessToken: _stripped, ...safeAdAccount } = newAdAccount;
    return NextResponse.json({
      success: true,
      account: safeAdAccount,
      message: `Meta Ad Account "${cleanName}" (${formattedId}) connected directly via Meta Graph API v20.0!`
    });
  } catch (err) {
    console.error("[Ads Accounts POST] Error:", err?.message);
    return NextResponse.json({ success: false, error: "Failed to connect ad account" }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS });
    if (auth.error) return auth.error;
    const userId = auth.userId;
    const body = await req.json();
    const { accountId } = body;

    if (!accountId) {
      return NextResponse.json({ success: false, error: "accountId is required" }, { status: 400 });
    }

    await removeAdAccount(accountId, userId);
    return NextResponse.json({ success: true, message: "Ad Account disconnected successfully." });
  } catch (err) {
    console.error("[Ads Accounts DELETE] Error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
