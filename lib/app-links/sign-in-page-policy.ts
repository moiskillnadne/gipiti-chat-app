import { createHash } from "node:crypto";

// The style and the policy of the page that returns a browser to the Android
// app: `/app/sign-in` and the return steps of its sign-in. The site-wide rules of
// `next.config.ts` replace what a route sets, so `lib/http/security-headers.ts`
// repeats this policy: relative imports only.

export const SIGN_IN_PAGE_PATH = "/app/sign-in";

/** Colours of `app/globals.css`; no file is loaded, the font is the phone's. */
export const SIGN_IN_PAGE_STYLE = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:#fafaf9;color:#14161a;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center}
main{width:100%;max-width:420px}
h1{margin:0 0 12px;font-size:28px;font-weight:700;line-height:1.2;letter-spacing:-.02em;text-wrap:balance}
p{margin:0;color:#3d4147;font-size:17px;line-height:1.5;text-wrap:pretty}
a{display:flex;align-items:center;justify-content:center;min-height:52px;margin-top:28px;padding:12px 20px;border-radius:12px;background:#e5c226;color:#14161a;font-size:16px;font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid #14161a;outline-offset:3px}
`;

const styleHash = createHash("sha256")
  .update(SIGN_IN_PAGE_STYLE)
  .digest("base64");

export const SIGN_IN_PAGE_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  `style-src 'sha256-${styleHash}'`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
