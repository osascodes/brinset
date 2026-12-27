import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Phone photos are larger than the 1 MB default. Past the limit, Next
      // does not return an action payload.
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
