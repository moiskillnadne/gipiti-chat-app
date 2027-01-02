import createWithVercelToolbar from "@vercel/toolbar/plugins/next";
import type { NextConfig } from "next";
import { blobFrontRewrites } from "./lib/blob/blob-front-routing";
import { SECURITY_HEADER_RULES } from "./lib/http/security-headers";
import { TRAILING_SLASH_REDIRECT } from "./lib/http/trailing-slash-redirect";
import {
  publicApiHostRedirects,
  publicApiHostRewrites,
} from "./lib/public-api/host-routing";

/**
 * Machine-readable discovery links (RFC 8288). An agent that fetches any page
 * gets the entrypoints in the response headers instead of having to probe
 * well-known paths one by one.
 *
 * Emitted as a single comma-separated value on purpose: Next.js lets the last
 * entry win when the same header key is set more than once, so separate `Link`
 * entries would drop all but one relation.
 */
const AGENT_DISCOVERY_LINK_HEADER = [
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '</openapi.json>; rel="service-desc"; type="application/json"',
  '</models>; rel="service-doc"; type="text/html"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
].join(", ");

/** Everything except API routes, build output and static media. */
const HTML_PAGE_SOURCE = "/((?!api/|_next/|images/|videos/).*)";

const nextConfig: NextConfig = {
  cacheComponents: false,
  // Replaced by `TRAILING_SLASH_REDIRECT`, the first of `redirects()`.
  skipTrailingSlashRedirect: true,
  // `www.gipiti.ru` used to serve a full 200 mirror of the site, so every page
  // existed on two hostnames and only the ones with a hardcoded canonical were
  // protected from being treated as duplicates. Collapse the apex host at the
  // edge so `www` is never a crawlable surface.
  redirects() {
    return Promise.resolve([
      TRAILING_SLASH_REDIRECT,
      // The API host serves only the public API; the rest goes to the site.
      // Inert until DNS points api.gipiti.ru here.
      ...publicApiHostRedirects(),
      {
        source: "/:path*",
        has: [{ type: "host" as const, value: "www.gipiti.ru" }],
        destination: "https://gipiti.ru/:path*",
        permanent: true,
      },
      // Old addresses of the screens that are sections of the account now. The
      // query is kept. They must keep redirecting for good: the offer names
      // `/subscription/manage` and stored chat messages name `/subscription`.
      // Exact paths: `/subscription/verify-email` is a page of its own.
      {
        source: "/subscription",
        destination: "/account",
        permanent: false,
      },
      {
        source: "/subscription/manage",
        destination: "/account/subscription",
        permanent: false,
      },
      {
        source: "/subscription/usage",
        destination: "/account/spending",
        permanent: false,
      },
      {
        source: "/api-keys",
        destination: "/account/api-keys",
        permanent: false,
      },
      {
        source: "/api-keys/docs",
        destination: "/account/api-keys/docs",
        permanent: false,
      },
      {
        source: "/memory",
        destination: "/account/memory",
        permanent: false,
      },
      {
        source: "/integrations",
        destination: "/account/integrations",
        permanent: false,
      },
      // Sonar Pro and Sonar Reasoning Pro are hidden (the gateway now serves
      // them as plain Sonar), so their landings were removed.
      {
        source: "/models/perplexity-sonar-pro",
        destination: "/models/perplexity-sonar",
        permanent: true,
      },
      {
        source: "/models/perplexity-sonar-reasoning-pro",
        destination: "/models/perplexity-sonar",
        permanent: true,
      },
    ]);
  },
  // `/v1/*` and `/cursor/v1/*` on the API host reach the public routes under
  // `/api/public`. `/api/v1/blob-front/*` is what the Russian proxy sends for
  // the Blob store. `beforeFiles` so they win over any page or route.
  rewrites() {
    return Promise.resolve({
      beforeFiles: [
        ...publicApiHostRewrites(),
        ...blobFrontRewrites(process.env.BLOB_READ_WRITE_TOKEN),
      ],
    });
  },
  headers() {
    return Promise.resolve([
      ...SECURITY_HEADER_RULES,
      {
        source: HTML_PAGE_SOURCE,
        headers: [{ key: "Link", value: AGENT_DISCOVERY_LINK_HEADER }],
      },
      {
        // Hero media filenames carry a content hash (see
        // scripts/encode-hero-video.sh), so they can be cached for a year.
        // Vercel's default for public/ is `max-age=0, must-revalidate`, which
        // re-validated the video on every visit.
        source: "/videos/hero/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ]);
  },
  // Import .svg files as React components (SVGR) — used for provider logos.
  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },
  // pdfmake is CJS and pulls in pdfkit's binary font/AFM assets that the bundler
  // mishandles — keep it external so it loads from node_modules at runtime.
  serverExternalPackages: ["pdfmake"],
  // Ship the watermark logo and the PDF (Roboto, Cyrillic-capable) fonts with the
  // chat function bundle so they can be read from the filesystem at runtime
  // (public/asset files are otherwise CDN-only).
  outputFileTracingIncludes: {
    "/api/chat": [
      "./public/icons/icon-256.png",
      "./assets/fonts/Roboto-Regular.ttf",
      "./assets/fonts/Roboto-Medium.ttf",
      "./assets/fonts/Roboto-Italic.ttf",
      "./assets/fonts/Roboto-MediumItalic.ttf",
    ],
    // The share card reads the logo and the Rubik fonts from the filesystem.
    "/opengraph-image": ["./app/icon.png", "./assets/fonts/rubik-*.woff"],
    // The blog reads Markdown files from the repo at build and on ISR
    // revalidation — ship them with the relevant functions.
    "/sitemap.xml": ["./content/blog/**/*.md"],
    // The IndexNow cron builds the same sitemap at run time.
    "/api/cron/indexnow": ["./content/blog/**/*.md"],
    "/blog": ["./content/blog/**/*.md"],
    // The new version of the blog (the A/B test) reads the same files.
    "/site-v2/blog": ["./content/blog/**/*.md"],
    "/site-v2/blog/[slug]": [
      "./content/blog/**/*.md",
      "./public/images/blog/**/*",
    ],
    "/blog/[slug]": [
      "./content/blog/**/*.md",
      // Read for the size of a body image.
      "./public/images/blog/**/*",
    ],
  },
  experimental: {
    serverActions: {
      allowedOrigins: ["gipiti.ru", "www.gipiti.ru"],
    },
  },
  images: {
    remotePatterns: [
      {
        hostname: "avatar.vercel.sh",
      },
      {
        hostname: "*.public.blob.vercel-storage.com",
      },
      {
        hostname: "www.google.com",
      },
    ],
  },
};

const withVercelToolbar = createWithVercelToolbar();

export default withVercelToolbar(nextConfig);
