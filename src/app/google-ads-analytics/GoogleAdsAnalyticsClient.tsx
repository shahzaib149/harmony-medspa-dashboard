"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import GoogleAdsWorkspace, {
  type WorkspaceTab,
} from "./components/GoogleAdsWorkspace";
import type {
  AdGroup,
  Campaign,
  Creative,
  Keyword,
  WorkspaceSnapshot,
} from "./workspace-types";
import { DASHBOARD_REFRESH_EVENT } from "@/lib/dashboard-refresh";
import h from "@/components/campaigns/workspace/campaign-head.module.css";
import ao from "./components/ads.module.css";
import DateRangeFilter from "@/components/ui/DateRangeFilter";
import { dateRangeParams, formatRangeLabel, type DateRangeInput, type ResolvedDateRange } from "@/lib/date-range";
import { ADS_DATE_PRESETS, ADS_MAX_DAYS, adsRangeQuery, adsSelection, resolveAdsRange } from "@/lib/google/ads-range";

type AdsRange = Pick<ResolvedDateRange, "from" | "to" | "days">;

export type { AdGroup, Campaign, Creative, Keyword } from "./workspace-types";

const VALID_TABS: WorkspaceTab[] = [
  "overview",
  "campaigns",
  "ad-groups",
  "ads",
  "keywords",
  "search-terms",
  "conversions",
  "workflow",
  "ai-suggestions",
];

const TAB_ROUTES: Record<WorkspaceTab, string> = {
  overview: "/google-ads-analytics",
  campaigns: "/google-ads-analytics/campaigns",
  "ad-groups": "/google-ads-analytics/ad-groups",
  ads: "/google-ads-analytics/ads",
  keywords: "/google-ads-analytics/keywords",
  "search-terms": "/google-ads-analytics/search-terms",
  conversions: "/google-ads-analytics/conversions",
  workflow: "/google-ads-analytics/publishing",
  "ai-suggestions": "/google-ads-analytics/ai-suggestions",
};

// Short, so in-app navigation picks up a finished sync quickly; the server
// rebuilds its own cache as soon as a newer sync has run.
const WORKSPACE_CACHE_TTL_MS = 30 * 1000;
type WorkspaceResult = {
  snapshot: WorkspaceSnapshot;
  syncError: string | null;
};
const workspaceCache = new Map<
  string,
  WorkspaceResult & { expiresAt: number }
>();
const workspaceRequests = new Map<string, Promise<WorkspaceResult>>();

