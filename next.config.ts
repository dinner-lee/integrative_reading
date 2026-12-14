import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
    // 로컬 전용: 「1 Insight」(보안 안내) 배지가 devIndicators:false 를 무시하고 떠서 끔. next 올리면 지울 것.
    agentUpgrade: false,
  },
};

export default nextConfig;
