/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The Lua engines run inside Node.js serverless functions (fengari + fs),
  // never on the Edge runtime, and never bundled into client JS.
  experimental: {
    serverComponentsExternalPackages: ["fengari"],
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      // Never ship the obfuscation engines (Lua sources / fengari) to the browser.
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false };
    }
    return config;
  },
};

export default nextConfig;
