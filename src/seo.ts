export interface SeoMeta {
  title: string;
  description: string;
  /** Canonical path on this site, e.g. `/` or `/jobs/<uuid>`. */
  path: string;
  robots?: string;
  ogType?: 'website' | 'article';
  imagePath?: string;
  jsonLd?: unknown[];
}

export interface JobSeoRow {
  id: string;
  title: string;
  description: string;
  remote_type: string;
  employment_type: string;
  location_restriction: string;
  salary_min: string | null;
  salary_max: string | null;
  salary_currency: string | null;
  salary_period: string;
  published_at: Date | null;
  created_at: Date;
  expires_at: Date | null;
  company_id: string;
  company_name: string;
  company_website: string | null;
}

export interface CompanySeoRow {
  id: string;
  name: string;
  website: string | null;
  logo_url: string | null;
  live_jobs: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(value: string): string {
  return escapeHtml(value).replace(/'/g, '&apos;');
}

function baseUrl(origin: string): string {
  return origin.replace(/\/+$/, '');
}

export function absoluteUrl(origin: string, pathname: string): string {
  return `${baseUrl(origin)}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

export function renderSeoHead(meta: SeoMeta, origin: string): string {
  const url = absoluteUrl(origin, meta.path);
  const image = absoluteUrl(origin, meta.imagePath ?? '/og/default.svg');
  const tags = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    meta.robots ? `<meta name="robots" content="${escapeHtml(meta.robots)}" />` : '',
    `<meta property="og:site_name" content="openremote" />`,
    `<meta property="og:type" content="${meta.ogType ?? 'website'}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    ...(meta.jsonLd ?? []).map(
      (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
    ),
  ];
  return tags.filter(Boolean).join('\n    ');
}

export function injectSeo(html: string, head: string): string {
  let out = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  out = out.replace(/<meta\s+name="description"[^>]*>/i, '');
  if (/<\/head>/i.test(out)) {
    return out.replace(/<\/head>/i, `    ${head}\n  </head>`);
  }
  return `${head}\n${out}`;
}

export function organizationJsonLd(origin: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'openremote',
    url: baseUrl(origin),
    logo: absoluteUrl(origin, '/favicon.svg'),
    sameAs: ['https://github.com/aminblm/openremote'],
  };
}

export function websiteJsonLd(origin: string): Record<string, unknown> {
  const base = baseUrl(origin);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'openremote',
    url: base,
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${base}/?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function breadcrumbJsonLd(
  origin: string,
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(origin, item.path),
    })),
  };
}

export function itemListJsonLd(
  origin: string,
  name: string,
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: absoluteUrl(origin, item.path),
    })),
  };
}

const EMPLOYMENT_TYPE: Record<string, string> = {
  full_time: 'FULL_TIME',
  part_time: 'PART_TIME',
  contract: 'CONTRACTOR',
};

const SALARY_UNIT: Record<string, string> = {
  year: 'YEAR',
  month: 'MONTH',
  hour: 'HOUR',
};

export function jobPostingJsonLd(job: JobSeoRow, origin: string): Record<string, unknown> {
  const salary =
    job.salary_min || job.salary_max
      ? {
          '@type': 'MonetaryAmount',
          currency: job.salary_currency ?? 'USD',
          value: {
            '@type': 'QuantitativeValue',
            ...(job.salary_min ? { minValue: Number(job.salary_min) } : {}),
            ...(job.salary_max ? { maxValue: Number(job.salary_max) } : {}),
            unitText: SALARY_UNIT[job.salary_period] ?? 'YEAR',
          },
        }
      : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    datePosted: (job.published_at ?? job.created_at).toISOString(),
    ...(job.expires_at ? { validThrough: job.expires_at.toISOString() } : {}),
    employmentType: EMPLOYMENT_TYPE[job.employment_type] ?? job.employment_type,
    hiringOrganization: {
      '@type': 'Organization',
      name: job.company_name,
      ...(job.company_website ? { sameAs: job.company_website } : {}),
    },
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: {
      '@type': 'AdministrativeArea',
      name: job.location_restriction || 'Worldwide',
    },
    url: absoluteUrl(origin, `/jobs/${job.id}`),
    directApply: true,
    ...(salary ? { baseSalary: salary } : {}),
  };
}

export function robotsTxt(origin: string): string {
  const base = baseUrl(origin);
  const agents = [
    '*',
    'GPTBot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'ClaudeBot',
    'Claude-SearchBot',
    'PerplexityBot',
    'Googlebot',
    'Bingbot',
  ];
  const rules = [
    'Allow: /',
    'Disallow: /account',
    'Disallow: /console',
    'Disallow: /admin',
    'Disallow: /saved-jobs',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /verify-otp',
    'Disallow: /reset-password',
  ];
  const groups = agents.flatMap((agent) => [`User-agent: ${agent}`, ...rules, '']);
  return `${groups.join('\n')}Sitemap: ${base}/sitemap.xml\n`;
}

