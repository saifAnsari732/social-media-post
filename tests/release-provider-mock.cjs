// Loaded only by the isolated Next test child. Reject every unexpected external fetch.
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(process.env.DATABASE_URL || "") ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.APP_URL || "")) throw Error("Local fixtures required");
const original = global.fetch;
let publications = 0;
let failOnce9002 = true;
global.fetch = async (input, init = {}) => {
  const url = new URL(input.url || input);
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return original(input, init);
  const auth = new Headers(init.headers || input.headers).get("authorization");
  if (url.href === "https://api.openai.com/v1/responses" && auth === "Bearer isolated-ai-fixture") {
    const reqBody = String(init.body || "");
    const text = reqBody.includes("Postflyr marketing assistant")
      ? JSON.stringify({
          summary: "Isolated marketing BYOK summary",
          items: [{ title: "Campaign Idea 1", description: "Launch local campaign", relevance: "High", recommendation: "Test creative", format: "Carousel", platform: "Instagram", cta: "Book Now" }]
        })
      : reqBody.includes("Google Business Profile Local Marketing Assistant")
        ? JSON.stringify({ summary: "Drafted Q&A owner answer.", draftAnswer: "Yes, we offer weekend consultations." })
        : JSON.stringify({ title: "Fixture title", description: "Generated draft", hashtags: ["#draft"],
          keywords: ["local"], hook: "Visit us", altText: "Must not be used without an image" });
    return Response.json({ output: [{ content: [{ type: "output_text", text }] }] });
  }
  if (url.href === "https://mybusiness.googleapis.com/v4/accounts/101/locations/202/localPosts" &&
      auth === "Bearer local-business-token" && init.method === "POST") {
    const post = JSON.parse(init.body);
    if (!post.summary.includes("Edited by the author")) throw Error("Manual edit lost");
    return Response.json({ ...post, name: "accounts/101/locations/202/localPosts/" + (++publications), state: "LIVE" });
  }
  if (url.href === "https://mybusiness.googleapis.com/v4/accounts/901/locations/9001/localPosts" &&
      auth === "Bearer tok-real-a" && init.method === "POST") {
    const post = JSON.parse(init.body);
    return Response.json({ ...post, name: "accounts/901/locations/9001/localPosts/bulk_" + (++publications), state: "LIVE" });
  }
  if (url.href === "https://mybusiness.googleapis.com/v4/accounts/901/locations/9002/localPosts" &&
      auth === "Bearer tok-real-a" && init.method === "POST") {
    const post = JSON.parse(init.body);
    if (String(post.summary || "").includes("PARTIAL_RETRY_TEST") && failOnce9002) {
      failOnce9002 = false;
      return Response.json({ error: { message: "Temporary location rejection" } }, { status: 400 });
    }
    return Response.json({ ...post, name: "accounts/901/locations/9002/localPosts/bulk_" + (++publications), state: "LIVE" });
  }
  if (url.hostname === "mybusinessqanda.googleapis.com" && auth === "Bearer tok-real-a") {
    const method = (init.method || "GET").toUpperCase();
    if (method === "GET" && url.pathname.endsWith("/questions")) {
      return Response.json({
        totalSize: 1,
        questions: [{
          name: "locations/9001/questions/q1",
          text: "Do you have weekend hours?",
          author: { displayName: "Sam", type: "REGULAR_USER" },
          topAnswers: []
        }]
      });
    }
    if (method === "POST" && url.pathname.endsWith("/questions")) {
      const body = JSON.parse(init.body || "{}");
      return Response.json({ name: "locations/9001/questions/q_created", text: body.text || "" });
    }
    if (method === "POST" && url.pathname.endsWith("/answers:upsert")) {
      const body = JSON.parse(init.body || "{}");
      return Response.json({ name: "locations/9001/questions/q1/answers/a_owner", text: body.answer?.text || "" });
    }
    if (method === "DELETE") return Response.json({});
  }
  if (url.hostname === "mybusinessplaceactions.googleapis.com" && auth === "Bearer tok-real-a") {
    const method = (init.method || "GET").toUpperCase();
    if (method === "GET" && url.pathname.endsWith("/placeActionLinks")) {
      return Response.json({
        placeActionLinks: [{
          name: "locations/9001/placeActionLinks/lnk1",
          placeActionType: "APPOINTMENT",
          uri: "https://clinic.example/book",
          isPreferred: true
        }]
      });
    }
    if (method === "POST" && url.pathname.endsWith("/placeActionLinks")) {
      const body = JSON.parse(init.body || "{}");
      return Response.json({
        name: "locations/9001/placeActionLinks/lnk_created",
        placeActionType: body.placeActionType,
        uri: body.uri,
        isPreferred: body.isPreferred !== false
      });
    }
    if (method === "DELETE") return Response.json({});
  }
  if (url.hostname === "graph.facebook.com") {
    if (url.pathname.endsWith("/123") && auth === "Bearer local-meta-access")
      return Response.json({ id: "123", access_token: "local-page-access" });
    if (url.pathname.endsWith("/456") && auth === "Bearer local-page-access")
      return Response.json({ id: "456", form_id: "7", campaign_id: "812", adset_id: "813", ad_id: "814",
        field_data: [{ name: "email", values: ["meta@example.test"] }] });
    if (url.pathname.endsWith("/987654321/subscribed_apps") && auth === "Bearer local-subscribe-page-token") {
      if ((init.method || "GET").toUpperCase() === "POST") {
        const fields = (url.searchParams.get("subscribed_fields") || "").split(",").filter(Boolean);
        if (!fields.includes("leadgen")) throw Error("leadgen field wiped during subscribe");
        return Response.json({ success: true });
      }
      return Response.json({ data: [{ id: "123456", subscribed_fields: ["leadgen"] }] });
    }
  }
  throw Error("External provider access disabled during isolated tests");
};
