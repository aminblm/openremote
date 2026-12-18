import type { DiscoveryParams } from './discovery.js';

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function feedWebUrl(appUrl: string, params: DiscoveryParams): string {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.remoteType) qs.set('remote_type', params.remoteType);
  if (params.employmentType) qs.set('employment_type', params.employmentType);
  if (params.tags.length > 0) qs.set('tags', params.tags.join(','));
  if (params.minSalary !== undefined) qs.set('min_salary', String(params.minSalary));
  if (params.locationRestriction) qs.set('location_restriction', params.locationRestriction);
  if (params.sort === 'relevance') qs.set('sort', 'relevance');
  const query = qs.toString();
  return `${appUrl}/${query ? `?${query}` : ''}`;
}

function filterSummary(params: DiscoveryParams): string {
  const parts: string[] = [];
  if (params.q) parts.push(`search “${params.q}”`);
  if (params.remoteType) parts.push(`remote type: ${params.remoteType}`);
  if (params.employmentType) parts.push(`employment type: ${params.employmentType}`);
  if (params.tags.length > 0) parts.push(`tags: ${params.tags.join(', ')}`);
  if (params.minSalary !== undefined) parts.push(`min salary: ${params.minSalary}`);
  if (params.locationRestriction) parts.push(`location: ${params.locationRestriction}`);
  if (params.sort === 'relevance') parts.push('sorted by relevance');
  return parts.length > 0 ? `Jobs matching ${parts.join(' · ')}` : 'Latest remote Jobs';
}

function formatSalary(salary: Record<string, any> | null): string | null {
  if (!salary) return null;
  const { min, max, currency, period } = salary as {
    min: number | null;
    max: number | null;
    currency: string;
    period: string;
  };
  const per = period === 'year' ? 'per year' : period === 'month' ? 'per month' : 'per hour';
  if (min !== null && max !== null) return `${currency} ${min} - ${max} ${per}`;
  if (min !== null) return `From ${currency} ${min} ${per}`;
  if (max !== null) return `Up to ${currency} ${max} ${per}`;
  return null;
}

function excerpt(description: string): string {
  const plain = description.replace(/\s+/g, ' ').trim();
  if (plain.length <= 400) return plain;
  return `${plain.slice(0, 400)}…`;
}

export function renderJobsFeed(
  jobs: Array<Record<string, any>>,
  params: DiscoveryParams,
  appUrl: string,
): string {
  const link = feedWebUrl(appUrl, params);
  const newest = jobs.reduce<string | null>((latest, job) => {
    if (!job.published_at) return latest;
    if (!latest) return job.published_at as string;
    return new Date(job.published_at).getTime() > new Date(latest).getTime() ? job.published_at : latest;
  }, null);

  const items = jobs.map((job) => {
    const jobUrl = `${appUrl}/jobs/${job.id}`;
    const lines: string[] = [`Company: ${job.company.name}`, `Location: ${job.location_restriction}`];
    const salary = formatSalary(job.salary);
    if (salary) lines.push(`Salary: ${salary}`);
    const description = `${lines.join('\n')}\n\n${excerpt(job.description)}`;
    const categories = (job.tags as string[]).map((tag) => `      <category>${escapeXml(tag)}</category>`);
    return [
      '    <item>',
      `      <title>${escapeXml(job.title)}</title>`,
      `      <link>${escapeXml(jobUrl)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(jobUrl)}</guid>`,
      ...(job.published_at
        ? [`      <pubDate>${new Date(job.published_at).toUTCString()}</pubDate>`]
        : []),
      ...categories,
      `      <description>${escapeXml(description)}</description>`,
      '    </item>',
    ].join('\n');
  });

  const channelLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    '    <title>openremote Jobs</title>',
    `    <link>${escapeXml(link)}</link>`,
    `    <description>${escapeXml(filterSummary(params))}</description>`,
    ...(newest ? [`    <lastBuildDate>${new Date(newest).toUTCString()}</lastBuildDate>`] : []),
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ];
  return channelLines.join('\n');
}
