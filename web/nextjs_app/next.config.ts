import type { NextConfig } from 'next';

// GitHub Pages uses /kidsloc-app; Cloudflare Pages serves at the domain root.
// An explicitly empty NEXT_PUBLIC_BASE_PATH therefore means root deployment.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '/kidsloc-app';

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  basePath,
  images: { unoptimized: true },
};

export default nextConfig;
