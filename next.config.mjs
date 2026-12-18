/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"]
  },
  experimental: {
    serverActions: { bodySizeLimit: "200mb" },
    serverComponentsExternalPackages: ["@node-rs/argon2"],
    optimizePackageImports: ["lucide-react", "date-fns"]
  }
};

export default nextConfig;
