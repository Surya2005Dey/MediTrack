import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every signed-in screen is per-user and live, so Cache Components is left off.
  poweredByHeader: false,
  // the development badge would otherwise sit on the sidebar's account links
  devIndicators: { position: "bottom-right" },
  serverExternalPackages: ["jspdf", "jspdf-autotable"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
