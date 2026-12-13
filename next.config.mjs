/** @type {import('next').NextConfig} */
const nextConfig = {
  // The desktop shell loads the built app from disk through a custom
  // `app://` protocol, so the frontend is a static export of the Next.js
  // App Router (no Node server in the packaged app).
  output: 'export',
  images: { unoptimized: true },
  trailingSlash: true,
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
