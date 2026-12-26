import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import { organizationScope } from "./organizationScope.mjs";

async function collectionScope(auth) {
  const db = (await clientPromise).db("postfly");
  return { posts: db.collection("posts"), scope: await organizationScope(db, auth.userId, auth.organizationId) };
}
export async function listWorkspacePosts(auth) {
  const { posts, scope } = await collectionScope(auth);
  return posts.find(scope).sort({ createdAt: -1 }).toArray();
}
export async function hasWorkspacePosts(auth) {
  const { posts, scope } = await collectionScope(auth);
  return Boolean(await posts.findOne(scope, { projection: { _id: 1 } }));
}
export async function findWorkspacePost(id, auth) {
  if (typeof id !== "string" || !id) return null;
  const { posts, scope } = await collectionScope(auth);
  const idFilter = ObjectId.isValid(id) ? { $or: [{ _id: new ObjectId(id) }, { id }] } : { id };
  return posts.findOne({ $and: [scope, idFilter] });
}
