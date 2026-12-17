import type { NextConfig } from "next";

/** 이 빌드의 이름(배포마다 다름). 화면이 서버의 지금 이름과 다르면 「새 버전이 있어요」를 띄운다 */
const BUILD_ID = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now()}`;

const nextConfig: NextConfig = {
  devIndicators: false,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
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