function WorkspaceSkeleton() {
  return (
    <div className="animate-pulse space-y-5" aria-label="Loading Google Ads data">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-28 rounded-2xl border"
            style={{
              borderColor: "var(--border-subtle)",
              background: "var(--surface-1)",
            }}
          />
        ))}
      </div>
      <div
        className="h-14 rounded-2xl border"
        style={{
          borderColor: "var(--border-subtle)",
          background: "var(--surface-1)",
        }}
      />
      <div
        className="overflow-hidden rounded-2xl border p-4"
        style={{
          borderColor: "var(--border-subtle)",
          background: "var(--surface-1)",
        }}
      >
        <div className="h-10 rounded-xl" style={{ background: "var(--surface-2)" }} />
        <div className="mt-4 space-y-3">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div
              key={item}
              className="h-14 rounded-xl"
              style={{ background: "var(--surface-2)" }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function numeric<T extends Record<string, unknown>>(row: T, key: keyof T) {
  return Number(row[key] ?? 0);
}

function normalizeCampaign(row: Campaign): Campaign {
  return {
    ...row,
    id: row.id || row.resourceName || row.campaignId,
    accountName: row.accountName || "Harmony MedSpa",
    campaignId: String(row.campaignId || ""),
    campaignName: row.campaignName || `Campaign ${row.campaignId}`,
    campaignStatus: row.campaignStatus || "UNKNOWN",
    channelType: row.channelType || "UNSPECIFIED",
    cost: numeric(row, "cost"),
    clicks: numeric(row, "clicks"),
    impressions: numeric(row, "impressions"),
    ctrPct: numeric(row, "ctrPct"),
    conversions: numeric(row, "conversions"),
    conversionValue: numeric(row, "conversionValue"),
    roas: numeric(row, "roas"),
    optimizationScore: numeric(row, "optimizationScore"),
    impressionShare: numeric(row, "impressionShare"),
    impressionShareLostBudget: numeric(row, "impressionShareLostBudget"),
    impressionShareLostRank: numeric(row, "impressionShareLostRank"),
    pulledAt: row.pulledAt || new Date().toISOString(),
  };
}
function normalizeAdGroup(row: AdGroup): AdGroup {
  return {
    ...row,
    id: row.id || row.resourceName || row.adGroupId,
    campaignId: String(row.campaignId || ""),
    campaignName: row.campaignName || "Unresolved campaign",
    adGroupId: String(row.adGroupId || ""),
    adGroupName: row.adGroupName || `Ad group ${row.adGroupId}`,
    adGroupStatus: row.adGroupStatus || "UNKNOWN",
    cost: numeric(row, "cost"),
    clicks: numeric(row, "clicks"),
    impressions: numeric(row, "impressions"),
    ctrPct: numeric(row, "ctrPct"),
    conversions: numeric(row, "conversions"),
    conversionValue: numeric(row, "conversionValue"),
    roas: numeric(row, "roas"),
  };
}

function normalizeCreative(row: Creative): Creative {
  return {
    ...row,
    id: row.id || row.resourceName || row.adId,
    adId: String(row.adId || ""),
    adName: row.adName || `Ad ${row.adId}`,
    adType: row.adType || "UNKNOWN",
    campaignId: String(row.campaignId || ""),
    campaignName: row.campaignName || "Unresolved campaign",
    adGroupName: row.adGroupName || "Unresolved ad group",
    cost: numeric(row, "cost"),
    clicks: numeric(row, "clicks"),
    impressions: numeric(row, "impressions"),
    ctrPct: numeric(row, "ctrPct"),
    conversions: numeric(row, "conversions"),
    conversionValue: numeric(row, "conversionValue"),
    roas: numeric(row, "roas"),
    date: row.date || "",
    creativeTagSuggestions: row.creativeTagSuggestions || "",
    headlines: row.headlines || "",
    descriptions: row.descriptions || "",
    finalUrl: row.finalUrl || "",
    displayUrl: row.displayUrl || "",
    path1: row.path1 || "",
    path2: row.path2 || "",
  };
}

function normalizeKeyword(row: Keyword): Keyword {
  return {
    ...row,
    id: row.id || row.resourceName || row.criterionId || row.keywordText,
    keywordText: row.keywordText || "Unnamed keyword",
    matchType: row.matchType || "UNSPECIFIED",
    campaignId: String(row.campaignId || ""),
    campaignName: row.campaignName || "Unresolved campaign",
    adGroupName: row.adGroupName || "Unresolved ad group",
    cost: numeric(row, "cost"),
    clicks: numeric(row, "clicks"),
    impressions: numeric(row, "impressions"),
    ctrPct: numeric(row, "ctrPct"),
    conversions: numeric(row, "conversions"),
    conversionValue: numeric(row, "conversionValue"),
    roas: numeric(row, "roas"),
  };
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!response.ok || !data)
    throw new Error(data?.error || `Request failed (${response.status})`);
  return data;
}

/**
 * Every Google Ads number and status comes from the Make → Airtable tables:
 * structure tables for current state, daily tables for range metrics.
 */
