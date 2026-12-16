export default function robots() {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://postflyr.kisandigital.org";

  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/features",
          "/channels",
          "/automation",
          "/reviews",
          "/pricing",
          "/faq",
          "/landing",
          "/login",
          "/privacy",
          "/privacy-policy",
          "/terms",
          "/terms-of-service"
        ],
        disallow: [
          "/api/",
          "/dashboard",
          "/admin",
          "/accounts",
          "/analytics",
          "/billing",
          "/calendar",
          "/comments",
          "/coupons",
          "/gmb",
          "/inbox",
          "/ledger",
          "/media",
          "/posts",
          "/profile",
          "/publisher",
          "/revenue",
          "/rules",
          "/settings",
          "/team",
          "/templates",
          "/tenants",
          "/webhook-logs"
        ]
      }
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl
  };
}
