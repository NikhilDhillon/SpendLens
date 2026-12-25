import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Otherwise a lockfile in a parent folder is mistaken for the project root.
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
