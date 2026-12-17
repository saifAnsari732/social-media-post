import { randomUUID } from "node:crypto";
import { digest } from "./contentSafety.mjs";

export const SCAN_JOB_ATTEMPTS = 3;
export const SCAN_LEASE_MS = 5 * 60_000;

let indexes;
export function ensureScanJobIndexes(jobs) {
  indexes ||= jobs.createIndexes([
    { key:{ status:1,availableAt:1,createdAt:1 },name:"scan_due" },
    { key:{ status:1,startedAt:1,attempts:1 },name:"scan_expired" },
    { key:{ finishedAt:1 },name:"scan_job_retention",expireAfterSeconds:7*24*60*60 }
  ]).catch(error=>{ indexes = null; throw error; });
  return indexes;
}

export async function queueScan(jobs, auth, input, now = new Date()) {
  const { organizationId,userId } = auth;
  const bucket = Math.floor(now.getTime()/60_000);
  const jobId = digest(JSON.stringify([organizationId,userId,input,bucket]));
  return jobs.findOneAndUpdate(
    { _id:jobId,organizationId,userId },
    { $setOnInsert:{ input,status:"queued",attempts:0,createdAt:now,availableAt:now } },
    { upsert:true,returnDocument:"after" }
  );
}

export async function claimScan(jobs, now = new Date()) {
  const expired = new Date(now.getTime()-SCAN_LEASE_MS);
  await jobs.updateMany(
    { status:"running",startedAt:{ $lte:expired },attempts:{ $gte:SCAN_JOB_ATTEMPTS } },
    { $set:{ status:"failed",error:"Scan could not finish after several attempts.",finishedAt:now },$unset:{ input:"",claim:"" } }
  );
  return jobs.findOneAndUpdate(
    { attempts:{ $lt:SCAN_JOB_ATTEMPTS },$or:[
      { status:"queued",availableAt:{ $lte:now } },
      { status:"running",startedAt:{ $lte:expired } }
    ] },
    { $set:{ status:"running",claim:randomUUID(),startedAt:now },$inc:{ attempts:1 } },
    { returnDocument:"after",sort:{ availableAt:1,createdAt:1 } }
  );
}

export async function settleScan(jobs, job, { fingerprint,error,retryable }, now = new Date()) {
  const filter = { _id:job._id,organizationId:job.organizationId,userId:job.userId,status:"running",claim:job.claim };
  if (retryable && job.attempts < SCAN_JOB_ATTEMPTS) {
    await jobs.updateOne(filter,{
      $set:{ status:"queued",availableAt:new Date(now.getTime()+15_000*2**(job.attempts-1)) },
      $unset:{ claim:"" }
    });
    return "queued";
  }
  const status = fingerprint ? "completed" : "failed";
  await jobs.updateOne(filter,{
    $set:{ status,fingerprint:fingerprint || null,error:error || null,finishedAt:now },
    $unset:{ claim:"",input:"" }
  });
  return status;
}
