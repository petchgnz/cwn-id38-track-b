/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: ['pg', 'sharp'],
  poweredByHeader: false,
};

export default nextConfig;
