import "server-only";

import { analyticsdata_v1beta, google } from "googleapis";
import {
  normalizeDevices,
  normalizePages,
  normalizeSites,
  normalizeSources,
  normalizeSummary,
  normalizeTrend,
  reportMetricTotal,
} from "@/lib/google/analytics-normalization";
import { dateRanges } from "@/lib/google/analytics-range";
import { dayCount } from "@/lib/date-range";
import type { WebsiteAnalyticsSnapshot } from "@/lib/google/analytics-types";
import { bustCache, withCache } from "@/lib/server-cache";

const ANALYTICS_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
/** Fresh for a minute; an older copy (up to 30 min) is served at once while GA4 refreshes in the background. */
const CACHE_TTL_SECONDS = 60;
const HARMONY_GA4_PROPERTY_ID = "433407977";

type ReportRequest = analyticsdata_v1beta.Schema$RunReportRequest;
type FilterExpression = analyticsdata_v1beta.Schema$FilterExpression;

export class GoogleAnalyticsConfigurationError extends Error {
  missing: string[];

  constructor(missing: string[]) {
    super(`Google Analytics is not configured. Missing: ${missing.join(", ")}`);
    this.name = "GoogleAnalyticsConfigurationError";
    this.missing = missing;
  }
}

// One authenticated GA4 client per server instance, so its access token is reused instead of signing in on every load.
let analyticsClient: { key: string; client: analyticsdata_v1beta.Analyticsdata } | null = null;
function analyticsDataClient(clientEmail: string, privateKey: string) {
  const key = clientEmail + ":" + privateKey.length;
  if (analyticsClient?.key === key) return analyticsClient.client;
  const auth = new google.auth.GoogleAuth({
    credentials: { client_email: clientEmail, private_key: privateKey },
    scopes: [ANALYTICS_SCOPE],
  });
  analyticsClient = { key, client: google.analyticsdata({ version: "v1beta", auth }) };
  return analyticsClient.client;
}

function analyticsConfiguration() {
  const propertyId = HARMONY_GA4_PROPERTY_ID;
  const clientEmail = process.env.GA4_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  const privateKey = (process.env.GA4_SERVICE_ACCOUNT_PRIVATE_KEY ?? "")
    .trim()
    .replace(/\\n/g, "\n");

  const missing = [
    !propertyId && "GA4_PROPERTY_ID",
    !clientEmail && "GA4_SERVICE_ACCOUNT_EMAIL",
    !privateKey && "GA4_SERVICE_ACCOUNT_PRIVATE_KEY",
  ].filter((value): value is string => Boolean(value));
  if (missing.length) throw new GoogleAnalyticsConfigurationError(missing);
  if (!/^\d+$/.test(propertyId)) {
    throw new GoogleAnalyticsConfigurationError([
      "GA4_PROPERTY_ID (must be the numeric property ID)",
    ]);
  }
  if (!clientEmail.endsWith(".iam.gserviceaccount.com")) {
    throw new GoogleAnalyticsConfigurationError([
      "GA4_SERVICE_ACCOUNT_EMAIL (must be a service-account email)",
    ]);
  }
  if (!privateKey.includes("BEGIN PRIVATE KEY")) {
    throw new GoogleAnalyticsConfigurationError([
      "GA4_SERVICE_ACCOUNT_PRIVATE_KEY (invalid private key)",
    ]);
  }

  return { propertyId, clientEmail, privateKey };
}

function exactDimensionFilter(
  fieldName: string,
  value: string,
): FilterExpression {
  return {
    filter: {
      fieldName,
      stringFilter: {
        matchType: "EXACT",
        value,
        caseSensitive: false,
      },
    },
  };
}

function reportFilter(hostname: string | null, eventName?: string) {
  const expressions: FilterExpression[] = [];
  if (hostname) expressions.push(exactDimensionFilter("hostName", hostname));
  if (eventName) expressions.push(exactDimensionFilter("eventName", eventName));
  if (expressions.length === 0) return undefined;
  if (expressions.length === 1) return expressions[0];
  return { andGroup: { expressions } } satisfies FilterExpression;
}

function range(start: string, end: string) {
  return [{ startDate: start, endDate: end }];
}

