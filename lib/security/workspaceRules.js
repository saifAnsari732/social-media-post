import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import { organizationScope } from "./organizationScope.mjs";

export async function workspaceRules(auth) {
  const db = (await clientPromise).db("postfly");
  const scope = await organizationScope(db, auth.userId, auth.organizationId);
  // Older rules used "user" in place of "userId".
  const legacy = scope.$or ? { $or: [...scope.$or, { user: auth.userId, organizationId: { $exists: false } }] } : scope;
  return { rules: db.collection("rules"), scope: legacy };
}
export async function workspaceRuleFilter(auth, id) {
  if (typeof id !== "string" || !id) return null;
  const { rules, scope } = await workspaceRules(auth);
  const idFilter = { $or: [{ id }, { _id: id }, ...(ObjectId.isValid(id) ? [{ _id: new ObjectId(id) }] : [])] };
  return { rules, filter: { $and: [scope, idFilter] } };
}
