/** @type {import('next').NextConfig} */
const nextConfig = {
  // Build a self-contained production server for the Windows desktop package.
  output: 'standalone',
  images: {
    unoptimized: true,
  },
}

export default nextConfig
