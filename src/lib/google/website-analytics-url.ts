// Shared by the Website Analytics page and the sidebar preload, so both use the same cache entry.
export const WEBSITE_ANALYTICS_HOSTNAME = "www.harmonymedspafl.com";

export function websiteAnalyticsCacheKey(from: string, to: string) {
  return `website-analytics:${from}:${to}`;
}

export function websiteAnalyticsUrl(
  from: string,
  to: string,
  options: { hostname?: string | null; refresh?: boolean } = {},
) {
  const params = new URLSearchParams({ from, to, range: "custom" });
  const hostname = options.hostname === undefined ? WEBSITE_ANALYTICS_HOSTNAME : options.hostname;
  if (hostname) params.set("hostname", hostname);
  if (options.refresh) params.set("refresh", "1");
  return `/api/google-analytics/overview?${params.toString()}`;
}