async function loadWorkspaceSnapshot(
  range: AdsRange,
  force: boolean,
): Promise<WorkspaceResult> {
  const snapshot = await getJson<WorkspaceSnapshot>(
    `/api/google-ads/airtable-workspace?${adsRangeQuery(range)}${force ? "&refresh=1" : ""}`,
  );
  return {
    snapshot: {
      ...snapshot,
      campaigns: snapshot.campaigns.map(normalizeCampaign),
      adGroups: snapshot.adGroups.map(normalizeAdGroup),
      ads: snapshot.ads.map(normalizeCreative),
      keywords: snapshot.keywords.map(normalizeKeyword),
    },
    syncError: null,
  };
}

export async function fetchWorkspaceSnapshot(
  range: AdsRange,
  force = false,
  view?: "ads",
): Promise<WorkspaceResult> {
  const key = `${range.from}:${range.to}:${view || "full"}`;
  const cached = workspaceCache.get(key);
  if (!force && cached && cached.expiresAt > Date.now()) return cached;
  const pending = workspaceRequests.get(key);
  if (!force && pending) return pending;

  const request = loadWorkspaceSnapshot(range, force).then((result) => {
    workspaceCache.set(key, {
      ...result,
      expiresAt: Date.now() + WORKSPACE_CACHE_TTL_MS,
    });
    return result;
  });
  workspaceRequests.set(key, request);
  try {
    return await request;
  } finally {
    if (workspaceRequests.get(key) === request) workspaceRequests.delete(key);
  }
}

