export default function manifest() {
  return {
    name: "Postfly — AI Social Media Automation SaaS",
    short_name: "Postfly",
    description:
      "Multi-tenant AI social media scheduling, cross-platform publishing, copyright scanning, and analytics platform.",
    start_url: "/",
    display: "standalone",
    background_color: "#F8FAFC",
    theme_color: "#4F46E5",
    icons: [
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png"
      },
      {
        src: "/postflyLOGO.png",
        sizes: "512x512",
        type: "image/png"
      }
    ]
  };
}