function summaryRequest(
  start: string,
  end: string,
  hostname: string | null,
): ReportRequest {
  return {
    dateRanges: range(start, end),
    metrics: [
      { name: "activeUsers" },
      { name: "totalUsers" },
      { name: "newUsers" },
      { name: "sessions" },
      { name: "engagedSessions" },
      { name: "screenPageViews" },
      { name: "engagementRate" },
      { name: "bounceRate" },
      { name: "userEngagementDuration" },
    ],
    dimensionFilter: reportFilter(hostname),
    keepEmptyRows: true,
  };
}

function leadRequest(
  start: string,
  end: string,
  hostname: string | null,
  byDate: boolean,
): ReportRequest {
  return {
    dateRanges: range(start, end),
    dimensions: byDate ? [{ name: "date" }] : [],
    metrics: [{ name: "eventCount" }],
    dimensionFilter: reportFilter(hostname, "generate_lead"),
    orderBys: byDate ? [{ dimension: { dimensionName: "date" } }] : [],
    keepEmptyRows: true,
  };
}

function reportRequestsFor(
  selected: { from: string; to: string },
  hostname: string | null,
): { first: ReportRequest[]; second: ReportRequest[]; third: ReportRequest[]; ranges: ReturnType<typeof dateRanges> } {
  const ranges = dateRanges(selected);
  const current = ranges.current;
  const previous = ranges.previous;

  return {
    ranges,
    // Previous period, day by day, for the dashed comparison line.
    third: [
      {
        dateRanges: range(previous.start, previous.end),
        dimensions: [{ name: "date" }],
        metrics: [
          { name: "activeUsers" },
          { name: "sessions" },
          { name: "screenPageViews" },
        ],
        dimensionFilter: reportFilter(hostname),
        orderBys: [{ dimension: { dimensionName: "date" } }],
        keepEmptyRows: true,
      },
      leadRequest(previous.start, previous.end, hostname, true),
    ],
    first: [
      summaryRequest(current.start, current.end, hostname),
      summaryRequest(previous.start, previous.end, hostname),
      leadRequest(current.start, current.end, hostname, true),
      leadRequest(previous.start, previous.end, hostname, false),
      {
        dateRanges: range(current.start, current.end),
        dimensions: [
          { name: "hostName" },
          { name: "streamId" },
          { name: "streamName" },
        ],
        metrics: [
          { name: "activeUsers" },
          { name: "sessions" },
          { name: "screenPageViews" },
        ],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: "25",
      },
    ],
    second: [
      {
        dateRanges: range(current.start, current.end),
        dimensions: [{ name: "date" }],
        metrics: [
          { name: "activeUsers" },
          { name: "sessions" },
          { name: "screenPageViews" },
        ],
        dimensionFilter: reportFilter(hostname),
        orderBys: [{ dimension: { dimensionName: "date" } }],
        keepEmptyRows: true,
      },
      {
        dateRanges: range(current.start, current.end),
        dimensions: [
          { name: "sessionSourceMedium" },
          { name: "sessionCampaignName" },
          { name: "sessionDefaultChannelGroup" },
        ],
        metrics: [
          { name: "sessions" },
          { name: "activeUsers" },
          { name: "engagedSessions" },
        ],
        dimensionFilter: reportFilter(hostname),
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: "25",
      },
      {
        dateRanges: range(current.start, current.end),
        dimensions: [
          { name: "sessionSourceMedium" },
          { name: "sessionCampaignName" },
          { name: "sessionDefaultChannelGroup" },
        ],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: reportFilter(hostname, "generate_lead"),
        orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
        limit: "25",
      },
      {
        dateRanges: range(current.start, current.end),
        dimensions: [
          { name: "hostName" },
          { name: "pagePathPlusQueryString" },
          { name: "pageTitle" },
        ],
        metrics: [
          { name: "screenPageViews" },
          { name: "activeUsers" },
          { name: "userEngagementDuration" },
        ],
        dimensionFilter: reportFilter(hostname),
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: "25",
      },
      {
        dateRanges: range(current.start, current.end),
        dimensions: [{ name: "deviceCategory" }],
        metrics: [{ name: "activeUsers" }, { name: "sessions" }],
        dimensionFilter: reportFilter(hostname),
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
        limit: "10",
      },
    ],
  };
}