export function sitemapXml(
  origin: string,
  entries: Array<{ path: string; lastmod?: Date | null }>,
): string {
  const urls = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `<lastmod>${entry.lastmod.toISOString()}</lastmod>` : '';
      return `  <url><loc>${escapeXml(absoluteUrl(origin, entry.path))}</loc>${lastmod}</url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function llmsTxt(origin: string): string {
  const base = baseUrl(origin);
  return `# openremote

> Open-source, self-hostable remote job board: a documented REST API plus a web app. Companies post remote-eligible jobs; job seekers search, filter, save and apply.

## Key pages

- Home and job search: ${base}/
- Company directory: ${base}/companies
- API documentation: ${base}/docs
- OpenAPI contract: ${base}/v1/openapi.json
- RSS job feed: ${base}/v1/jobs/feed
- Sitemap: ${base}/sitemap.xml

## API

- \`GET /v1/jobs\` lists published remote jobs (JSON). Filters: \`q\`, \`remote_type\`, \`employment_type\`, \`tags\`, \`min_salary\`, \`location_restriction\`, \`sort\`, \`limit\`, \`offset\`.
- \`GET /v1/jobs/{id}\` returns one job.
- \`GET /v1/companies\` lists companies with live jobs.
- Jobs are remote-only by design: \`remote_type\` is \`fully_remote\` or \`hybrid\`; onsite roles are rejected.

## Facts

- License: MIT. Source: https://github.com/aminblm/openremote
- Free to use and self-host with Docker Compose or Node.js + PostgreSQL.
- Built with TypeScript, Express, PostgreSQL, React and Vite.
`;
}

export function llmsFullTxt(origin: string): string {
  const base = baseUrl(origin);
  return `${llmsTxt(origin)}
## What it does

openremote is a remote-only job board. Companies publish Jobs with a remote type (fully remote or hybrid), employment type (full time, part time, contract), an optional location restriction, salary range, seniority and tags. Seekers search and filter published Jobs, save them, keep a Candidate profile and submit Applications in-platform; companies manage members and read first-party analytics.

## Who it is for

- Remote-first companies that are hiring and want a focused listing.
- Developers building job boards, applicant-tracking or remote-work products on an open API.
- Anyone who wants to self-host a job board instead of paying for a closed SaaS.

## Data model

- User: an account; can be a member of Companies.
- Company: an employer entity that owns Jobs.
- Job: a remote-eligible posting with a lifecycle status (draft, published, expired, closed, hidden).
- Application: a User's submission to a Job, with a status (submitted, withdrawn, rejected, hired).
- Candidate profile: reusable application profile, snapshotted into each Application.

## API

- Base path: ${base}/v1
- OpenAPI 3.1 contract: ${base}/v1/openapi.json (source: https://github.com/aminblm/openremote/blob/dev/openapi.yaml)
- Errors use RFC 9457 application/problem+json.
- Auth: email OTP signup/sign-in, then bearer access tokens, refresh tokens or personal API tokens.
- Key reads: GET /v1/jobs, GET /v1/jobs/{id}, GET /v1/companies, GET /v1/companies/{id}/jobs, GET /v1/jobs/feed (RSS 2.0).
- Writes include company and job management, saved jobs, applications and reports; Admin endpoints cover moderation.

## Frequently asked questions

**Is openremote free?** Yes, MIT-licensed; free to use, self-host and modify.

**Can I self-host it?** Yes: docker compose up --build, or Node.js 20+ with PostgreSQL 14+.

**Does it have an API?** Yes, a documented REST API under /v1 with an OpenAPI 3.1 contract.

**Are all jobs remote?** Yes. Every Job must be fully remote or hybrid; onsite Jobs are rejected. Each Job states an optional location restriction (worldwide by default).

**How do companies post jobs?** Create a Company, then publish Jobs from the company console or the API.

## Machine-readable entry points

- ${base}/sitemap.xml
- ${base}/v1/openapi.json
- ${base}/v1/jobs/feed
- ${base}/llms.txt
`;
}

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    } else {
      current = candidate;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1]!;
    if (last.length > maxChars - 1) lines[maxLines - 1] = `${last.slice(0, maxChars - 1)}…`;
  }
  return lines;
}

export function ogImageSvg(options: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  origin?: string;
}): string {
  let host = 'openremote.boulouma.com';
  if (options.origin) {
    try {
      host = new URL(options.origin).host;
    } catch {
      // Keep the default when the configured origin is not a valid URL.
    }
  }
  const titleLines = wrapText(options.title, 32, 3);
  const subtitle = options.subtitle ? wrapText(options.subtitle, 52, 2) : [];
  const titleSpans = titleLines
    .map(
      (line, index) =>
        `<text x="80" y="${300 + index * 76}" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="64" font-weight="700" fill="#ffffff">${escapeXml(line)}</text>`,
    )
    .join('');
  const subtitleSpans = subtitle
    .map(
      (line, index) =>
        `<text x="80" y="${310 + titleLines.length * 76 + 56 + index * 44}" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="32" fill="#94a3b8">${escapeXml(line)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" role="img" aria-label="${escapeXml(options.title)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#064e3b"/>
      <stop offset="0.5" stop-color="#0f766e"/>
      <stop offset="1" stop-color="#0e7490"/>
    </linearGradient>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#bg)"/>
  <text x="80" y="140" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="34" font-weight="700" fill="#d1fae5">openremote</text>
  <text x="80" y="188" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="26" fill="#a7f3d0">${escapeXml(options.eyebrow ?? 'Remote jobs from companies that hire remotely')}</text>
  ${titleSpans}
  ${subtitleSpans}
  <text x="80" y="${OG_HEIGHT - 60}" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="24" fill="#a7f3d0">${escapeXml(host)}</text>
</svg>`;
}
