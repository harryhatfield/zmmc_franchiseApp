import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The SQL updates, read at start on staging (src/db/staging.ts).
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  experimental: {
    // Hostinger's build sandbox blocks loopback TCP, which Turbopack's default
    // child-process loader runtime needs. Worker threads avoid that.
    turbopackPluginRuntimeStrategy: "workerThreads",
    // Library uploads (up to 20 MB, src/lib/library.ts) go through a server action, and
    // the admin pages pass the proxy, which buffers request bodies.
    serverActions: { bodySizeLimit: "21mb" },
    proxyClientMaxBodySize: "21mb",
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
