import { imageHosts } from './image-hosts.config.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.DIST_DIR || '.next',
  poweredByHeader: false,
  // A standalone project: never treat a parent folder as a shared workspace.
  turbopack: { root: import.meta.dirname },
  // PDFKit loads bundled font data from disk; keep it in Node rather than
  // rewriting its file URLs through the server bundle.
  serverExternalPackages: ['pdfkit'],
  // Keep `next dev` from writing an AGENTS.md file into the repository.
  agentRules: false,
  images: {
    remotePatterns: imageHosts,
    qualities: [85],
    minimumCacheTTL: 60,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data: blob: https:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; frame-src https://www.google.com; connect-src 'self' https://api.paystack.co https://api.cloudinary.com ws: wss:;",
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains',
          },
          {
            // camera=(self): rider identity verification captures a live
            // selfie via getUserMedia. With camera=() the browser blocks the
            // camera document-wide and the flow can never run — the header
            // still restricts the camera to our own origin, never an iframe.
            // microphone stays off: we never record audio.
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};
export default nextConfig;
