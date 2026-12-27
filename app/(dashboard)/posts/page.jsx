import PostsClient from "./PostsClient";
import { getServerSessionContext, getSsrPosts } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Posts & History",
  robots: { index: false, follow: false }
};

export default async function PostsPage() {
  const ctx = await getServerSessionContext();
  const initialPosts = ctx ? await getSsrPosts(ctx.userId, ctx.organizationId) : [];
  return <PostsClient initialPosts={initialPosts} />;
}
