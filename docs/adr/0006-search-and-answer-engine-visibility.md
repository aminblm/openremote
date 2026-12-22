# 0006 — Search and answer engine visibility for the web SPA

## Status

Accepted. Extends [0003](0003-same-origin-spa-web-frontend.md) (same-origin SPA on the bearer API).

## Context

The web app is a client-rendered React SPA: Express serves one static `index.html` for every non-API GET. That is fine for people, but search engines and, more importantly, AI answer engines (ChatGPT, Claude, Perplexity, Gemini, Copilot) mostly read the raw HTML. Before this decision the site had one static `<title>`, one description, no canonical, no Open Graph or Twitter tags, no structured data, no `robots.txt` or `sitemap.xml` of its own, and no `llms.txt`. Every route looked identical to a crawler.

The options were:

1. Leave the SPA as is and rely on Google's JavaScript rendering.
2. Keep the SPA body, but generate the document head (title, description, canonical, social tags, JSON-LD) on the server per route, and publish the crawl artifacts.
3. Full server-side rendering (`renderToString` + `hydrateRoot`) of the public routes.

Option 1 loses every non-JS crawler, which is most answer engines. Option 3 is the strongest for content, but the app is auth-heavy (localStorage-backed sessions, providers that assume a browser), and hydrating it safely means making the whole tree SSR-safe and dehydrating every query cache entry. That is a large, risky refactor for an SPA whose public content is a small part of the tree.

## Decision

- Express generates the head for every SPA route: per-route `<title>`, description, canonical, Open Graph and Twitter tags, and `robots`.
- Canonical origin is `APP_URL` (`https://openremote.boulouma.com` in production). Query strings are not canonical; the path is.
- Public routes are indexable: `/`, `/companies`, `/companies/{id}` (while the company has at least one live Job), and live `/jobs/{id}`. Everything behind auth (`/login`, `/register`, `/verify-otp`, `/reset-password`, `/account`, `/console`, `/admin`, `/saved-jobs`) is `noindex, nofollow`. Closed and expired Jobs are `noindex, follow` and carry no `JobPosting`.
- Structured data is emitted as JSON-LD: `Organization` and `WebSite` (with `SearchAction`) site-wide, `ItemList` on the home page, `BreadcrumbList` on detail pages, and `JobPosting` on every live Job.
- The server publishes `robots.txt` (explicitly allowing the main AI crawlers), a database-backed `sitemap.xml`, `llms.txt`, and SVG Open Graph images (`/og/default.svg`, `/og/jobs/{id}.svg`).
- The SPA body itself is unchanged for now. Full SSR remains a possible follow-up and would supersede this decision for the public routes if taken.

## Consequences

- Non-JS crawlers now see the correct title, description, canonical, social card and structured job data for every public route.
- The head is generated per request from the database, so a Job's metadata reflects its current state; the sitemap updates with it.
- The HTML body is still empty for non-JS crawlers. `JobPosting` JSON-LD and meta descriptions carry the content they need, but full-text AEO would need option 3 later.
- SVG Open Graph images are not supported by every social platform (Twitter/Facebook prefer PNG); the static meta tags remain correct regardless.
- Private routes are excluded twice (`robots.txt` and `noindex`), which is intentional: `robots.txt` stops crawling, `noindex` stops indexing if a URL is linked from elsewhere.
- Redirects from `http://` and `www.` to the canonical origin are a Cloudflare setting, outside the app.
