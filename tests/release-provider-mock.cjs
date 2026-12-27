// Loaded only by the isolated Next test child. Reject every unexpected external fetch.
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(process.env.DATABASE_URL || "") ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.APP_URL || "")) throw Error("Local fixtures required");
const original = global.fetch;
let publications = 0;
global.fetch = async (input, init = {}) => {
  const url = new URL(input.url || input);
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return original(input, init);
  const auth = new Headers(init.headers || input.headers).get("authorization");
  if (url.href === "https://api.openai.com/v1/responses" && auth === "Bearer isolated-ai-fixture") {
    const text = JSON.stringify({ title: "Fixture title", description: "Generated draft", hashtags: ["#draft"],
      keywords: ["local"], hook: "Visit us", altText: "Must not be used without an image" });
    return Response.json({ output: [{ content: [{ type: "output_text", text }] }] });
  }
  if (url.href === "https://mybusiness.googleapis.com/v4/accounts/101/locations/202/localPosts" &&
      auth === "Bearer local-business-token" && init.method === "POST") {
    const post = JSON.parse(init.body);
    if (!post.summary.includes("Edited by the author")) throw Error("Manual edit lost");
    return Response.json({ ...post, name: "accounts/101/locations/202/localPosts/" + (++publications), state: "LIVE" });
  }
  if (url.hostname === "graph.facebook.com") {
    if (url.pathname.endsWith("/123") && auth === "Bearer local-meta-access")
      return Response.json({ id: "123", access_token: "local-page-access" });
    if (url.pathname.endsWith("/456") && auth === "Bearer local-page-access")
      return Response.json({ id: "456", form_id: "7", field_data: [{ name: "email", values: ["meta@example.test"] }] });
  }
  throw Error("External provider access disabled during isolated tests");
};
