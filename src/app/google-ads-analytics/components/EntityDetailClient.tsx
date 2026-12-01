"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  Layers3,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import dynamic from "next/dynamic";
import { fetchWorkspaceSnapshot } from "../GoogleAdsAnalyticsClient";

// Charts load on demand so the detail page's first paint doesn't wait for recharts.
const PerformanceLineChart = dynamic(() => import("./PerformanceLineChart"), {
  ssr: false,
  loading: () => <div className="h-full w-full" aria-hidden="true" />,
});
import h from "@/components/campaigns/workspace/campaign-head.module.css";
import gt from "./ads-tables.module.css";
import dt from "./ads-detail.module.css";
import { ADS_DATE_PRESETS, ADS_MAX_DAYS, adsSelection, resolveAdsRange } from "@/lib/google/ads-range";
import DateRangeFilter from "@/components/ui/DateRangeFilter";
import { dateRangeParams, formatRangeLabel, type DateRangeInput } from "@/lib/date-range";
import type {
  AdGroup,
  Campaign,
  Creative,
  Keyword,
  SelectedEntity,
  WorkspaceSnapshot,
} from "../workspace-types";

export type EntityKind = "campaign" | "ad-group" | "ad" | "keyword";
type HistoryPoint = {
  date: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  conversionValueAvailable: boolean;
  ctrPct: number;
  avgCpc: number;
  cpa: number;
  roas: number | null;
};

const money = (value: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value || 0);
const count = (value: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(
    value || 0,
  );
const pct = (value: number) => `${(value || 0).toFixed(2)}%`;
const labelize = (value?: string) =>
  value
    ? value
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/(^|\s)\S/g, (char) => char.toUpperCase())
    : "Unavailable";
const entityId = (selected: SelectedEntity) =>
  selected.kind === "campaign"
    ? selected.value.campaignId
    : selected.kind === "ad-group"
      ? selected.value.adGroupId
      : selected.kind === "ad"
        ? selected.value.adId
        : selected.value.criterionId || selected.value.id;
const entityHref = (selected: SelectedEntity) =>
  `/google-ads-analytics/${selected.kind === "campaign" ? "campaigns" : selected.kind === "ad-group" ? "ad-groups" : selected.kind === "ad" ? "ads" : "keywords"}/${encodeURIComponent(entityId(selected))}`;


const RANGE_KEYS = ["range", "days", "month", "from", "to"];

/** Link that carries the selected Google Ads date range to the next page. */
function RangeLink({ href, ...props }: React.ComponentProps<typeof Link> & { href: string }) {
  const params = useSearchParams();
  if (/^https?:/i.test(href)) return <Link href={href} {...props} />;
  const [path, existing = ""] = href.split("?");
  const query = new URLSearchParams(existing);
  for (const key of RANGE_KEYS) {
    const value = params.get(key);
    if (value && !query.has(key)) query.set(key, value);
  }
  const search = query.toString();
  return <Link href={search ? `${path}?${search}` : path} {...props} />;
}

function canonicalStatusTone(value?: string) {
  const status = (value || "").toUpperCase();
  if (
    status.includes("DISAPPROV") ||
    status.includes("FAIL") ||
    status.includes("REJECT")
  )
    return ["var(--danger-text)", "var(--danger-bg)", "var(--danger-border)"];
  if (
    status.includes("ENABLE") ||
    status.includes("APPROV") ||
    status.includes("ELIGIBLE")
  )
    return [
      "var(--success-text)",
      "var(--success-bg)",
      "var(--success-border)",
    ];
  if (
    status.includes("PAUSE") ||
    status.includes("REVIEW") ||
    status.includes("LIMIT")
  )
    return [
      "var(--warning-text)",
      "var(--warning-bg)",
      "var(--warning-border)",
    ];
  return ["var(--neutral-text)", "var(--neutral-bg)", "var(--neutral-border)"];
}

function Status({ value }: { value?: string }) {
  if (!value) return null;
  const tone = canonicalStatusTone(value);
  const key = tone[0].includes("danger") ? "bad" : tone[0].includes("success") ? "ok" : tone[0].includes("warning") ? "warn" : "muted";
  const upper = value.toUpperCase();
  return (
    <span className={gt.status} data-tone={key}>
      <i aria-hidden="true" />
      {upper === "ENABLED" ? "Running" : /[a-z]/.test(value) ? value : labelize(value)}
    </span>
  );
}

function Resource({ value }: { value?: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <button
      onClick={() => {
        void navigator.clipboard.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1000);
      }}
      type="button"
      className={dt.resource}
      title={`Copy ${value}`}
    >
      <span className="truncate">{value}</span>
      <Copy size={12} />
      {copied && <span className="font-sans text-[10px]">Copied</span>}
    </button>
  );
}

