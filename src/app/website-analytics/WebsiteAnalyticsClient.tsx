"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Clock3,
  Database,
  ExternalLink,
  FileBarChart,
  Globe2,
  Loader2,
  LockKeyhole,
  MousePointerClick,
  RefreshCw,
  Route,
  Target,
  Users,
} from "lucide-react";
import dynamic from "next/dynamic";

// Only the empty state uses these recharts charts, so they load on demand.
const WebsiteLiveActivityChart = dynamic(() => import("@/app/website-analytics/WebsiteAnalyticsCharts").then((m) => m.WebsiteLiveActivityChart), { ssr: false });
const WebsiteRealtimeDeviceChart = dynamic(() => import("@/app/website-analytics/WebsiteAnalyticsCharts").then((m) => m.WebsiteRealtimeDeviceChart), { ssr: false });
import { DASHBOARD_REFRESH_EVENT } from "@/lib/dashboard-refresh";
import { getCachedData, setCachedData } from "@/lib/dashboard-data-cache";
import { websiteAnalyticsCacheKey, websiteAnalyticsUrl } from "@/lib/google/website-analytics-url";
import DateRangeFilter from "@/components/ui/DateRangeFilter";
import { dateRangeParams, formatRangeLabel } from "@/lib/date-range";
import { ANALYTICS_DATE_PRESETS, ANALYTICS_MAX_DAYS, defaultAnalyticsRange, resolveAnalyticsRange } from "@/lib/google/analytics-range";
import type {
  WebsiteAnalyticsRealtime,
  WebsiteAnalyticsSnapshot,
} from "@/lib/google/analytics-types";
import WebsiteAnalyticsReport from "./WebsiteAnalyticsReport";
import w from "./page.module.css";

type AnalyticsError = {
  message: string;
  code?: string;
  missing?: string[];
};

const numberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

function percent(value: number, digits = 1) {
  return `${(value * 100).toFixed(digits)}%`;
}

