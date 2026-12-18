import PostsClient from "./PostsClient";
import { getServerUserId, getSsrPosts } from "@/lib/ssr";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Posts & History",
  robots: { index: false, follow: false }
};

export default async function PostsPage() {
  const userId = await getServerUserId();
  const initialPosts = await getSsrPosts(userId);
  return <PostsClient initialPosts={initialPosts} />;
}
