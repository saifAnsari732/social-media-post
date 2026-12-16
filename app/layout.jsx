import "./globals.css";
import ToastProvider from "@/components/providers/ToastProvider";

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || "https://postflyr.kisandigital.org";

export const metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "Postflyr — Social Media Management, Multi-Channel Publisher & Automation SaaS",
    template: "%s | Postflyr"
  },
  description:
    "Schedule, publish, and automate your social media content across Instagram, Facebook, YouTube, LinkedIn, Threads, X (Twitter), Pinterest, and Google Business Profile.",
  applicationName: "Postflyr",
  keywords: [
    "social media scheduler",
    "multi-tenant social media SaaS",
    "Instagram Reels automation",
    "YouTube Shorts publisher",
    "Facebook Page automation",
    "Google Business Profile manager",
    "copyright risk scanner",
    "social media auto DM and comments",
    "Postflyr"
  ],
  authors: [{ name: "Saifuddin Ansari", url: baseUrl }],
  creator: "Postflyr",
  publisher: "Postflyr",
  category: "Software & SaaS",
  alternates: {
    canonical: "/"
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: baseUrl,
    siteName: "Postflyr",
    title: "Postflyr — Social Media Management & Multi-Channel Publisher",
    description:
      "All-in-one multi-tenant SaaS for cross-platform publishing, content studio, copyright scanning, auto-DM/comment rules, and unified analytics.",
    images: [
      {
        url: "/postflyLOGO.png",
        width: 1200,
        height: 630,
        alt: "Postflyr — Social Media Management SaaS"
      }
    ]
  },
  twitter: {
    card: "summary_large_image",
    title: "Postflyr — Social Media Management & Publisher",
    description:
      "Schedule & automate posts across 7+ networks with content studio, copyright risk scanning, and unified analytics.",
    images: ["/postflyLOGO.png"],
    creator: "@postflyr"
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1
    }
  },
  icons: {
    icon: "/icon.png",
    shortcut: "/icon.png",
    apple: "/icon.png"
  },
  verification: {
    google: ["G5PnZuBBC3H9ZRz7u7-pQ1AyW3_2oao4-C15tzujavs", "PGNbKPaL5LatP1QDJc73lVa9CPnWeAO5AebFE1xIsm0"]
  }
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#5145E5"
};

const jsonLdSchemas = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Postflyr",
    url: baseUrl,
    logo: `${baseUrl}/postflyLOGO.png`,
    founder: {
      "@type": "Person",
      name: "Saifuddin Ansari"
    }
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Postflyr",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: baseUrl,
    description:
      "Enterprise multi-tenant SaaS for social media scheduling, cross-platform publishing, automated DM/comment replies, and unified analytics.",
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "INR",
      lowPrice: "2999",
      highPrice: "7999",
      offerCount: "3"
    }
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Postflyr",
    url: baseUrl
  }
];

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/icon.png" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400;1,500;1,600;1,700&family=Inter:wght@300;400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdSchemas) }}
        />
      </head>
      <body className="font-sans antialiased text-[#17172E] bg-[#F7F8FC] min-h-screen">
        <ToastProvider />
        {children}
      </body>
    </html>
  );
}
