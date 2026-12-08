/** @type {import('next').NextConfig} */
const nextConfig = {
  // Produce a self-contained Next.js server for the Windows desktop package.
  output: 'standalone',
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
}

export default nextConfig
