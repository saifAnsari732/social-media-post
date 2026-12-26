import { isTrustedAppOrigin } from "@/lib/security/origin";
import { NextResponse } from "next/server";
import { getAdAccounts, upsertAdAccount, removeAdAccount, getUserById, getAccounts } from "@/lib/db";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { graphList, version } from "@/lib/social/meta.mjs";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.READ, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!auth.organizationId) return NextResponse.json({error:"Workspace required."},{status:403});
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

    const userName = userDoc?.name || "Workspace";

    // 2. Fetch connected ad accounts from MongoDB
    const dbAccounts = await getAdAccounts(userId, auth.organizationId);

    const dummyIds = new Set(["act_982402198", "act_40912830", "act_77123901"]);
    let validAccounts = (dbAccounts || []).filter(
      (a) => !dummyIds.has(a.accountId) && !dummyIds.has(a.id)
    );

    // 3. Check for any connected Meta OAuth Access Tokens (Facebook / Instagram) to discover live Meta ad accounts
    try {
      const socialAccounts = await getAccounts(userId, auth.organizationId);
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
          const discovery = await graphList("me/adaccounts", token, {
            fields:"id,name,account_id,account_status,currency,amount_spent,balance", limit:50
          });
          if (discovery.after) throw new Error("Meta account discovery exceeded the page limit.");
          const metaData = { data:discovery.items };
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
                userId,
                organizationId: auth.organizationId,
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
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!auth.organizationId) return NextResponse.json({error:"Workspace required."},{status:403});
    if (!isTrustedAppOrigin(req)) return NextResponse.json({error:"Invalid request origin."},{status:403});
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
    const graphVersion = version();
    const metaRes = await fetch(`https://graph.facebook.com/${graphVersion}/${formattedId}?fields=id,name,account_status,currency,amount_spent`,{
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
      userId,
      organizationId: auth.organizationId,
      connectedAt: new Date().toISOString()
    };

    await upsertAdAccount(newAdAccount);

    const { accessToken: _stripped, ...safeAdAccount } = newAdAccount;
    return NextResponse.json({
      success: true,
      account: safeAdAccount,
      message: `Meta Ad Account "${cleanName}" (${formattedId}) connected directly via Meta Graph API ${graphVersion}!`
    });
  } catch (err) {
    console.error("[Ads Accounts POST] Error:", err?.message);
    return NextResponse.json({ success: false, error: "Failed to connect ad account" }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const auth = await requireAuth(req, { permission: PERMISSIONS.MANAGE_INTEGRATIONS, allowSecondaryWorkspace: true });
    if (auth.error) return auth.error;
    if (!auth.organizationId) return NextResponse.json({error:"Workspace required."},{status:403});
    if (!isTrustedAppOrigin(req)) return NextResponse.json({error:"Invalid request origin."},{status:403});
    const userId = auth.userId;
    const body = await req.json();
    const { accountId } = body;

    if (!accountId) {
      return NextResponse.json({ success: false, error: "accountId is required" }, { status: 400 });
    }

    await removeAdAccount(accountId, userId,auth.organizationId);
    return NextResponse.json({ success: true, message: "Ad Account disconnected successfully." });
  } catch (err) {
    console.error("[Ads Accounts DELETE] Error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
