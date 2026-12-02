import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@shear/cg", "@shear/core"]
};

export default nextConfig;