function realtimeMetricTotal(
  report: analyticsdata_v1beta.Schema$RunRealtimeReportResponse | undefined,
) {
  return Number(report?.rows?.[0]?.metricValues?.[0]?.value ?? 0) || 0;
}

function realtimeEventCounts(
  report: analyticsdata_v1beta.Schema$RunRealtimeReportResponse | undefined,
) {
  const counts = new Map<string, number>();
  let eventCount = 0;
  for (const row of report?.rows ?? []) {
    const eventName = row.dimensionValues?.[0]?.value ?? "";
    const count = Number(row.metricValues?.[0]?.value ?? 0) || 0;
    counts.set(eventName, count);
    eventCount += count;
  }
  return {
    eventCount,
    sessions: counts.get("session_start") ?? 0,
    pageViews: counts.get("page_view") ?? 0,
    leads: counts.get("generate_lead") ?? 0,
    eventBreakdown: Array.from(counts, ([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8),
  };
}
function realtimePageRows(
  report: analyticsdata_v1beta.Schema$RunRealtimeReportResponse | undefined,
) {
  return (report?.rows ?? []).map((row) => ({
    name: row.dimensionValues?.[0]?.value?.trim() || "Untitled page",
    views: Number(row.metricValues?.[0]?.value ?? 0) || 0,
  }));
}

function realtimeBreakdownRows(
  report: analyticsdata_v1beta.Schema$RunRealtimeReportResponse | undefined,
) {
  return (report?.rows ?? []).map((row) => ({
    name: row.dimensionValues?.map((value) => value.value?.trim()).filter(Boolean).join(", ") || "Unknown",
    value: Number(row.metricValues?.[0]?.value ?? 0) || 0,
  }));
}

function realtimeTrendRows(
  report: analyticsdata_v1beta.Schema$RunRealtimeReportResponse | undefined,
) {
  const byMinute = new Map<number, { activeUsers: number; pageViews: number; events: number }>();
  for (const row of report?.rows ?? []) {
    const minute = Number(row.dimensionValues?.[0]?.value ?? 0) || 0;
    byMinute.set(minute, {
      activeUsers: Number(row.metricValues?.[0]?.value ?? 0) || 0,
      pageViews: Number(row.metricValues?.[1]?.value ?? 0) || 0,
      events: Number(row.metricValues?.[2]?.value ?? 0) || 0,
    });
  }
  return Array.from({ length: 30 }, (_, index) => {
    const minute = 29 - index;
    const point = byMinute.get(minute) ?? { activeUsers: 0, pageViews: 0, events: 0 };
    return {
      minute,
      label: minute === 0 ? "Now" : `${minute}m`,
      ...point,
    };
  });
}
async function loadWebsiteAnalytics(
  range: { from: string; to: string },
  hostname: string | null,
): Promise<WebsiteAnalyticsSnapshot> {
  const { propertyId, clientEmail, privateKey } = analyticsConfiguration();
  const analytics = analyticsDataClient(clientEmail, privateKey);
  const { first, second, third, ranges } = reportRequestsFor(range, hostname);

  const [firstBatch, secondBatch, thirdBatch, realtimeUsers, realtimeEvents, realtimePages, realtimeTrend, realtimeDevices, realtimeLocations] =
    await Promise.all([
    analytics.properties.batchRunReports({
      property: `properties/${propertyId}`,
      requestBody: { requests: first },
    }),
    analytics.properties.batchRunReports({
      property: `properties/${propertyId}`,
      requestBody: { requests: second },
    }),
    analytics.properties.batchRunReports({
      property: `properties/${propertyId}`,
      requestBody: { requests: third },
    }),
    analytics.properties.runRealtimeReport({
      property: "properties/" + propertyId,
      requestBody: { metrics: [{ name: "activeUsers" }] },
    }),
    analytics.properties.runRealtimeReport({
      property: "properties/" + propertyId,
      requestBody: {
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "eventCount" }],
        limit: "50",
      },
    }),
    analytics.properties.runRealtimeReport({
      property: "properties/" + propertyId,
      requestBody: {
        dimensions: [{ name: "unifiedScreenName" }],
        metrics: [{ name: "screenPageViews" }],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: "10",
      },
    }),
    analytics.properties.runRealtimeReport({
      property: "properties/" + propertyId,
      requestBody: {
        dimensions: [{ name: "minutesAgo" }],
        metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "eventCount" }],
        orderBys: [{ dimension: { dimensionName: "minutesAgo", orderType: "NUMERIC" } }],
        limit: "30",
      },
    }),
    analytics.properties.runRealtimeReport({
      property: "properties/" + propertyId,
      requestBody: {
        dimensions: [{ name: "deviceCategory" }],
        metrics: [{ name: "activeUsers" }],
        orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
        limit: "5",
      },
    }),
    analytics.properties.runRealtimeReport({
      property: "properties/" + propertyId,
      requestBody: {
        dimensions: [{ name: "city" }, { name: "country" }],
        metrics: [{ name: "activeUsers" }],
        orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
        limit: "8",
      },
    }),
  ]);

  const firstReports = firstBatch.data.reports ?? [];
  const secondReports = secondBatch.data.reports ?? [];
  const thirdReports = thirdBatch.data.reports ?? [];
  const currentLeads = reportMetricTotal(firstReports[2]);
  const previousLeads = reportMetricTotal(firstReports[3]);
  const realtimeCounts = realtimeEventCounts(realtimeEvents.data);

  return {
    source: "ga4",
    fetchedAt: new Date().toISOString(),
    propertyId,
    days: dayCount(range.from, range.to),
    selectedHostname: hostname,
    dateRange: ranges,
    summary: normalizeSummary(firstReports[0], currentLeads),
    previousSummary: normalizeSummary(firstReports[1], previousLeads),
    trend: normalizeTrend(
      secondReports[0],
      firstReports[2],
      ranges.current.start,
      ranges.current.end,
    ),
    previousTrend: normalizeTrend(
      thirdReports[0],
      thirdReports[1],
      ranges.previous.start,
      ranges.previous.end,
    ),
    sources: normalizeSources(secondReports[1], secondReports[2]),
    pages: normalizePages(secondReports[3]),
    devices: normalizeDevices(secondReports[4]),
    sites: normalizeSites(firstReports[4]),
      realtime: {
      activeUsers: realtimeMetricTotal(realtimeUsers.data),
      ...realtimeCounts,
      pages: realtimePageRows(realtimePages.data),
      trend: realtimeTrendRows(realtimeTrend.data),
      devices: realtimeBreakdownRows(realtimeDevices.data),
      locations: realtimeBreakdownRows(realtimeLocations.data),
      events: Array.from(realtimeCounts.eventBreakdown),
    },
  };
}

