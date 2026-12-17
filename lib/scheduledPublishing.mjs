import { randomUUID, timingSafeEqual } from "node:crypto";

export function dispatchAuthorized(header, secret) {
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) return false;
  const supplied = Buffer.from(header || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return supplied.length === expected.length && timingSafeEqual(supplied,expected);
}

export function futureDate(value, now = Date.now()) {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  return date.getTime() > now ? date : null;
}

export async function claimDuePost(posts, now = new Date()) {
  return posts.findOneAndUpdate(
    { status:"Scheduled",scheduledDispatchAt:{ $lte:now },organizationId:{ $type:"string" } },
    { $set:{ status:"Publishing",dispatchToken:randomUUID(),dispatchStartedAt:now } },
    { returnDocument:"after",sort:{ scheduledDispatchAt:1,_id:1 } }
  );
}

export async function settleDispatch(posts, post, status, reason) {
  return posts.updateOne(
    { _id:post._id, organizationId:post.organizationId, status:"Publishing", dispatchToken:post.dispatchToken },
    { $set:{ status,dispatchError:reason,dispatchFinishedAt:new Date() },$unset:{ dispatchToken:"" } }
  );
}

export function publicationStatus(results,accountIds,aborted = false) {
  const outcomes = accountIds.map(id=>results[id]);
  if (outcomes.some(result=>result?.status === "pending")) return "Awaiting confirmation";
  if (outcomes.some(result=>result?.status === "unconfirmed")) return "Unconfirmed";
  const successes = outcomes.filter(result=>result?.success === true).length;
  if (successes) return successes === accountIds.length ? "Published" : "Partial";
  return aborted ? "Canceled" : "Failed";
}