function Missing({ text, inline = false }: { text: string; inline?: boolean }) {
  if (inline) return <span className={dt.muted}>{text}</span>;
  return (
    <p className={dt.missing}>
      <FileSearch size={15} aria-hidden="true" />
      {text}
    </p>
  );
}

function DetailSkeleton() {
  return (
    <div
      className="animate-pulse space-y-5"
      aria-label="Loading entity details"
    >
      <div
        className={dt.panel}
      >
        <div
          className="h-4 w-40 rounded"
          style={{ background: "var(--surface-2)" }}
        />
        <div
          className="mt-4 h-9 max-w-xl rounded-lg"
          style={{ background: "var(--surface-2)" }}
        />
        <div
          className="mt-3 h-4 max-w-md rounded"
          style={{ background: "var(--surface-2)" }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {Array.from({ length: 8 }, (_, item) => (
          <div
            key={item}
            className="h-24 rounded-2xl border"
            style={{
              background: "var(--surface-1)",
              borderColor: "var(--border-subtle)",
            }}
          />
        ))}
      </div>
      <div
        className="h-72 rounded-2xl border"
        style={{
          background: "var(--surface-1)",
          borderColor: "var(--border-subtle)",
        }}
      />
    </div>
  );
}

function MetricGrid({
  value,
}: {
  value: Campaign | AdGroup | Creative | Keyword;
}) {
  const conversionAvailable = value.conversionValueAvailable !== false;
  const avgCpc = value.avgCpc || (value.clicks ? value.cost / value.clicks : 0);
  const cpa = value.cpa || (value.conversions ? value.cost / value.conversions : 0);
  const cells: Array<{ label: string; value: string; sub: string; ok?: boolean }> = [
    { label: "Spend", value: money(value.cost), sub: `${count(value.impressions)} impressions` },
    { label: "Clicks", value: count(value.clicks), sub: value.impressions ? `${pct((value.clicks / value.impressions) * 100)} CTR · ${value.clicks ? money(avgCpc) : "—"} a click` : "No impressions" },
    { label: "Conversions", value: count(value.conversions), sub: value.conversions ? `${pct(value.clicks ? (value.conversions / value.clicks) * 100 : 0)} of clicks` : "None in this range", ok: value.conversions > 0 },
    { label: "Cost per conversion", value: value.conversions ? money(cpa) : "—", sub: value.conversions ? "spend ÷ conversions" : "needs a conversion" },
    conversionAvailable
      ? { label: "Return", value: value.cost ? `${(value.conversionValue / value.cost).toFixed(2)}×` : "—", sub: `${money(value.conversionValue)} conversion value` }
      : { label: "Impressions", value: count(value.impressions), sub: "times shown" },
  ];
  return (
    <section className={h.strip} aria-label="Performance numbers" style={{ marginTop: 0 }}>
      {cells.map((cell) => (
        <div key={cell.label} className={h.cell}>
          <span className={h.kicker}>{cell.label}</span>
          <b className={`${h.big} ${cell.ok ? h.ok : ""}`}>{cell.value}</b>
          <span className={h.sub}>{cell.sub}</span>
        </div>
      ))}
    </section>
  );
}

function Breadcrumbs({ selected }: { selected: SelectedEntity }) {
  const campaign = selected.value.campaignName;
  const campaignId = selected.value.campaignId;
  const groupName =
    "adGroupName" in selected.value ? selected.value.adGroupName : "";
  const groupId = "adGroupId" in selected.value ? selected.value.adGroupId : "";
  const crumbs: Array<{ label: string; href?: string }> = [
    { label: "Google Ads", href: "/google-ads-analytics" },
    { label: "Campaigns", href: "/google-ads-analytics/campaigns" },
  ];
  if (selected.kind !== "campaign" && campaign)
    crumbs.push({
      label: campaign,
      href: campaignId
        ? `/google-ads-analytics/campaigns/${campaignId}`
        : undefined,
    });
  if (selected.kind === "ad-group")
    crumbs.push(
      { label: "Ad Groups", href: "/google-ads-analytics/ad-groups" },
      { label: selected.value.adGroupName },
    );
  if (selected.kind === "ad") {
    if (groupName)
      crumbs.push({
        label: groupName,
        href: groupId
          ? `/google-ads-analytics/ad-groups/${groupId}`
          : undefined,
      });
    crumbs.push(
      { label: "Ads", href: "/google-ads-analytics/ads" },
      { label: selected.value.adName },
    );
  }
  if (selected.kind === "keyword") {
    if (groupName)
      crumbs.push({
        label: groupName,
        href: groupId
          ? `/google-ads-analytics/ad-groups/${groupId}`
          : undefined,
      });
    crumbs.push(
      { label: "Keywords", href: "/google-ads-analytics/keywords" },
      { label: selected.value.keywordText },
    );
  }
  if (selected.kind === "campaign")
    crumbs.push({ label: selected.value.campaignName });
  return (
    <nav aria-label="Breadcrumb" className={dt.crumbs}>
      {crumbs.map((crumb, index) => (
        <span
          key={`${crumb.label}-${index}`}
          className="flex items-center gap-1.5"
        >
          {index > 0 && <ChevronRight size={12} />}
          {crumb.href ? (
            <RangeLink href={crumb.href}>
              {crumb.label}
            </RangeLink>
          ) : (
            <span aria-current="page">{crumb.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function entityName(selected: SelectedEntity) {
  return selected.kind === "campaign"
    ? selected.value.campaignName
    : selected.kind === "ad-group"
      ? selected.value.adGroupName
      : selected.kind === "ad"
        ? selected.value.adName
        : selected.value.keywordText;
}
function entityStatus(selected: SelectedEntity) {
  return selected.kind === "campaign"
    ? selected.value.campaignStatus
    : selected.kind === "ad-group"
      ? selected.value.adGroupStatus
      : selected.kind === "ad"
        ? selected.value.status || selected.value.primaryStatus
        : selected.value.negative
          ? "Negative"
          : selected.value.status;
}

const KIND_LABEL: Record<EntityKind, string> = { campaign: "Campaign", "ad-group": "Ad group", ad: "Ad", keyword: "Keyword" };

function DetailHeader({
  selected,
  rangeLabel,
  rangeControl,
  onRefresh,
  refreshing,
}: {
  selected: SelectedEntity;
  rangeLabel: string;
  rangeControl?: React.ReactNode;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const value = selected.value;
  const resource = value.resourceName || (selected.kind === "ad" ? selected.value.adGroupAdResourceName : undefined);
  const synchronizedAt = ("lastSynced" in value && value.lastSynced) || ("pulledAt" in value && value.pulledAt);
  const status = entityStatus(selected);
  const running = (status || "").toUpperCase() === "ENABLED";
  const parent = selected.kind === "campaign" ? labelize(selected.value.channelType)
    : selected.kind === "ad-group" ? selected.value.campaignName
      : [value.campaignName, "adGroupName" in value ? value.adGroupName : ""].filter(Boolean).join(" · ");
  return (
    <header className={dt.header}>
      <Breadcrumbs selected={selected} />
      <div className={h.head}>
        <div className="min-w-0">
          <p className={h.eyebrow}>Google Ads · {KIND_LABEL[selected.kind]}</p>
          <h1 className={h.title}>
            <span className={dt.titleText}>{entityName(selected)}</span>
            <span className={h.state} data-running={running || undefined}><i aria-hidden="true" />{running ? "Running" : status ? labelize(status) : "Unknown"}</span>
          </h1>
          {parent ? <p className={h.lead}>{parent}</p> : null}
          {selected.kind === "ad" && (selected.value.approvalStatus || selected.value.reviewStatus) ? (
            <p className={dt.statusLine}><Status value={selected.value.approvalStatus} /><Status value={selected.value.reviewStatus} /></p>
          ) : null}
          <p className={dt.meta}>
            <span>ID {entityId(selected)}</span>
            <span>{rangeLabel}</span>
            {synchronizedAt ? <span>Last import {new Date(String(synchronizedAt)).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span> : null}
            <Resource value={resource} />
          </p>
        </div>
        <div className={h.headActions}>
          {rangeControl}
          <button type="button" className={h.ghost} onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
            Refresh
          </button>
        </div>
      </div>
    </header>
  );
}

const DETAIL_TABS: Record<EntityKind, string[]> = {
  campaign: ["overview", "ad-groups", "ads", "keywords", "performance"],
  "ad-group": ["overview", "ads", "keywords", "performance"],
  ad: ["overview", "creative", "performance", "relationships"],
  keyword: ["overview", "performance", "related-ads", "opportunities"],
};

function DetailTabs({ tabs, active }: { tabs: string[]; active: string }) {
  return (
    <nav className={h.tabs} aria-label="Detail sections" style={{ marginBottom: 0 }}>
      {tabs.map((tab) => (
        <RangeLink key={tab} href={`?view=${tab}`} scroll={false} className={h.tab} aria-current={active === tab ? "page" : undefined}>
          {labelize(tab)}
        </RangeLink>
      ))}
    </nav>
  );
}

function PerformanceChart({ history }: { history: HistoryPoint[] }) {
  if (!history.length)
    return (
      <Missing text="No performance was recorded for this entity during the selected date range. The entity can still exist in Google Ads; change the date range or review its current delivery status." />
    );
  return (
    <section
      className={dt.panel}
    >
      <div>
        <h2 className={dt.panelTitle}>Performance over time</h2>
        <p className={dt.panelText}>Daily spend (gold), clicks (teal) and conversions for this range.</p>
      </div>
      <div className="mt-4 h-72">
        <PerformanceLineChart
          history={history}
          format={(value, name) => [
            name === "cost" ? money(value) : count(value),
            name === "cost" ? "Spend" : labelize(name),
          ]}
        />
      </div>
    </section>
  );
}

function IdentityGrid({ selected }: { selected: SelectedEntity }) {
  const rows: Array<[string, string]> = [];
  if (selected.kind === "campaign") {
    if (
      selected.value.channelType &&
      selected.value.channelType !== "UNSPECIFIED"
    )
      rows.push(["Campaign type", labelize(selected.value.channelType)]);
    if (selected.value.budget != null)
      rows.push(["Daily budget", money(selected.value.budget)]);
    if (selected.value.startDate || selected.value.endDate)
      rows.push([
        "Start / end",
        `${selected.value.startDate || "No start"} – ${selected.value.endDate || "No end"}`,
      ]);
  } else if (selected.kind === "ad-group") {
    if (selected.value.campaignName)
      rows.push(["Parent campaign", selected.value.campaignName]);
    if (
      selected.value.adGroupType &&
      selected.value.adGroupType !== "UNSPECIFIED"
    )
      rows.push(["Ad group type", labelize(selected.value.adGroupType)]);
    if (selected.value.campaignId)
      rows.push(["Campaign ID", selected.value.campaignId]);
    if (selected.value.adGroupStatus)
      rows.push(["Status", labelize(selected.value.adGroupStatus)]);
  } else if (selected.kind === "ad") {
    if (selected.value.campaignName)
      rows.push(["Parent campaign", selected.value.campaignName]);
    if (selected.value.adGroupName)
      rows.push(["Parent ad group", selected.value.adGroupName]);
    if (selected.value.adType)
      rows.push(["Ad type", labelize(selected.value.adType)]);
    if (selected.value.publishSource)
      rows.push(["Publish source", selected.value.publishSource]);
    if (selected.value.primaryStatus)
      rows.push(["Primary status", labelize(selected.value.primaryStatus)]);
    if (selected.value.strength)
      rows.push(["Ad strength", labelize(selected.value.strength)]);
    if (selected.value.approvalStatus)
      rows.push(["Approval", labelize(selected.value.approvalStatus)]);
    if (selected.value.reviewStatus)
      rows.push(["Review", labelize(selected.value.reviewStatus)]);
  } else {
    if (selected.value.campaignName)
      rows.push(["Parent campaign", selected.value.campaignName]);
    if (selected.value.adGroupName)
      rows.push(["Parent ad group", selected.value.adGroupName]);
    if (selected.value.negative || selected.value.matchType)
      rows.push([
        "Match type",
        selected.value.negative
          ? "Negative keyword"
          : labelize(selected.value.matchType),
      ]);
    if (selected.value.qualityScore)
      rows.push(["Quality score", `${selected.value.qualityScore}/10`]);
  }
  if (!rows.length) return null;
  return (
    <section
      className={dt.panel}
    >
      <h2 className={dt.panelTitle}>Setup</h2>
      <dl className={dt.facts}>
        {rows.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function InventoryList({
  title,
  items,
}: {
  title: string;
  items: SelectedEntity[];
}) {
  if (!items.length) return null;
  return (
    <section
      className={dt.panel}
    >
      <div className="flex items-center justify-between">
        <h2 className={dt.panelTitle}>{title}</h2>
        <span className={dt.count}>{items.length}</span>
      </div>
      <div className={dt.list}>
        {items.map((item) => (
          <RangeLink
            key={`${item.kind}-${entityId(item)}`}
            href={entityHref(item)}
            className={dt.row}
          >
            <span className={dt.rowIcon} aria-hidden="true">
              {item.kind === "ad-group" ? (
                <Layers3 size={15} />
              ) : (
                <Activity size={15} />
              )}
            </span>
            <span className={dt.rowText}>
              <strong>{entityName(item)}</strong>
              <span><Status value={entityStatus(item)} /><small>{count(item.value.clicks)} clicks · {money(item.value.cost)}</small></span>
            </span>
            <ChevronRight size={15} aria-hidden="true" className={dt.rowArrow} />
          </RangeLink>
        ))}
      </div>
    </section>
  );
}

function splitAssets(value: string) {
  return value
    .split(/\s*\|\s*|\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}
function CreativeView({ ad }: { ad: Creative }) {
  const [mode, setMode] = useState<"desktop" | "mobile">("desktop");
  const headlines = ad.headlineAssets?.length
    ? ad.headlineAssets
    : splitAssets(ad.headlines).map((text) => ({ text }));
  const descriptions = ad.descriptionAssets?.length
    ? ad.descriptionAssets
    : splitAssets(ad.descriptions).map((text) => ({ text }));
  const hasSynchronizedPreview =
    headlines.length > 0 &&
    Boolean(descriptions.length || ad.displayUrl || ad.finalUrl);
  return (
    <div className="space-y-4">
      <section
        className={dt.panel}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={dt.panelTitle}>Search ad preview</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
              Preview uses synchronized RSA assets; Google can combine them
              differently.
            </p>
          </div>
          <div
            className="flex rounded-xl border p-1"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <button
              onClick={() => setMode("desktop")}
              className="flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-bold"
              style={{
                background:
                  mode === "desktop"
                    ? "var(--brand-primary-soft)"
                    : "transparent",
              }}
            >
              <Monitor size={13} />
              Desktop
            </button>
            <button
              onClick={() => setMode("mobile")}
              className="flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-bold"
              style={{
                background:
                  mode === "mobile"
                    ? "var(--brand-primary-soft)"
                    : "transparent",
              }}
            >
              <Smartphone size={13} />
              Mobile
            </button>
          </div>
        </div>
        {hasSynchronizedPreview ? (
          <div
            className={`mt-5 rounded-xl border p-4 ${
              mode === "mobile" ? "mx-auto max-w-sm" : "max-w-3xl"
            }`}
            style={{
              borderColor: "var(--border-subtle)",
              background: "var(--surface-2)",
            }}
          >
            {(ad.displayUrl || ad.finalUrl) && (
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Sponsored · {ad.displayUrl || ad.finalUrl}
                {[ad.path1, ad.path2].filter(Boolean).length
                  ? `/${[ad.path1, ad.path2].filter(Boolean).join("/")}`
                  : ""}
              </p>
            )}
            <p
              className="mt-1 text-lg leading-6"
              style={{ color: "var(--info-text)" }}
            >
              {headlines
                .slice(0, 3)
                .map((item) => item.text)
                .join(" | ")}
            </p>
            {descriptions[0]?.text && (
              <p
                className="mt-1 text-sm leading-6"
                style={{ color: "var(--text-secondary)" }}
              >
                {descriptions[0].text}
              </p>
            )}
          </div>
        ) : (
          <div
            className="mt-5 flex items-start gap-3 rounded-xl border p-4"
            style={{
              borderColor: "var(--border-subtle)",
              background: "var(--surface-2)",
            }}
          >
            <FileSearch className="mt-0.5 shrink-0" size={18} />
            <div>
              <p className="text-sm font-bold">Ad preview unavailable</p>
              <p
                className="mt-1 text-xs leading-5"
                style={{ color: "var(--text-muted)" }}
              >
                This synchronized record does not contain enough RSA copy to
                render an accurate preview. Headlines plus a description or
                final URL are required.
              </p>
            </div>
          </div>
        )}{" "}
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <AssetList title="Headlines" items={headlines} />
        <AssetList title="Descriptions" items={descriptions} />
      </section>
      {(ad.finalUrl || ad.path1 || ad.path2) && (
        <section
          className={dt.panel}
        >
          <h2 className={dt.panelTitle}>URLs and paths</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Final URL" value={ad.finalUrl} link />
            <Field label="Path 1" value={ad.path1} />
            <Field label="Path 2" value={ad.path2} />
          </div>
        </section>
      )}
    </div>
  );
}

function AssetList({
  title,
  items,
}: {
  title: string;
  items: Array<{ text: string; pinnedField?: string }>;
}) {
  if (!items.length) return null;
  return (
    <section
      className={dt.panel}
    >
      <div className="flex items-center justify-between">
        <h2 className={dt.panelTitle}>{title}</h2>
        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
          {items.length}
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {items.map((item, index) => (
          <div
            key={`${item.text}-${index}`}
            className="rounded-xl border p-3"
            style={{
              borderColor: "var(--border-subtle)",
              background: "var(--surface-2)",
            }}
          >
            <p className="text-sm">{item.text}</p>
            {item.pinnedField && (
              <p
                className="mt-1 text-[10px] font-bold uppercase tracking-wider"
                style={{ color: "var(--brand-primary-strong)" }}
              >
                Pinned to {labelize(item.pinnedField)}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
function Field({
  label,
  value,
  link = false,
}: {
  label: string;
  value?: string;
  link?: boolean;
}) {
  if (!value) return null;
  return (
    <div>
      <p
        className="text-[9px] font-bold uppercase tracking-wider"
        style={{ color: "var(--text-muted)" }}
      >
        {label}
      </p>
      {link ? (
        <RangeLink
          href={value}
          target="_blank"
          className="mt-1 flex items-center gap-1 break-all text-sm font-bold"
          style={{ color: "var(--info-text)" }}
        >
          {value}
          <ExternalLink size={12} />
        </RangeLink>
      ) : (
        <p className="mt-1 text-sm font-bold">{value}</p>
      )}
    </div>
  );
}

function OverviewContent({
  selected,
  snapshot,
  history,
}: {
  selected: SelectedEntity;
  snapshot: WorkspaceSnapshot;
  history: HistoryPoint[];
}) {
  const campaignId = selected.value.campaignId;
  const groupId = "adGroupId" in selected.value ? selected.value.adGroupId : "";
  const groups = snapshot.adGroups.filter(
    (item) => item.campaignId === campaignId,
  );
  const ads = snapshot.ads.filter((item) =>
    selected.kind === "campaign"
      ? item.campaignId === campaignId
      : item.adGroupId === groupId,
  );
  const keywords = snapshot.keywords.filter((item) =>
    selected.kind === "campaign"
      ? item.campaignId === campaignId
      : item.adGroupId === groupId,
  );
  return (
    <div className="space-y-4">
      <MetricGrid value={selected.value} />
      <IdentityGrid selected={selected} />
      {history.length > 0 && <PerformanceChart history={history} />}
      {selected.kind === "campaign" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <InventoryList
            title="Ad groups"
            items={groups.map((value) => ({ kind: "ad-group", value }))}
          />
          <InventoryList
            title="Ads"
            items={ads.map((value) => ({ kind: "ad", value }))}
          />
          <InventoryList
            title="Keywords"
            items={keywords.map((value) => ({ kind: "keyword", value }))}
          />
        </div>
      )}
      {selected.kind === "ad-group" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <InventoryList
            title="Ads"
            items={ads.map((value) => ({ kind: "ad", value }))}
          />
          <InventoryList
            title="Keywords"
            items={keywords.map((value) => ({ kind: "keyword", value }))}
          />
        </div>
      )}
      {selected.kind === "ad" && <CreativeView ad={selected.value} />}
      {selected.kind === "keyword" && (
        <KeywordOpportunity keyword={selected.value} relatedAds={ads} />
      )}
    </div>
  );
}

function KeywordOpportunity({
  keyword,
  relatedAds,
}: {
  keyword: Keyword;
  relatedAds: Creative[];
}) {
  const waste = keyword.cost >= 50 && !keyword.conversions;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={dt.panel} data-tone={waste ? "bad" : "ok"}>
        <div className="flex gap-3">
          {waste ? <AlertTriangle size={18} /> : <BadgeCheck size={18} />}
          <div>
            <h2 className={dt.panelTitle} data-tone={waste ? "bad" : "ok"}>
              {waste
                ? "High spend with zero conversions"
                : "No waste threshold triggered"}
            </h2>
            <p className={dt.panelText}>
              {waste
                ? "Review matched search terms, landing-page alignment, and match type before adding more spend."
                : "The current selected range does not meet the high-spend, zero-conversion warning rule."}
            </p>
          </div>
        </div>
      </section>
      <InventoryList
        title="Ads in the same ad group"
        items={relatedAds.map((value) => ({ kind: "ad", value }))}
      />
    </div>
  );
}

function AdsHistoryList({ ads }: { ads: Creative[] }) {
  const [showRemoved, setShowRemoved] = useState(false);
  const enabledAds = ads.filter(
    (item) => item.status?.toUpperCase() === "ENABLED",
  );
  const removedAds = ads.filter(
    (item) => item.status?.toUpperCase() === "REMOVED",
  );
  const visibleAds = showRemoved ? removedAds : enabledAds;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          {showRemoved
            ? "Historical ads removed from Google Ads"
            : "Enabled ads in this relationship"}
        </p>
        {removedAds.length > 0 && (
          <button
            type="button"
            onClick={() => setShowRemoved((value) => !value)}
            className={h.ghost}
          >
            {showRemoved
              ? `Back to enabled ads (${enabledAds.length})`
              : `Removed history (${removedAds.length})`}
          </button>
        )}
      </div>
      {visibleAds.length > 0 ? (
        <InventoryList
          title={showRemoved ? "Removed ad history" : "Related ads"}
          items={visibleAds.map((value) => ({ kind: "ad", value }))}
        />
      ) : (
        <Missing
          text={
            showRemoved
              ? "No removed ads are available for this relationship."
              : "No enabled ads are available for this relationship."
          }
        />
      )}
    </div>
  );
}
function TabContent({
  selected,
  snapshot,
  history,
  active,
}: {
  selected: SelectedEntity;
  snapshot: WorkspaceSnapshot;
  history: HistoryPoint[];
  active: string;
}) {
  const campaignId = selected.value.campaignId;
  const groupId = "adGroupId" in selected.value ? selected.value.adGroupId : "";
  const groups = snapshot.adGroups.filter(
    (item) => item.campaignId === campaignId,
  );
  const ads = snapshot.ads.filter((item) =>
    active === "related-ads" || selected.kind !== "campaign"
      ? item.adGroupId === groupId
      : item.campaignId === campaignId,
  );
  const keywords = snapshot.keywords.filter((item) =>
    selected.kind === "campaign"
      ? item.campaignId === campaignId
      : item.adGroupId === groupId,
  );
  if (active === "overview")
    return (
      <OverviewContent
        selected={selected}
        snapshot={snapshot}
        history={history}
      />
    );
  if (active === "performance") {
    const cost = history.reduce((sum, item) => sum + item.cost, 0);
    const impressions = history.reduce(
      (sum, item) => sum + item.impressions,
      0,
    );
    const clicks = history.reduce((sum, item) => sum + item.clicks, 0);
    const conversions = history.reduce(
      (sum, item) => sum + item.conversions,
      0,
    );
    const conversionValue = history.reduce(
      (sum, item) => sum + item.conversionValue,
      0,
    );
    const conversionValueAvailable = history.some(
      (item) => item.conversionValueAvailable,
    );

    const aggregatedValue = {
      ...selected.value,
      cost,
      impressions,
      clicks,
      conversions,
      conversionValue,
      conversionValueAvailable,
      avgCpc: 0,
      cpa: 0,
    };

    return (
      <div className="space-y-4">
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <MetricGrid value={aggregatedValue as any} />
        <PerformanceChart history={history} />
      </div>
    );
  }
  if (active === "ad-groups")
    return (
      <InventoryList
        title="Campaign ad groups"
        items={groups.map((value) => ({ kind: "ad-group", value }))}
      />
    );
  if (active === "ads" || active === "related-ads")
    return <AdsHistoryList ads={ads} />;
  if (active === "keywords")
    return (
      <InventoryList
        title="Related keywords"
        items={keywords.map((value) => ({ kind: "keyword", value }))}
      />
    );
  if (selected.kind === "ad" && active === "creative")
    return <CreativeView ad={selected.value} />;
  if (selected.kind === "ad" && active === "relationships")
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <InventoryList
          title="Keywords in this ad group"
          items={keywords.map((value) => ({ kind: "keyword", value }))}
        />
        <section
          className={dt.panel}
        >
          <h2 className={dt.panelTitle}>Parent relationships</h2>
          <div className="mt-3 space-y-2">
            <RangeLink
              href={`/google-ads-analytics/campaigns/${selected.value.campaignId}`}
              className={dt.row}
            >
              Campaign · {selected.value.campaignName}
            </RangeLink>
            {selected.value.adGroupId && (
              <RangeLink
                href={`/google-ads-analytics/ad-groups/${selected.value.adGroupId}`}
                className={dt.row}
              >
                Ad group · {selected.value.adGroupName}
              </RangeLink>
            )}
            <RangeLink
              href={`/google-ads-analytics/publishing?adId=${selected.value.adId}`}
              className={dt.row}
            >
              Publishing records
            </RangeLink>
          </div>
        </section>
      </div>
    );
  if (selected.kind === "keyword" && active === "opportunities")
    return <KeywordOpportunity keyword={selected.value} relatedAds={ads} />;
  return (
    <Missing
      text={`${labelize(active)} data is not available from the current synchronized fields. No placeholder values have been generated.`}
    />
  );
}

export default function EntityDetailClient({
  kind,
  id,
}: {
  kind: EntityKind;
  id: string;
}) {
  const searchParams = useSearchParams();
  const rangeKey = searchParams.toString();
  const range = useMemo(() => resolveAdsRange(new URLSearchParams(rangeKey)), [rangeKey]);
  const rangeSelection = useMemo(() => adsSelection(new URLSearchParams(rangeKey)), [rangeKey]);
  const router = useRouter();
  const pathname = usePathname();
  // Change the period in place, keeping the current detail tab.
  const setRange = (selection: DateRangeInput) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("days");
    for (const [key, value] of Object.entries(dateRangeParams("range", selection))) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const days = range.days;
  const requestedView = searchParams.get("view") || "overview";
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const visibleTabs = DETAIL_TABS[kind].filter(
    (tab) => tab !== "performance" || history.length > 0,
  );
  const active = visibleTabs.includes(requestedView)
    ? requestedView
    : "overview";

  const load = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [workspace, historyResponse] = await Promise.all([
          fetchWorkspaceSnapshot(range),
          fetch(
            `/api/google-ads/history?entity=${kind}&id=${encodeURIComponent(id)}&days=${days}&from=${range.from}&to=${range.to}`,
            { cache: "no-store" },
          ).then(async (response) => {
            const data = await response.json();
            if (!response.ok)
              throw new Error(data.error || "History could not be loaded.");
            return data as { data?: HistoryPoint[] };
          }),
        ]);
        setSnapshot(workspace.snapshot);
        setHistory(historyResponse.data || []);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Entity details could not be loaded.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      days,
      range,
      id,
      kind,
      setError,
      setHistory,
      setLoading,
      setRefreshing,
      setSnapshot,
    ],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo<SelectedEntity | null>(() => {
    if (!snapshot) return null;
    if (kind === "campaign") {
      const value = snapshot.campaigns.find(
        (item) => item.campaignId === id || item.resourceName === id,
      );
      return value ? { kind, value } : null;
    }
    if (kind === "ad-group") {
      const value = snapshot.adGroups.find(
        (item) => item.adGroupId === id || item.resourceName === id,
      );
      return value ? { kind, value } : null;
    }
    if (kind === "ad") {
      const value = snapshot.ads.find(
        (item) =>
          item.adId === id ||
          item.resourceName === id ||
          item.adGroupAdResourceName === id,
      );
      return value ? { kind, value } : null;
    }
    const value = snapshot.keywords.find(
      (item) =>
        item.criterionId === id || item.resourceName === id || item.id === id,
    );
    return value ? { kind, value } : null;
  }, [id, kind, snapshot]);

  if (loading) return <DetailSkeleton />;
  if (error)
    return (
      <div
        className="rounded-2xl border p-5"
        style={{
          color: "var(--danger-text)",
          background: "var(--danger-bg)",
          borderColor: "var(--danger-border)",
        }}
      >
        <h1 className="font-bold">Entity details could not load</h1>
        <p className="mt-2 text-sm leading-6">{error}</p>
        <button
          onClick={() => void load()}
          className="mt-4 rounded-xl border px-4 py-2 text-sm font-bold"
          style={{ borderColor: "var(--danger-border)" }}
        >
          Try again
        </button>
      </div>
    );
  if (!snapshot || !selected)
    return (
      <div
        className="rounded-2xl border p-8 text-center"
        style={{
          background: "var(--surface-1)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <FileSearch
          size={28}
          className="mx-auto"
          style={{ color: "var(--text-muted)" }}
        />
        <h1 className="mt-4 text-xl font-bold">
          Record not found in the latest inventory
        </h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
          The requested ID is not present in live Google Ads or the normalized
          Airtable fallback.
        </p>
        <RangeLink
          href="/google-ads-analytics"
          className="mt-4 inline-flex rounded-xl px-4 py-2 text-sm font-bold"
          style={{
            background: "var(--brand-primary-soft)",
            color: "var(--brand-primary-strong)",
          }}
        >
          Back to Google Ads
        </RangeLink>
      </div>
    );
  return (
    <div className={`${h.page} ${dt.page}`}>
      <DetailHeader
        selected={selected}
        rangeLabel={range.preset === "custom" || range.preset === "month" ? range.label : `${range.label} (${formatRangeLabel(range.from, range.to)})`}
        rangeControl={
          <DateRangeFilter
            size="lg"
            value={rangeSelection}
            onChange={setRange}
            presets={ADS_DATE_PRESETS}
            maxDays={ADS_MAX_DAYS}
            label="Google Ads date range"
          />
        }
        onRefresh={() => void load(true)}
        refreshing={refreshing}
      />
      <DetailTabs tabs={visibleTabs} active={active} />
      <TabContent
        selected={selected}
        snapshot={snapshot}
        history={history}
        active={active}
      />
    </div>
  );
}
