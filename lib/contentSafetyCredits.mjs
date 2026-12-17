import { randomUUID } from "node:crypto";

const DEFAULT_POLICY = { monthlyLimit:0,quickCost:1,fullCost:3 };
const HOLD_MS = 5*60_000;
const fingerprintPattern = /^[a-f0-9]{64}$/;

export function parseScanCreditPolicy(value = DEFAULT_POLICY) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Enter valid scan credit settings.");
  const { monthlyLimit = 0,quickCost = 1,fullCost = 3 } = value;
  if (![monthlyLimit,quickCost,fullCost].every(Number.isSafeInteger) || monthlyLimit < 0 || monthlyLimit > 5000 ||
      quickCost < 1 || fullCost < quickCost || fullCost > 100) {
    throw new Error("Use a monthly limit from 0 to 5,000 and scan costs from 1 to 100. Full Scan must cost at least as much as Quick Scan.");
  }
  return { monthlyLimit,quickCost,fullCost };
}

export function scanCreditPeriod(now = new Date()) {
  return now.toISOString().slice(0,7);
}

function periodFilter(organizationId,now) {
  const period = scanCreditPeriod(now);
  return { _id:`${organizationId}:${period}`,organizationId,period };
}

async function releaseExpired(collection,filter,now) {
  const ledger = await collection.findOne(filter);
  const expired = Object.entries(ledger?.entries || {}).filter(([key,entry])=>
    fingerprintPattern.test(key) && entry.status === "held" && new Date(entry.expiresAt) <= now);
  if (expired.length) {
    await collection.bulkWrite(expired.map(([key,entry])=>({ updateOne:{
      filter:{ ...filter,[`entries.${key}.token`]:entry.token,[`entries.${key}.status`]:"held" },
      update:{ $inc:{ used:-entry.cost },$unset:{ [`entries.${key}`]:"" } }
    } })),{ ordered:false });
  }
}

export async function readScanCredits(collection,organizationId,policy,now = new Date()) {
  const filter = periodFilter(organizationId,now);
  if (!policy.monthlyLimit) return { ...policy,period:filter.period,used:0,remaining:null };
  await releaseExpired(collection,filter,now);
  const row = await collection.findOne(filter,{ projection:{ used:1 } });
  const used = row?.used || 0;
  return { ...policy,period:filter.period,used,remaining:Math.max(0,policy.monthlyLimit-used) };
}

export async function reserveScanCredits(collection,organizationId,policy,mode,fingerprint,now = new Date()) {
  if (!policy.monthlyLimit) return { status:"unmetered" };
  if (!fingerprintPattern.test(fingerprint)) throw new Error("Invalid scan fingerprint.");
  const filter = periodFilter(organizationId,now);
  const key = `entries.${fingerprint}`;
  const cost = mode === "full" ? policy.fullCost : policy.quickCost;
  await releaseExpired(collection,filter,now);
  try {
    await collection.updateOne(filter,{ $setOnInsert:{ used:0,entries:{} } },{ upsert:true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  const token = randomUUID();
  const row = await collection.findOneAndUpdate({
    ...filter,[key]:{ $exists:false },used:{ $lte:policy.monthlyLimit-cost }
  },{
    $inc:{ used:cost },$set:{ [key]:{ cost,status:"held",token,expiresAt:new Date(now.getTime()+HOLD_MS) } }
  },{ returnDocument:"after",projection:{ _id:1 } });
  if (row) return { status:"held",filter,key,token,cost };
  const current = await collection.findOne(filter,{ projection:{ [key]:1 } });
  const entry = current?.entries?.[fingerprint];
  return { status:entry?.status === "committed" ? "covered" : entry?.status === "held" ? "busy" : "exhausted" };
}

export async function settleScanCredits(collection,reservation,charge) {
  if (reservation?.status !== "held") return;
  const { filter,key,token,cost } = reservation;
  await collection.updateOne({ ...filter,[`${key}.token`]:token,[`${key}.status`]:"held" },charge
    ? { $set:{ [key]:{ status:"committed",cost } } }
    : { $inc:{ used:-cost },$unset:{ [key]:"" } }
  );
}
