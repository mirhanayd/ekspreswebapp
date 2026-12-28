import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Next.js reads .env files from its own folder only, but locally every app shares the one at the
// root of the repository. Variables that are already set win, so hosting and tests keep theirs.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async redirects() {
    // The map, passenger list and trip list are now layers of the single driver screen.
    return ['/map', '/passengers', '/trips'].map((source) => ({
      source,
      destination: '/',
      permanent: false,
    }));
  },
  async headers() {
    return [
      {
        // No other site may show this app inside its own page.
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
      {
        // The worker must be revalidated on every load so fixes roll out immediately.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
    ];
  },
};
export default nextConfig;
