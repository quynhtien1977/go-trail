import type { NextConfig } from "next";

const uploadHost = /^https:\/\/([a-z]{20}\.supabase\.co)$/.exec(process.env.SUPABASE_URL ?? "")?.[1];

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  devIndicators: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "anqtlegcsrqzqenytrjo.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      ...(uploadHost ? [new URL(`https://${uploadHost}/storage/v1/object/public/gotrail-media/trips/assets/**`)] : []),
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
    ] }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