/** Where the numbers come from and how fresh they are. */
function Freshness({ snapshot, rangeTo }: { snapshot: WorkspaceSnapshot; rangeTo: string }) {
  const through = snapshot.sync?.dataThrough ?? null;
  const stale = !through || rangeTo > through;
  const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const nextDay = through ? new Date(Date.parse(`${through}T12:00:00`) + 86_400_000).toISOString().slice(0, 10) : null;
  return (
    <>
      <span className={ao.fresh} data-stale={stale || undefined}
        title={stale ? "The selected range goes past the last day Make imported. Run the Google Ads scenarios in Make for the missing days." : "Every number on this page comes from the Make to Airtable Google Ads tables."}>
        {stale ? <WifiOff size={12} aria-hidden="true" /> : <Wifi size={12} aria-hidden="true" />}
        {through ? `Data through ${shortDay(through)}` : "No import recorded"}
      </span>
      {stale && nextDay && nextDay <= rangeTo ? `${shortDay(nextDay)} – ${shortDay(rangeTo)} not imported yet · ` : ""}
      Last import {snapshot.sync?.lastRunAt ? new Date(snapshot.sync.lastRunAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "unknown"}
    </>
  );
}

function AnalyticsInner({ routeTab }: { routeTab?: WorkspaceTab }) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const requestedTab = searchParams.get("tab") as WorkspaceTab | null;
  const activeTab =
    routeTab ??
    (requestedTab && VALID_TABS.includes(requestedTab)
      ? requestedTab
      : "overview");
  const rangeKey = searchParams.toString();
  const range = useMemo(() => resolveAdsRange(new URLSearchParams(rangeKey)), [rangeKey]);
  const rangeSelection = useMemo(() => adsSelection(new URLSearchParams(rangeKey)), [rangeKey]);
  const days = range.days;
  const statusFilter = searchParams.get("status") || "";
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setFatalError(null);
      try {
        const result = await fetchWorkspaceSnapshot(range, quiet);
        setSnapshot(result.snapshot);
      } catch (error) {
        setFatalError(
          error instanceof Error
            ? error.message
            : "Google Ads data could not be loaded.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range],
  );

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const refresh = () => void load(true);
    window.addEventListener(DASHBOARD_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(DASHBOARD_REFRESH_EVENT, refresh);
  }, [load]);

  // `campaign` scopes child tabs to one campaign (like Google Ads); undefined keeps the current scope.
  const setTab = (tab: WorkspaceTab, status?: string, campaign?: string | null) => {
    const params = new URLSearchParams();
    for (const key of ["range", "days", "month", "from", "to"]) {
      const value = searchParams.get(key);
      if (value) params.set(key, value);
    }
    if (status) params.set("status", status);
    const scope = campaign === undefined ? searchParams.get("campaign") : campaign;
    if (scope) params.set("campaign", scope);
    router.push(`${TAB_ROUTES[tab]}?${params.toString()}`);
  };
  const setRange = (selection: DateRangeInput) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("days");
    for (const [key, value] of Object.entries(dateRangeParams("range", selection))) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const counts = useMemo(
    () =>
      snapshot
        ? `${snapshot.totals?.campaigns ?? snapshot.campaigns.length} campaigns · ${snapshot.totals?.adGroups ?? snapshot.adGroups.length} ad groups · ${snapshot.totals?.ads ?? snapshot.ads.length} ads`
        : "Connecting inventory",
    [snapshot],
  );

  const runningCampaigns = snapshot ? snapshot.campaigns.filter((c) => c.campaignStatus?.toUpperCase() === "ENABLED").length : 0;
  return (
    <div className={h.page}>
      <header className={h.head} style={{ marginBottom: 26 }}>
        <div className="min-w-0">
          <p className={h.eyebrow}>Paid search · Google Ads</p>
          <h1 className={h.title}>
            <span>Google Ads</span>
            {snapshot ? <span className={h.state} data-running={runningCampaigns > 0 || undefined}><i aria-hidden="true" />{runningCampaigns ? `${runningCampaigns} campaign${runningCampaigns === 1 ? "" : "s"} running` : "Nothing running"}</span> : null}
          </h1>
          <p className={h.lead}>
            {range.preset === "custom" || range.preset === "month" ? range.label : formatRangeLabel(range.from, range.to)}
            {snapshot?.summary?.previousRange ? ` · compared with ${formatRangeLabel(snapshot.summary.previousRange.from, snapshot.summary.previousRange.to)}` : ""}
            {snapshot ? "" : ` · ${counts}`}
          </p>
          {snapshot ? <p className={h.note}><Freshness snapshot={snapshot} rangeTo={range.to} /></p> : null}
        </div>
        <div className={h.headActions}>
          <DateRangeFilter
            size="lg"
            value={rangeSelection}
            onChange={setRange}
            presets={ADS_DATE_PRESETS}
            maxDays={ADS_MAX_DAYS}
            label="Google Ads date range"
          />
          <button type="button" className={h.ghost} onClick={() => void load(true)} disabled={refreshing || loading}>
            {refreshing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
            Refresh
          </button>
        </div>
      </header>
      {fatalError && (
        <div
          className="flex gap-3 rounded-2xl border p-4"
          style={{
            color: "var(--danger-text)",
            background: "var(--danger-bg)",
            borderColor: "var(--danger-border)",
          }}
        >
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-bold">Google Ads workspace could not load</p>
            <p className="mt-1 text-sm leading-6">{fatalError}</p>
            <button
              onClick={() => void load()}
              className="mt-3 rounded-lg border px-3 py-2 text-xs font-bold"
              style={{ borderColor: "var(--danger-border)" }}
            >
              Try again
            </button>
          </div>
        </div>
      )}
      {loading && !snapshot ? (
        <WorkspaceSkeleton />
      ) : (
        snapshot && (
          <GoogleAdsWorkspace
            snapshot={snapshot}
            activeTab={activeTab}
            setTab={setTab}
            statusFilter={statusFilter}
            campaignScope={searchParams.get("campaign") || ""}
            days={days}
          />
        )
      )}
    </div>
  );
}

export default function GoogleAdsAnalyticsClient({
  routeTab,
}: {
  routeTab?: WorkspaceTab;
}) {
  return (
    <Suspense
      fallback={
        <WorkspaceSkeleton />
      }
    >
      <AnalyticsInner routeTab={routeTab} />
    </Suspense>
  );
}
