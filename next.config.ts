import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Which deploy this is. The service worker (public/sw.js) refreshes its
  // kept copy of the new-spot page when this changes.
  env: { WP_BUILD: process.env.VERCEL_GIT_COMMIT_SHA ?? "local" },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Private site: tell crawlers not to index any response, including files
  // and API routes that have no HTML meta tags.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        // Always check for a new service worker, so fixes reach phones.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
