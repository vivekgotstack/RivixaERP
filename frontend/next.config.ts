// Forward the portal’s API requests to the configured Spring Boot service.
import type { NextConfig } from "next";

// Next.js resolves this address during the build. Redeploy after changing the upstream URL.
const api = process.env.RIVIXA_API_URL ?? "http://127.0.0.1:8180";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
};

export default config;