export function isSafeAnalyticsHostname(value: string) {
  return (
    value.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
      value,
    )
  );
}

export async function fetchWebsiteAnalytics(
  range: { from: string; to: string },
  hostname: string | null,
  force = false,
) {
  const key = `ga4:${range.from}:${range.to}:${hostname ?? "all"}`;
  if (force) bustCache(key);
  // Shared by everyone on this instance: concurrent viewers wait on one GA4 load, repeats are instant.
  return withCache(key, CACHE_TTL_SECONDS, () => loadWebsiteAnalytics(range, hostname));
}

export function websiteAnalyticsErrorMessage(error: unknown) {
  const status = Number(
    (error as { response?: { status?: unknown }; code?: unknown } | null)?.response
      ?.status ?? (error as { code?: unknown } | null)?.code,
  );
  if (status === 403) {
    return "The GA4 service account cannot read this property. Add its email as a Viewer in GA4 Property access management and confirm the Google Analytics Data API is enabled.";
  }
  if (status === 404) {
    return "The configured GA4 property was not found. Confirm GA4_PROPERTY_ID contains the numeric property ID, not the G- measurement ID.";
  }
  if (status === 400) {
    return "Google Analytics rejected the report request. Confirm this is a GA4 property and the configured property ID is correct.";
  }
  return error instanceof Error
    ? error.message
    : "Google Analytics data could not be loaded.";
}
