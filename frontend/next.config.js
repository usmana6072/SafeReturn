/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['10.20.236.91', 'localhost', '192.168.1.9'],
  compress: true,
  poweredByHeader: false,
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'res.cloudinary.com', pathname: '/wur4yjvt/image/upload/**' }],
  },
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  // Baseline hardening headers (CP.06.26). No CSP yet: the app relies on inline framework scripts and the Cloudflare bot-check, so a policy
  // needs nonces and report-only trials first. HSTS is left to the hosting edge.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), payment=(), geolocation=()' },
      ],
    }, {
      source: '/q/:token*',
      headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
    }, {
      source: '/q/:token',
      headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(), payment=(), geolocation=(self)' }],
    }, {
      source: '/:path(auth/recovery|auth/reset-password|auth/forgot-password|reset-password)',
      headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ],
    }];
  },
  async redirects() {
    return ['safe-return-frontend\\.vercel\\.app', 'safereturnqr\\.me'].map(host => ({
      source: '/:path*',
      has: [{ type: 'host', value: host }],
      destination: 'https://www.safereturnqr.me/:path*',
      permanent: true,
    }));
  },
  turbopack: {
    root: __dirname,
  },
};

module.exports = nextConfig;
