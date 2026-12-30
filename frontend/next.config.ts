import type { NextConfig } from "next";

const api = process.env.RIVIXA_API_URL ?? "http://127.0.0.1:8180";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
};

export default config;
