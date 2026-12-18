import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: "export",
  // Cloudflare Pages runs next build; keep legacy project-wide ESLint findings
  // from blocking deployment. Changed YouTube metadata files are linted in CI.
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
