import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@shear/cg", "@shear/core", "@shear/db"],
  webpack: (config) => {
    config.externals = [...(config.externals || []), "pino-pretty", "lokijs", "encoding"];
    return config;
  }
};

export default nextConfig;
