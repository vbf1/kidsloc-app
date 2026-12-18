# Cloudflare Pages deployment (zero-cost setup)

This app is exported as a static Next.js site and can be hosted on Cloudflare Pages without changing the existing Supabase project.

## Cloudflare Pages project settings

- Connect the GitHub repository: `vbf1/kidsloc-app` (private repositories are supported).
- Production branch: `main`.
- Root directory: `web/nextjs_app`.
- Framework preset: Next.js (Static HTML Export), or configure the values below manually.
- Build command: `npm run build`.
- Build output directory: `out`.
- Node.js version: `22`.

## Build environment variables

Set these in Cloudflare Pages for Production and Preview as appropriate:

- `NEXT_PUBLIC_BASE_PATH`: leave the value empty (root path; do not set `/kidsloc-app`).
- `NEXT_PUBLIC_SUPABASE_URL`: `https://wfwohnssvftegnhwdzmt.supabase.co`.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: use the existing Supabase publishable/anon client key already configured for the app.

Never add the Supabase `service_role` key to a client-side build.

## Free-plan guardrails

Use only the Cloudflare Free plan. Do not enable paid Workers, paid add-ons, or a paid plan. The current static export uses Pages static hosting; do not migrate the app to server-side Next.js features without a separate cost and compatibility review.

## Cutover checklist

1. Create and deploy the Cloudflare Pages project while GitHub Pages remains active.
2. Verify the Cloudflare `pages.dev` URL: login route, assets, Supabase authentication, password reset, deep links, and mobile layout.
3. Update the Android WebView app URL only after the new site passes checks, if it is currently hard-coded to GitHub Pages.
4. Keep GitHub Pages available until web and APK checks pass.
5. Only then change the GitHub repository to private. Confirm Cloudflare's GitHub App still has access to the private repository.

No custom domain is required; the free `pages.dev` hostname can be used initially.