function Panel({
  eyebrow,
  title,
  description,
  action,
  children,
  className = "",
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 overflow-hidden rounded-2xl border ${className}`}
      style={{
        background: "var(--surface-1)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-soft)",
      }}
    >
      <header
        className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="min-w-0">
          <p
            className="text-[10px] font-bold uppercase tracking-[.16em]"
            style={{ color: "var(--brand-primary-strong)" }}
          >
            {eyebrow}
          </p>
          <h2
            className="mt-1 text-base font-bold tracking-tight sm:text-lg"
            style={{ color: "var(--text-primary)" }}
          >
            {title}
          </h2>
          {description && (
            <p className="mt-1 text-xs leading-5" style={{ color: "var(--text-muted)" }}>
              {description}
            </p>
          )}
        </div>
        {action}
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-5" aria-label="Loading Website Analytics">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div
            key={index}
            className="h-44 animate-pulse rounded-2xl"
            style={{ background: "var(--surface-1)" }}
          />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,.8fr)]">
        <div className="h-[430px] animate-pulse rounded-2xl" style={{ background: "var(--surface-1)" }} />
        <div className="h-[430px] animate-pulse rounded-2xl" style={{ background: "var(--surface-1)" }} />
      </div>
    </div>
  );
}

const HARMONY_HOSTNAME = "www.harmonymedspafl.com";

function SetupState({ error }: { error: AnalyticsError }) {
  const missing = error.missing?.length
    ? error.missing
    : ["GA4_PROPERTY_ID", "GA4_SERVICE_ACCOUNT_EMAIL", "GA4_SERVICE_ACCOUNT_PRIVATE_KEY"];
  const benefits = [
    { icon: Activity, title: "Traffic quality", detail: "Visitors, engagement, and bounce" },
    { icon: Route, title: "Acquisition", detail: "Channels, sources, and campaigns" },
    { icon: Target, title: "Lead outcomes", detail: "Forms and visit-to-lead rate" },
  ];

  return (
    <section
      className="relative overflow-hidden rounded-3xl border"
      style={{
        background: "var(--surface-1)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-soft)",
      }}
    >
      <div
        className="pointer-events-none absolute -right-24 -top-32 size-80 rounded-full blur-3xl"
        style={{ background: "var(--brand-primary-soft)", opacity: 0.72 }}
      />
      <div className="relative grid gap-8 p-5 sm:p-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,.75fr)] lg:gap-12 lg:p-10">
        <div className="flex flex-col justify-center py-2 lg:py-5">
          <span
            className="inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.14em]"
            style={{ color: "var(--warning-text)", background: "var(--warning-bg)" }}
          >
            <span className="size-1.5 rounded-full" style={{ background: "var(--warning-text)" }} />
            Awaiting GA4 access
          </span>
          <h2
            className="mt-5 max-w-2xl text-2xl font-bold tracking-[-.025em] sm:text-4xl"
            style={{ color: "var(--text-primary)" }}
          >
            Your website performance, in one focused view.
          </h2>
          <p className="mt-4 max-w-2xl text-sm leading-7 sm:text-[15px]" style={{ color: "var(--text-muted)" }}>
            Connect Harmony&apos;s Google Analytics property once to turn this workspace into a live view of Harmony Med Spa FL.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {benefits.map(({ icon: Icon, title, detail }) => (
              <div
                key={title}
                className="rounded-2xl border p-4"
                style={{
                  borderColor: "var(--border-subtle)",
                  background: "color-mix(in srgb, var(--surface-2) 76%, transparent)",
                }}
              >
                <Icon size={16} style={{ color: "var(--brand-primary)" }} />
                <p className="mt-3 text-xs font-bold" style={{ color: "var(--text-primary)" }}>{title}</p>
                <p className="mt-1 text-[10px] leading-4" style={{ color: "var(--text-muted)" }}>{detail}</p>
              </div>
            ))}
          </div>
        </div>

        <aside
          className="rounded-3xl border p-5 sm:p-6"
          style={{
            borderColor: "color-mix(in srgb, var(--brand-primary) 20%, var(--border-subtle))",
            background: "color-mix(in srgb, var(--surface-1) 92%, var(--brand-primary-soft))",
            boxShadow: "0 18px 55px rgba(35, 27, 24, .08)",
          }}
        >
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl" style={{ color: "var(--brand-primary-strong)", background: "var(--brand-primary-soft)" }}>
              <Database size={19} />
            </span>
            <div>
              <p className="text-sm font-bold" style={{ color: "var(--text-primary)" }}>Connect Google Analytics</p>
              <p className="mt-0.5 text-[10px]" style={{ color: "var(--text-muted)" }}>One-time, read-only setup</p>
            </div>
          </div>

          <ol className="mt-6 space-y-4">
            {["Get Viewer access to the GA4 property", "Add the service account as a Viewer", "Save the three server credentials in Vercel"].map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold" style={{ color: "var(--brand-primary-strong)", background: "var(--brand-primary-soft)" }}>
                  {index + 1}
                </span>
                <p className="pt-0.5 text-xs font-semibold leading-5" style={{ color: "var(--text-secondary)" }}>{step}</p>
              </li>
            ))}
          </ol>

          <details className="group mt-6 rounded-2xl border" style={{ borderColor: "var(--border-subtle)", background: "var(--surface-1)" }}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-bold" style={{ color: "var(--text-primary)" }}>
              Configuration keys
              <ChevronDown size={14} className="transition-transform group-open:rotate-180" style={{ color: "var(--text-muted)" }} />
            </summary>
            <div className="space-y-2 border-t p-3" style={{ borderColor: "var(--border-subtle)" }}>
              {missing.map((item) => (
                <code key={item} className="block break-all rounded-lg px-3 py-2 text-[10px]" style={{ color: "var(--brand-primary-strong)", background: "var(--surface-2)" }}>
                  {item}
                </code>
              ))}
            </div>
          </details>

          <div className="mt-4 flex items-start gap-2 text-[10px] leading-4" style={{ color: "var(--text-muted)" }}>
            <LockKeyhole size={13} className="mt-0.5 shrink-0" />
            Credentials stay server-side and are never exposed to the browser.
          </div>
        </aside>
      </div>
    </section>
  );
}

function EmptyState({
  hostname,
  realtime,
}: {
  hostname: string | null;
  realtime: WebsiteAnalyticsRealtime;
}) {
  const hasRealtimeActivity =
    realtime.activeUsers > 0 ||
    realtime.sessions > 0 ||
    realtime.pageViews > 0 ||
    realtime.leads > 0;

  if (hasRealtimeActivity) {
    const liveMetrics = [
      { label: "Active visitors", value: realtime.activeUsers, detail: "On the site now", icon: Users },
      { label: "Sessions", value: realtime.sessions, detail: "Visits started", icon: Route },
      { label: "Page views", value: realtime.pageViews, detail: "Pages opened", icon: FileBarChart },
      { label: "Interactions", value: realtime.eventCount, detail: "All tracked events", icon: MousePointerClick },
      { label: "Lead events", value: realtime.leads, detail: "Forms completed", icon: Target },
    ];
    const conversionRate = realtime.sessions > 0 ? realtime.leads / realtime.sessions : 0;
    const viewsPerVisitor = realtime.activeUsers > 0 ? realtime.pageViews / realtime.activeUsers : 0;

    return (
      <div className="space-y-5">
        <section
          className="relative overflow-hidden rounded-3xl border"
          style={{
            borderColor: "var(--success-border)",
            background: "linear-gradient(135deg, var(--surface-1), color-mix(in srgb, var(--success-bg) 62%, var(--surface-1)))",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full blur-3xl" style={{ background: "var(--success-bg)", opacity: 0.8 }} />
          <div className="relative flex flex-col gap-4 border-b p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6" style={{ borderColor: "var(--border-subtle)" }}>
            <div className="flex items-start gap-3">
              <span className="relative grid size-11 shrink-0 place-items-center rounded-2xl" style={{ color: "var(--success-text)", background: "var(--success-bg)" }}>
                <Activity size={21} />
                <span className="absolute right-0 top-0 size-2.5 rounded-full border-2 border-white bg-emerald-500">
                  <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400" />
                </span>
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em]" style={{ color: "var(--success-text)" }}>Live command center</p>
                  <span className="rounded-full px-2 py-1 text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--success-text)", background: "var(--success-bg)" }}>Connected</span>
                </div>
                <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl" style={{ color: "var(--text-primary)" }}>Website activity, right now</h2>
                <p className="mt-1 max-w-2xl text-sm leading-6" style={{ color: "var(--text-muted)" }}>
                  A live operational view of visitors, content, devices, locations, and conversion activity from GA4.
                </p>
              </div>
            </div>
            <div className="flex w-fit items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-bold" style={{ color: "var(--success-text)", background: "var(--surface-1)", borderColor: "var(--success-border)" }}>
              <span className="size-2 animate-pulse rounded-full bg-emerald-500" />
              Last 30 minutes
            </div>
          </div>

          <div className="relative grid grid-cols-2 gap-px bg-[var(--border-subtle)] lg:grid-cols-5">
            {liveMetrics.map(({ label, value, detail, icon: Icon }) => (
              <article key={label} className="bg-[var(--surface-1)] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <Icon size={17} style={{ color: "var(--brand-primary)" }} />
                  <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>Live</span>
                </div>
                <p className="mt-4 text-3xl font-bold tracking-tight tabular-nums" style={{ color: "var(--text-primary)" }}>{numberFormatter.format(value)}</p>
                <p className="mt-1 text-xs font-bold" style={{ color: "var(--text-primary)" }}>{label}</p>
                <p className="mt-0.5 text-[10px]" style={{ color: "var(--text-muted)" }}>{detail}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,.65fr)]">
          <Panel eyebrow="Live pulse" title="Activity over the last 30 minutes" description="Page views and active visitors minute by minute.">
            <div className="mb-2 flex flex-wrap gap-4 text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: "var(--brand-primary)" }} />Page views</span>
              <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: "var(--success-text)" }} />Active visitors</span>
            </div>
            <WebsiteLiveActivityChart data={realtime.trend} />
          </Panel>

          <Panel eyebrow="Live quality" title="Visit health" description="Immediate signals while daily GA4 reporting finishes processing.">
            <div className="space-y-3">
              {[
                { label: "Views per visitor", value: viewsPerVisitor.toFixed(2), hint: "Content depth" },
                { label: "Live conversion rate", value: percent(conversionRate), hint: "Leads ÷ sessions" },
                { label: "Events per visitor", value: realtime.activeUsers ? (realtime.eventCount / realtime.activeUsers).toFixed(1) : "0.0", hint: "Interaction depth" },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl border p-4" style={{ borderColor: "var(--border-subtle)", background: "var(--surface-2)" }}>
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>{item.label}</p>
                      <p className="mt-1 text-[10px]" style={{ color: "var(--text-muted)" }}>{item.hint}</p>
                    </div>
                    <strong className="text-2xl tracking-tight tabular-nums" style={{ color: "var(--brand-primary-strong)" }}>{item.value}</strong>
                  </div>
                </div>
              ))}
              <div className="flex items-start gap-2 rounded-2xl p-3 text-[10px] leading-5" style={{ color: "var(--text-muted)", background: "var(--brand-primary-soft)" }}>
                <Clock3 size={14} className="mt-0.5 shrink-0" />
                Standard trends, acquisition, engagement, and exact URL reports can take up to 24 hours to populate for a new stream.
              </div>
            </div>
          </Panel>
        </section>

        <section className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(280px,.55fr)_minmax(300px,.65fr)]">
          <Panel eyebrow="Live content" title="Pages being viewed" description="Current page titles ranked by views.">
            {realtime.pages.length ? (
              <div className="space-y-2">
                {realtime.pages.map((page, index) => {
                  const maxViews = realtime.pages[0]?.views || 1;
                  return (
                    <div key={page.name} className="relative overflow-hidden rounded-xl border px-3 py-3" style={{ borderColor: "var(--border-subtle)", background: "var(--surface-2)" }}>
                      <span className="absolute inset-y-0 left-0 opacity-10" style={{ width: `${Math.max(4, (page.views / maxViews) * 100)}%`, background: "var(--brand-primary)" }} />
                      <div className="relative flex items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg text-[10px] font-bold" style={{ color: "var(--brand-primary-strong)", background: "var(--brand-primary-soft)" }}>{String(index + 1).padStart(2, "0")}</span>
                        <p className="min-w-0 flex-1 truncate text-xs font-bold" style={{ color: "var(--text-primary)" }}>{page.name}</p>
                        <span className="text-xs font-bold tabular-nums" style={{ color: "var(--brand-primary-strong)" }}>{page.views} {page.views === 1 ? "view" : "views"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : <p className="text-sm" style={{ color: "var(--text-muted)" }}>No page titles reported in this live window.</p>}
          </Panel>

          <Panel eyebrow="Technology" title="Live device mix" description="Visitors by device category.">
            {realtime.devices.length ? (
              <>
                <WebsiteRealtimeDeviceChart data={realtime.devices} />
                <div className="space-y-2">
                  {realtime.devices.map((device, index) => (
                    <div key={device.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-semibold capitalize" style={{ color: "var(--text-primary)" }}>
                        <span className="size-2.5 rounded-full" style={{ background: ["#b7831f", "#2a867a", "#5879a7", "#a45f69"][index % 4] }} />
                        {device.name}
                      </span>
                      <strong className="tabular-nums">{device.value}</strong>
                    </div>
                  ))}
                </div>
              </>
            ) : <p className="text-sm" style={{ color: "var(--text-muted)" }}>Device data will appear with live visitors.</p>}
          </Panel>

          <div className="grid gap-5">
            <Panel eyebrow="Geography" title="Visitor locations" description="Live cities and countries.">
              <div className="space-y-3">
                {realtime.locations.length ? realtime.locations.map((location, index) => (
                  <div key={location.name} className="flex items-center gap-3">
                    <span className="grid size-8 place-items-center rounded-lg text-[10px] font-bold" style={{ color: "var(--brand-primary-strong)", background: "var(--brand-primary-soft)" }}>{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold" style={{ color: "var(--text-primary)" }}>{location.name}</span>
                    <strong className="text-xs tabular-nums">{location.value}</strong>
                  </div>
                )) : <p className="text-sm" style={{ color: "var(--text-muted)" }}>Location data will appear with live visitors.</p>}
              </div>
            </Panel>
            <Panel eyebrow="Event stream" title="Top interactions" description="GA4 events in the live window.">
              <div className="space-y-2">
                {realtime.events.length ? realtime.events.slice(0, 6).map((event) => (
                  <div key={event.name} className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: "var(--border-subtle)" }}>
                    <span className="truncate text-[11px] font-semibold" style={{ color: "var(--text-primary)" }}>{event.name.replaceAll("_", " ")}</span>
                    <strong className="text-xs tabular-nums" style={{ color: "var(--brand-primary-strong)" }}>{event.value}</strong>
                  </div>
                )) : <p className="text-sm" style={{ color: "var(--text-muted)" }}>No events reported yet.</p>}
              </div>
            </Panel>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between" style={{ borderColor: "var(--border-subtle)", background: "var(--surface-1)" }}>
          <div>
            <p className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>Historical reporting is preparing</p>
            <p className="mt-1 text-[11px] leading-5" style={{ color: "var(--text-muted)" }}>This live dashboard proves tracking is active. The same page will automatically expand into daily trend, source, campaign, device, content, engagement, and lead reports as GA4 processes the new stream.</p>
          </div>
          <a href="https://analytics.google.com/" target="_blank" rel="noreferrer" className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border px-4 text-xs font-bold" style={{ borderColor: "var(--border-subtle)", color: "var(--brand-primary-strong)" }}>Open GA4 <ExternalLink size={13} /></a>
        </section>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-dashed p-8 text-center" style={{ borderColor: "var(--border-strong)" }}>
      <Globe2 className="mx-auto" size={28} style={{ color: "var(--brand-primary)" }} />
      <h3 className="mt-3 font-bold" style={{ color: "var(--text-primary)" }}>No GA4 activity in this range</h3>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6" style={{ color: "var(--text-muted)" }}>
        {hostname ? "No visitors are active in the current 30-minute window, and GA4 is still processing the new stream. Open the website, browse a few pages, then refresh." : "The property returned no sessions. Verify the measurement tag in GA4 Realtime and try a wider date range."}
      </p>
    </div>
  );
}

async function getAnalytics(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as
    | (WebsiteAnalyticsSnapshot & { error?: string })
    | ({ error?: string; code?: string; missing?: string[] })
    | null;
  if (!response.ok || !body || "error" in body) {
    const errorBody = body as { error?: string; code?: string; missing?: string[] } | null;
    const caught = new Error(errorBody?.error || `Request failed (${response.status})`) as Error & {
      code?: string;
      missing?: string[];
    };
    caught.code = errorBody?.code;
    caught.missing = errorBody?.missing;
    throw caught;
  }
  return body as WebsiteAnalyticsSnapshot;
}

export default function WebsiteAnalyticsClient() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const rangeKey = searchParams.toString();
  const rangeResult = useMemo(() => resolveAnalyticsRange(new URLSearchParams(rangeKey)), [rangeKey]);
  // A bad shared link (e.g. future end date) shows the error and loads 30 days.
  const activeResult = rangeResult.ok ? rangeResult : defaultAnalyticsRange();
  const range = activeResult.ok ? activeResult.range : null;
  const rangeFrom = range?.from ?? "";
  const rangeTo = range?.to ?? "";
  const rangeSelection = useMemo(
    () => ({
      preset: searchParams.get("range") || searchParams.get("days") || "30",
      month: searchParams.get("month"),
      from: searchParams.get("from"),
      to: searchParams.get("to"),
    }),
    [searchParams],
  );
  const hostname = HARMONY_HOSTNAME;
  const [snapshot, setSnapshot] = useState<WebsiteAnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<AnalyticsError | null>(null);

  /** quiet: keep what's on screen and refresh behind it. force: skip every cache (Refresh button). */
  const load = useCallback(
    async (mode: "open" | "quiet" | "force" = "open") => {
      const cacheKey = websiteAnalyticsCacheKey(rangeFrom, rangeTo);
      const remembered = mode === "open" ? getCachedData<WebsiteAnalyticsSnapshot>(cacheKey) : null;
      if (mode === "force") {
        setRefreshing(true);
      } else if (mode === "open") {
        // A recent copy from this browser session paints at once; no skeleton.
        setSnapshot(remembered);
        setLoading(!remembered);
      }
      setError(null);
      try {
        const data = await getAnalytics(websiteAnalyticsUrl(rangeFrom, rangeTo, { hostname, refresh: mode === "force" }));
        setSnapshot(data);
        setCachedData(cacheKey, data);
      } catch (caught) {
        const typed = caught as Error & { code?: string; missing?: string[] };
        setError({
          message: typed.message,
          code: typed.code,
          missing: typed.missing,
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [rangeFrom, rangeTo, hostname],
  );

  useEffect(() => void load("open"), [load]);
  useEffect(() => {
    const refresh = () => void load("force");
    // The minute tick reads the shared server copy; it no longer forces a full GA4 reload.
    const tick = () => { if (document.visibilityState === "visible") void load("quiet"); };
    window.addEventListener(DASHBOARD_REFRESH_EVENT, refresh);
    const interval = window.setInterval(tick, 60_000);
    return () => {
      window.removeEventListener(DASHBOARD_REFRESH_EVENT, refresh);
      window.clearInterval(interval);
    };
  }, [load]);

  function setRange(selection: Parameters<typeof dateRangeParams>[1]) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("hostname");
    params.delete("days");
    for (const [key, value] of Object.entries(dateRangeParams("range", selection))) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }


  function exportCsv() {
    if (!snapshot) return;
    const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
    const lines = [
      "Pages",
      ["Title", "Path", "Views", "People", "Avg engagement (s)"].map(cell).join(","),
      ...snapshot.pages.map((page) => [page.title, page.path, page.pageViews, page.activeUsers, Math.round(page.averageEngagementSeconds)].map(cell).join(",")),
      "",
      "Sources",
      ["Source / medium", "Campaign", "Channel", "Visits", "People", "Engagement rate", "Leads"].map(cell).join(","),
      ...snapshot.sources.map((src) => [src.sourceMedium, src.campaign, src.channel, src.sessions, src.activeUsers, src.engagementRate.toFixed(3), src.leads].map(cell).join(",")),
    ];
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    anchor.download = `website-analytics-${rangeFrom}-to-${rangeTo}.csv`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  }

  const empty = snapshot?.summary.sessions === 0;
  const configurationRequired = error?.code === "GA4_NOT_CONFIGURED";
  const rangeText = range ? formatRangeLabel(range.from, range.to) : "";

  return (
    <div className={w.page}>
      <header className={w.header}>
        <div className="min-w-0">
          <p className={w.eyebrowTop}>Website pulse · {rangeText || "last 30 days"}</p>
          <h1 className={w.title}>Website <em>traffic</em></h1>
          {!rangeResult.ok ? <p role="alert" className={w.rangeError}>{rangeResult.error} Showing the last 30 days instead.</p> : null}
        </div>
        {configurationRequired ? (
          <span className={w.lockNote}><LockKeyhole size={14} aria-hidden="true" /> Analytics connection required</span>
        ) : (
          <div className={w.actions}>
            {snapshot ? <span className={w.through}>Through {new Date(snapshot.fetchedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · updates every minute</span> : null}
            <DateRangeFilter
              size="lg"
              value={rangeSelection}
              onChange={setRange}
              presets={ANALYTICS_DATE_PRESETS}
              maxDays={ANALYTICS_MAX_DAYS}
              label="Website Analytics date range"
            />
            <button type="button" className={w.ghost} onClick={() => void load("force")} disabled={refreshing || loading}>
              {refreshing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
              Refresh
            </button>
            <button type="button" className={w.ghost} onClick={exportCsv} disabled={!snapshot}>Export CSV</button>
            <a className={w.ghost} href="https://analytics.google.com/" target="_blank" rel="noreferrer">Open GA4 <ExternalLink size={13} aria-hidden="true" /></a>
          </div>
        )}
      </header>

      {error?.code === "GA4_NOT_CONFIGURED" ? (
        <SetupState error={error} />
      ) : error && !snapshot ? (
        <section className={w.errorBox} role="alert">
          <AlertTriangle size={20} aria-hidden="true" />
          <div>
            <h2>Website Analytics could not load</h2>
            <p>{error.message}</p>
            <button type="button" className={w.ghost} onClick={() => void load("open")}>Try again</button>
          </div>
        </section>
      ) : loading && !snapshot ? (
        <AnalyticsSkeleton />
      ) : snapshot ? (
        <>
          {error ? <p className={w.warnBox} role="status"><AlertTriangle size={16} aria-hidden="true" /> Refresh failed; showing the last loaded GA4 numbers. {error.message}</p> : null}
          {empty ? <EmptyState hostname={hostname} realtime={snapshot.realtime} /> : <WebsiteAnalyticsReport snapshot={snapshot} />}
        </>
      ) : null}
    </div>
  );
}
