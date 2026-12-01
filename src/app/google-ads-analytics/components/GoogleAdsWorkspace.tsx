"use client";


import { LoadingRegion, SkeletonRows } from "@/components/ui/Skeleton";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { resolveAdsRange } from "@/lib/google/ads-range";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  BadgeCheck,
  BarChart3,
  BrainCircuit,
  Download,
  FileSearch,
  FolderKanban,
  KeyRound,
  Layers3,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Workflow,
} from "lucide-react";
import type {
  AdGroup,
  Campaign,
  ConversionActionRow,
  Creative,
  Keyword,
  SearchTerm,
  SelectedEntity,
  WorkspaceSnapshot,
} from "../workspace-types";
import StackedTable from "@/components/ui/StackedTable";
import AdsOverview from "./AdsOverview";
import h from "@/components/campaigns/workspace/campaign-head.module.css";
import ao from "./ads.module.css";
import gt from "./ads-tables.module.css";

const PendingAdsPanel = dynamic(
  () => import("@/app/dashboard/PendingAdsPanel"),
  {
    ssr: false,
    loading: () => <LoadingBlock label="Loading publishing records" />,
  },
);
const AISuggestionsTab = dynamic(() => import("./AISuggestionsTab"), {
  ssr: false,
  loading: () => <LoadingBlock label="Preparing AI suggestions" />,
});

export type WorkspaceTab =
  | "overview"
  | "campaigns"
  | "ad-groups"
  | "ads"
  | "keywords"
  | "search-terms"
  | "conversions"
  | "workflow"
  | "ai-suggestions";

const TABS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: React.ElementType;
}> = [
  { id: "overview", label: "Overview", icon: BarChart3 },
  { id: "campaigns", label: "Campaigns", icon: FolderKanban },
  { id: "ad-groups", label: "Ad groups", icon: Layers3 },
  { id: "ads", label: "Ads", icon: Sparkles },
  { id: "keywords", label: "Keywords", icon: KeyRound },
  { id: "search-terms", label: "Search terms", icon: Search },
  { id: "conversions", label: "Conversions", icon: BadgeCheck },
  { id: "workflow", label: "Publishing", icon: Workflow },
  { id: "ai-suggestions", label: "AI suggestions", icon: BrainCircuit },
];

const money = (value: number, compact = false) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : 2,
  }).format(value || 0);
const number = (value: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(
    value || 0,
  );
const pct = (value: number) => `${(value || 0).toFixed(2)}%`;
const roas = (value: number, available = true) =>
  available ? `${(value || 0).toFixed(2)}x` : "—";
const labelize = (value?: string) =>
  (value || "Unknown")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase());

const shortName = (name: string) => name.replace(/\s*\|\s*/g, " · ");
const detailHref = (
  kind: "campaigns" | "ad-groups" | "ads" | "keywords",
  id: string,
) => `/google-ads-analytics/${kind}/${encodeURIComponent(id)}`;

const RANGE_KEYS = ["range", "days", "month", "from", "to"];

function withRange(href: string, params: URLSearchParams) {
  const [path, existing = ""] = href.split("?");
  const query = new URLSearchParams(existing);
  for (const key of RANGE_KEYS) {
    const value = params.get(key);
    if (value && !query.has(key)) query.set(key, value);
  }
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}

/** Link that carries the selected Google Ads date range to the next page. */
function RangeLink({ href, ...props }: React.ComponentProps<typeof Link> & { href: string }) {
  const params = useSearchParams();
  return <Link href={withRange(href, new URLSearchParams(params.toString()))} {...props} />;
}

function LoadingBlock({
  label = "Loading Google Ads workspace",
}: {
  label?: string;
}) {
  return (
    <LoadingRegion label={label} className="min-h-64 overflow-hidden rounded-2xl border" >
      <SkeletonRows rows={5} />
    </LoadingRegion>
  );
}

/** Status as a coloured dot and plain words (no capital-letter pill). */
function StatusBadge({
  value,
  onClick,
}: {
  value?: string;
  onClick?: () => void;
}) {
  const normalized = (value || "UNKNOWN").toUpperCase();
  const tone =
    normalized.includes("DISAPPROV") || normalized.includes("REJECT") || normalized.includes("FAIL") ? "bad"
      : normalized.includes("ENABLE") || normalized.includes("APPROVED") || normalized.includes("ELIGIBLE") || normalized.includes("EXCELLENT") || normalized.includes("GOOD") ? "ok"
        : normalized.includes("PAUSE") || normalized.includes("REVIEW") || normalized.includes("LIMITED") || normalized.includes("POOR") || normalized.includes("AVERAGE") ? "warn"
          : "muted";
  const label = normalized === "ENABLED" ? "Running" : value && /[a-z]/.test(value) ? value : labelize(value);
  const Tag = onClick ? "button" : "span";
  return (
    <Tag onClick={onClick} className={gt.status} data-tone={tone}>
      <i aria-hidden="true" />
      {label}
    </Tag>
  );
}

/** Percent change vs the previous period; null when there is no baseline. */
function EmptyState({
  title,
  body,
  onRefresh,
}: {
  title: string;
  body: string;
  onRefresh?: () => void;
}) {
  return (
    <div className={gt.empty}>
      <span aria-hidden="true"><FileSearch size={20} /></span>
      <h3>{title}</h3>
      <p>{body}</p>
      {onRefresh && (
        <button type="button" className={h.ghost} onClick={onRefresh}>
          <RefreshCw size={14} aria-hidden="true" /> Refresh inventory
        </button>
      )}
    </div>
  );
}

function FilterBar({
  search,
  setSearch,
  status,
  setStatus,
  campaign,
  setCampaign,
  campaigns,
  clearFilters,
  extra,
  onExport,
}: {
  search: string;
  setSearch: (value: string) => void;
  status: string;
  setStatus: (value: string) => void;
  campaign: string;
  setCampaign: (value: string) => void;
  campaigns: string[];
  clearFilters: () => void;
  extra?: React.ReactNode;
  onExport: () => void;
}) {
  return (
    <div className={gt.filters}>
      <label className={gt.search}>
        <Search size={15} aria-hidden="true" />
        <span className="sr-only">Search</span>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search names, IDs or campaigns"
        />
      </label>
      <select
        aria-label="Filter by status"
        value={status}
        onChange={(event) => setStatus(event.target.value)}
        className={gt.select}
      >
        <option value="">All statuses</option>
        <option value="ENABLED">Enabled</option>
        <option value="PAUSED">Paused</option>
        <option value="REMOVED">Removed</option>
        <option value="APPROVED">Approved</option>
        <option value="PAUSED APPROVED">Approved paused</option>
        <option value="DISAPPROVED">Disapproved</option>
        <option value="REVIEW">Under review</option>
      </select>
      <select
        aria-label="Filter by campaign"
        value={campaign}
        onChange={(event) => setCampaign(event.target.value)}
        className={gt.select}
      >
        <option value="">All campaigns</option>
        {campaigns.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {extra}
      <button type="button" onClick={onExport} className={h.ghost}>
        <Download size={14} />
        CSV
      </button>
      {(search || status || campaign) && (
        <button
          type="button"
          onClick={clearFilters}
          className={gt.clear}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

function exportRows(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const csv = [
    headers.join(","),
    ...rows.map((row) =>
      headers
        .map((key) => `"${String(row[key] ?? "").replaceAll('"', '""')}"`)
        .join(","),
    ),
  ].join("\n");
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

/** Account structure at a glance: how many of each level are live, paused or total. */
function useDebouncedValue<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [delay, value]);
  return debounced;
}

function useEntityFilters<T extends { campaignName?: string }>(
  storageKey: string,
  rows: T[],
  searchable: (row: T) => string,
  statusText: (row: T) => string,
  initialStatus = "",
) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [campaign, setCampaign] = useState("");
  const restored = useRef(false);
  const debouncedSearch = useDebouncedValue(search, 300);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        window.sessionStorage.getItem(`google-ads-filters:${storageKey}`) ||
          "null",
      ) as { search?: string; status?: string; campaign?: string } | null;
      if (saved) {
        setSearch(saved.search || "");
        setStatus(initialStatus || saved.status || "");
        setCampaign(saved.campaign || "");
      }
    } catch {
      // Storage may be blocked; filtering still works for the current page.
    } finally {
      restored.current = true;
    }
  }, [initialStatus, storageKey]);
  useEffect(() => {
    if (!restored.current) return;
    try {
      window.sessionStorage.setItem(
        `google-ads-filters:${storageKey}`,
        JSON.stringify({ search, status, campaign }),
      );
    } catch {
      // Storage may be blocked; no user-facing error is necessary.
    }
  }, [campaign, search, status, storageKey]);
  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        const needle = debouncedSearch.trim().toLowerCase();
        const statusHaystack = statusText(row).toUpperCase();
        const statusMatch =
          !status ||
          status
            .toUpperCase()
            .split(/\s+/)
            .every((token) => statusHaystack.includes(token));
        return (
          (!needle || searchable(row).toLowerCase().includes(needle)) &&
          statusMatch &&
          (!campaign || row.campaignName === campaign)
        );
      }),
    [campaign, debouncedSearch, rows, searchable, status, statusText],
  );
  useEffect(() => setStatus(initialStatus), [initialStatus]);
  return {
    search,
    setSearch,
    status,
    setStatus,
    campaign,
    setCampaign,
    clearFilters: () => {
      setSearch("");
      setStatus("");
      setCampaign("");
    },
    filtered,
  };
}

type EntitySort = "spend" | "clicks" | "conversions" | "name";
function usePagedEntities<
  T extends { cost: number; clicks: number; conversions: number },
>(rows: T[], name: (row: T) => string) {
  const [sort, setSort] = useState<EntitySort>("spend");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const sorted = useMemo(
    () =>
      [...rows].sort((left, right) => {
        if (sort === "name") return name(left).localeCompare(name(right));
        const key = sort === "spend" ? "cost" : sort;
        return right[key] - left[key];
      }),
    [name, rows, sort],
  );
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  useEffect(() => setPage(0), [pageSize, rows, sort]);
  return {
    rows: sorted.slice(safePage * pageSize, (safePage + 1) * pageSize),
    sort,
    setSort,
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    pageCount,
    total: sorted.length,
  };
}

function SortSelect({
  value,
  onChange,
}: {
  value: EntitySort;
  onChange: (value: EntitySort) => void;
}) {
  return (
    <select
      aria-label="Sort rows"
      value={value}
      onChange={(event) => onChange(event.target.value as EntitySort)}
      className={gt.select}
    >
      <option value="spend">Spend: high to low</option>
      <option value="clicks">Clicks: high to low</option>
      <option value="conversions">Conversions: high to low</option>
      <option value="name">Name: A to Z</option>
    </select>
  );
}

function PageControls({
  page,
  pageCount,
  pageSize,
  total,
  onChange,
  onPageSizeChange,
}: {
  page: number;
  pageCount: number;
  pageSize: 25 | 50 | 100;
  total: number;
  onChange: (page: number) => void;
  onPageSizeChange: (pageSize: 25 | 50 | 100) => void;
}) {
  if (!total) return null;
  const first = page * pageSize + 1;
  const last = Math.min(total, (page + 1) * pageSize);
  return (
    <div className={gt.pager}>
      <span>{first.toLocaleString()}–{last.toLocaleString()} of {total.toLocaleString()}</span>
      <label>
        Rows
        <select aria-label="Rows per page" value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value) as 25 | 50 | 100)} className={gt.select}>
          <option value={25}>25</option>
          <option value={50}>50</option>
          <option value={100}>100</option>
        </select>
      </label>
      <span className={gt.pagerButtons}>
        <button type="button" disabled={page === 0} onClick={() => onChange(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
        <b>{page + 1} / {pageCount}</b>
        <button type="button" disabled={page + 1 >= pageCount} onClick={() => onChange(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
      </span>
    </div>
  );
}

type MobileCardMetric = { label: string; value: string };

function MobileEntityCard({
  href,
  title,
  eyebrow,
  status,
  relationship,
  description,
  metrics,
  synchronized,
  actionLabel,
}: {
  href: string;
  title: string;
  eyebrow: string;
  status?: string;
  relationship?: string;
  description?: string;
  metrics: MobileCardMetric[];
  synchronized?: string;
  actionLabel: string;
}) {
  return (
    <RangeLink href={href} aria-label={`${actionLabel}: ${title}`} className={gt.card}>
      <span className={gt.cardTop}>
        <span className="min-w-0">
          {eyebrow && eyebrow !== "Unknown" ? <small>{eyebrow}</small> : null}
          <b>{title || "Unnamed entity"}</b>
        </span>
        <ArrowRight size={15} aria-hidden="true" />
      </span>
      {status ? <StatusBadge value={status} /> : null}
      {relationship ? <p>{relationship}</p> : null}
      {description ? <p className={gt.cardNote}>{description}</p> : null}
      <dl>
        {metrics.map((metric) => (
          <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>
        ))}
      </dl>
      {synchronized ? <small className={gt.cardNote}>Synced {synchronized}</small> : null}
    </RangeLink>
  );
}

const campaignSearch = (row: Campaign) =>
  `${row.campaignName} ${row.campaignId} ${row.resourceName}`;
const campaignStatus = (row: Campaign) => row.campaignStatus;
function CampaignsTable({
  rows,
  adGroups,
  ads,
  keywords,
  onOpen,
  onScope,
}: {
  rows: Campaign[];
  adGroups: AdGroup[];
  ads: Creative[];
  keywords: Keyword[];
  onOpen: (entity: SelectedEntity) => void;
  onScope: (campaignId: string) => void;
}) {
  // Default to Enabled so ended/paused campaigns (e.g. Website new) are hidden
  // until "All statuses" is chosen.
  const filters = useEntityFilters(
    "campaigns",
    rows,
    campaignSearch,
    campaignStatus,
    "ENABLED",
  );
  const table = usePagedEntities(filters.filtered, (item) => item.campaignName);
  const maxCost = Math.max(0, ...table.rows.map((row) => row.cost));
  const inventoryByCampaign = useMemo(() => {
    const inventory = new Map<
      string,
      { groups: number; ads: number; keywords: number }
    >();
    const entry = (id: string) => {
      const existing = inventory.get(id) || { groups: 0, ads: 0, keywords: 0 };
      inventory.set(id, existing);
      return existing;
    };
    adGroups.forEach((item) => (entry(item.campaignId).groups += 1));
    ads.forEach((item) => (entry(item.campaignId).ads += 1));
    keywords.forEach((item) => (entry(item.campaignId).keywords += 1));
    return inventory;
  }, [adGroups, ads, keywords]);
  return (
    <EntitySection
      eyebrow="Account structure"
      title="Campaigns"
      description="Budget, delivery and child inventory stay joined to the canonical Google campaign resource."
    >
      <FilterBar
        {...filters}
        campaigns={[]}
        extra={<SortSelect value={table.sort} onChange={table.setSort} />}
        onExport={() =>
          exportRows(
            "google-ads-campaigns.csv",
            filters.filtered as unknown as Array<Record<string, unknown>>,
          )
        }
      />
      <div className="grid md:hidden">
        {table.rows.map((item) => {
          const inventory = inventoryByCampaign.get(item.campaignId) || {
            groups: 0,
            ads: 0,
            keywords: 0,
          };
          return (
            <MobileEntityCard
              key={item.id}
              href={detailHref("campaigns", item.campaignId)}
              title={item.campaignName}
              eyebrow={labelize(item.channelType)}
              status={item.campaignStatus}
              relationship={`${inventory.groups} ad groups · ${inventory.ads} ads · ${inventory.keywords} keywords`}
              metrics={[
                { label: "Spend", value: money(item.cost) },
                { label: "Clicks", value: number(item.clicks) },
                { label: "Conversions", value: number(item.conversions) },
                {
                  label: "CTR",
                  value: item.impressions
                    ? pct((item.clicks / item.impressions) * 100)
                    : "—",
                },
                {
                  label: "CPA",
                  value: item.conversions
                    ? money(item.cost / item.conversions)
                    : "—",
                },
                {
                  label: "Daily budget",
                  value: !item.budget ? "—" : money(item.budget),
                },
              ]}
              synchronized={
                item.pulledAt
                  ? new Date(item.pulledAt).toLocaleDateString()
                  : undefined
              }
              actionLabel="Open campaign"
            />
          );
        })}
      </div>
      <DataTable columns={["Campaign", "Spend", "Clicks", "Conversions", "Inventory", "Search IS"]}>
        {table.rows.map((item) => {
          const inventory = inventoryByCampaign.get(item.campaignId) || { groups: 0, ads: 0, keywords: 0 };
          return (
            <tr key={item.id} onClick={() => onOpen({ kind: "campaign", value: item })} className="cursor-pointer">
              <NameCell
                title={shortName(item.campaignName)}
                id={item.campaignId}
                resource={item.resourceName}
                href={detailHref("campaigns", item.campaignId)}
                status={item.campaignStatus}
                note={`${labelize(item.channelType)}${item.budget ? ` · ${money(item.budget)} a day` : ""}`}
              />
              <SpendCell value={item.cost} max={maxCost} note={`${number(item.impressions)} impressions`} />
              <MetricCell value={number(item.clicks)} note={item.impressions ? `${pct((item.clicks / item.impressions) * 100)} CTR · ${item.clicks ? money(item.cost / item.clicks) : "—"} a click` : undefined} />
              <MetricCell value={number(item.conversions)} note={item.conversions ? `${money(item.cost / item.conversions)} each${item.conversionValueAvailable !== false ? ` · ${roas(item.roas)} return` : ""}` : undefined} />
              <td className="text-right">
                <button
                  type="button"
                  onClick={(event) => { event.stopPropagation(); onScope(item.campaignId); }}
                  className={gt.link}
                  title="Show this campaign's ad groups, ads, keywords and search terms"
                >
                  {inventory.groups} / {inventory.ads} / {inventory.keywords}
                </button>
                <small>groups / ads / keywords</small>
              </td>
              <MetricCell
                value={item.impressionShare ? pct(item.impressionShare) : "—"}
                note={item.impressionShare ? `lost ${pct(item.impressionShareLostBudget)} budget · ${pct(item.impressionShareLostRank)} rank` : undefined}
              />
            </tr>
          );
        })}
      </DataTable>
      <PageControls
        page={table.page}
        pageCount={table.pageCount}
        pageSize={table.pageSize}
        total={table.total}
        onChange={table.setPage}
        onPageSizeChange={table.setPageSize}
      />
      {!filters.filtered.length && (
        <EmptyState
          title="No campaigns match these filters"
          body="Clear filters or refresh the live inventory. Zero-impression campaigns are included when live sync is connected."
        />
      )}
    </EntitySection>
  );
}

const groupSearch = (row: AdGroup) =>
  `${row.adGroupName} ${row.adGroupId} ${row.resourceName} ${row.campaignName}`;
const groupStatus = (row: AdGroup) => row.adGroupStatus;
function AdGroupsTable({
  rows,
  campaigns,
  ads,
  keywords,
  onOpen,
}: {
  rows: AdGroup[];
  campaigns: Campaign[];
  ads: Creative[];
  keywords: Keyword[];
  onOpen: (entity: SelectedEntity) => void;
}) {
  const filters = useEntityFilters("ad-groups", rows, groupSearch, groupStatus);
  const table = usePagedEntities(filters.filtered, (item) => item.adGroupName);
  const maxCost = Math.max(0, ...table.rows.map((row) => row.cost));
  const campaignNames = [
    ...new Set(campaigns.map((item) => item.campaignName)),
  ];
  const inventoryByGroup = useMemo(() => {
    const inventory = new Map<
      string,
      { ads: number; keywords: number; policyIssues: number }
    >();
    const entry = (id: string) => {
      const existing = inventory.get(id) || {
        ads: 0,
        keywords: 0,
        policyIssues: 0,
      };
      inventory.set(id, existing);
      return existing;
    };
    ads.forEach((item) => {
      const counts = entry(item.adGroupId || "");
      counts.ads += 1;
      if (
        (item.approvalStatus || "").includes("DISAPPROV") ||
        (item.primaryStatus || "").includes("LIMITED")
      ) {
        counts.policyIssues += 1;
      }
    });
    keywords.forEach((item) => (entry(item.adGroupId || "").keywords += 1));
    return inventory;
  }, [ads, keywords]);
  return (
    <EntitySection
      eyebrow="Relationship inventory"
      title="Ad groups"
      description="Each row shows its parent campaign and the ads and keywords Google currently links beneath it."
    >
      <FilterBar
        {...filters}
        campaigns={campaignNames}
        extra={<SortSelect value={table.sort} onChange={table.setSort} />}
        onExport={() =>
          exportRows(
            "google-ads-ad-groups.csv",
            filters.filtered as unknown as Array<Record<string, unknown>>,
          )
        }
      />
      <div className="grid md:hidden">
        {table.rows.map((item) => {
          const inventory = inventoryByGroup.get(item.adGroupId) || {
            ads: 0,
            keywords: 0,
            policyIssues: 0,
          };
          return (
            <MobileEntityCard
              key={item.id}
              href={detailHref("ad-groups", item.adGroupId)}
              title={item.adGroupName}
              eyebrow={labelize(item.adGroupType)}
              status={item.adGroupStatus}
              relationship={item.campaignName || "Parent campaign unavailable"}
              description={`${inventory.ads} ads · ${inventory.keywords} keywords${inventory.policyIssues ? ` · ${inventory.policyIssues} policy issues` : ""}`}
              metrics={[
                { label: "Spend", value: money(item.cost) },
                { label: "Clicks", value: number(item.clicks) },
                { label: "Conversions", value: number(item.conversions) },
                {
                  label: "CTR",
                  value: item.impressions
                    ? pct((item.clicks / item.impressions) * 100)
                    : "—",
                },
                { label: "Ads", value: number(inventory.ads) },
                { label: "Keywords", value: number(inventory.keywords) },
              ]}
              synchronized={
                item.pulledAt
                  ? new Date(item.pulledAt).toLocaleDateString()
                  : undefined
              }
              actionLabel="Open ad group"
            />
          );
        })}
      </div>
      <DataTable columns={["Ad group", "Spend", "Clicks", "Conversions", "Ads / keywords", "Policy"]}>
        {table.rows.map((item) => {
          const inventory = inventoryByGroup.get(item.adGroupId) || { ads: 0, keywords: 0, policyIssues: 0 };
          return (
            <tr key={item.id} onClick={() => onOpen({ kind: "ad-group", value: item })} className="cursor-pointer">
              <NameCell
                title={item.adGroupName}
                id={item.adGroupId}
                resource={item.resourceName}
                href={detailHref("ad-groups", item.adGroupId)}
                status={item.adGroupStatus}
                note={shortName(item.campaignName)}
              />
              <SpendCell value={item.cost} max={maxCost} note={`${number(item.impressions)} impressions`} />
              <MetricCell value={number(item.clicks)} note={item.impressions ? `${pct((item.clicks / item.impressions) * 100)} CTR · ${item.clicks ? money(item.cost / item.clicks) : "—"} a click` : undefined} />
              <MetricCell value={number(item.conversions)} note={item.conversions ? `${money(item.cost / item.conversions)} each` : undefined} />
              <MetricCell value={`${inventory.ads} ads`} note={`${inventory.keywords} keywords`} />
              <td className="text-right">
                {inventory.policyIssues ? <StatusBadge value={`${inventory.policyIssues} disapproved`} /> : <small>None</small>}
              </td>
            </tr>
          );
        })}
      </DataTable>
      <PageControls
        page={table.page}
        pageCount={table.pageCount}
        pageSize={table.pageSize}
        total={table.total}
        onChange={table.setPage}
        onPageSizeChange={table.setPageSize}
      />
      {!filters.filtered.length && (
        <EmptyState
          title="No ad groups match these filters"
          body="New groups appear through their resource identity even before performance metrics arrive."
        />
      )}
    </EntitySection>
  );
}

const adSearch = (row: Creative) =>
  `${row.adName} ${row.adId} ${row.resourceName} ${row.campaignName} ${row.adGroupName} ${row.finalUrl}`;
const adStatus = (row: Creative) =>
  `${row.status} ${row.primaryStatus} ${row.approvalStatus} ${row.reviewStatus}`;

function useServerAds({
  enabled,
  initialRows,
  initialPagination,
  initialStatus,
  days,
}: {
  enabled: boolean;
  initialRows: Creative[];
  initialPagination?: WorkspaceSnapshot["pagination"];
  initialStatus?: string;
  days: number;
}) {
  const searchParams = useSearchParams();
  const rangeKey = searchParams.toString();
  const range = useMemo(() => resolveAdsRange(new URLSearchParams(rangeKey)), [rangeKey]);
  const [rows, setRows] = useState(initialRows);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus || "");
  const [campaign, setCampaign] = useState("");
  const [sort, setSort] = useState<EntitySort>("spend");
  const [page, setPage] = useState(initialPagination?.page || 0);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(
    initialPagination?.pageSize || 25,
  );
  const [total, setTotal] = useState(
    initialPagination?.total ?? initialRows.length,
  );
  const [loading, setLoading] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 300);
  const initialKey = `0|25|spend|||`;
  const loadedKey = useRef(initialKey);
  const restored = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    try {
      const saved = JSON.parse(
        window.sessionStorage.getItem("google-ads-filters:ads") || "null",
      ) as { search?: string; status?: string; campaign?: string } | null;
      if (saved) {
        setSearch(saved.search || "");
        setStatus(initialStatus || saved.status || "");
        setCampaign(saved.campaign || "");
      }
    } catch {
      // Storage may be blocked; server pagination still works.
    } finally {
      restored.current = true;
    }
  }, [enabled, initialStatus]);

  useEffect(() => {
    if (!enabled || !restored.current) return;
    try {
      window.sessionStorage.setItem(
        "google-ads-filters:ads",
        JSON.stringify({ search, status, campaign }),
      );
    } catch {
      // Storage may be blocked; retain filters for this mount only.
    }
  }, [campaign, enabled, search, status]);

  useEffect(() => {
    setRows(initialRows);
    setTotal(initialPagination?.total ?? initialRows.length);
  }, [initialPagination?.total, initialRows]);

  useEffect(() => {
    if (!enabled) return;
    const requestKey = `${range.from}|${range.to}|${page}|${pageSize}|${sort}|${debouncedSearch}|${status}|${campaign}`;
    if (loadedKey.current === requestKey) return;
    loadedKey.current = requestKey;
    const controller = new AbortController();
    const params = new URLSearchParams({
      days: String(days),
      from: range.from,
      to: range.to,
      view: "ads",
      page: String(page),
      pageSize: String(pageSize),
      sort,
    });
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (status) params.set("status", status);
    if (campaign) params.set("campaign", campaign);
    setLoading(true);
    void fetch(`/api/google-ads/workspace?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = (await response.json()) as WorkspaceSnapshot & {
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || "Ads could not load");
        setRows(data.ads || []);
        setTotal(data.pagination?.total ?? data.ads?.length ?? 0);
        if (data.pagination && data.pagination.page !== page) {
          setPage(data.pagination.page);
        }
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        loadedKey.current = "";
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [campaign, days, range, debouncedSearch, enabled, page, pageSize, sort, status]);

  useEffect(
    () => setPage(0),
    [campaign, debouncedSearch, pageSize, sort, status],
  );
  useEffect(() => setStatus(initialStatus || ""), [initialStatus]);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return {
    filters: {
      search,
      setSearch,
      status,
      setStatus,
      campaign,
      setCampaign,
      clearFilters: () => {
        setSearch("");
        setStatus("");
        setCampaign("");
      },
      filtered: rows,
    },
    table: {
      rows,
      sort,
      setSort,
      page,
      setPage,
      pageSize,
      setPageSize,
      pageCount,
      total,
    },
    loading,
  };
}

function AdsTable({
  rows,
  campaigns,
  onOpen,
  initialStatus,
  days,
  source,
  pagination,
}: {
  rows: Creative[];
  campaigns: Campaign[];
  onOpen: (entity: SelectedEntity) => void;
  initialStatus?: string;
  days: number;
  source: WorkspaceSnapshot["source"];
  pagination?: WorkspaceSnapshot["pagination"];
}) {
  const serverEnabled = source === "live" && pagination?.entity === "ads";
  const defaultStatus = initialStatus || "ENABLED";
  const localFilters = useEntityFilters(
    serverEnabled ? "ads-local-fallback" : "ads",
    rows,
    adSearch,
    adStatus,
    defaultStatus,
  );
  const localTable = usePagedEntities(
    localFilters.filtered,
    (item) => item.adName,
  );
  const server = useServerAds({
    enabled: serverEnabled,
    initialRows: rows,
    initialPagination: pagination,
    initialStatus: defaultStatus,
    days,
  });
  const filters = serverEnabled ? server.filters : localFilters;
  const table = serverEnabled ? server.table : localTable;
  const maxCost = Math.max(0, ...table.rows.map((row) => row.cost));
  const campaignNames = [
    ...new Set(campaigns.map((item) => item.campaignName)),
  ];
  return (
    <EntitySection
      eyebrow="Creative control"
      title="Ads & creatives"
      description="Inspect full copy, final URLs, Google policy state, ad strength, provenance and performance."
    >
      <FilterBar
        {...filters}
        campaigns={campaignNames}
        clearFilters={() => {
          filters.clearFilters();
          filters.setStatus("ENABLED");
        }}
        extra={
          <>
            <SortSelect value={table.sort} onChange={table.setSort} />
            <button
              type="button"
              aria-pressed={filters.status === "REMOVED"}
              onClick={() =>
                filters.setStatus(
                  filters.status === "REMOVED" ? "ENABLED" : "REMOVED",
                )
              }
              className="flex h-11 items-center justify-center rounded-xl border px-3 text-sm font-bold"
              style={{
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              Show removed
            </button>
          </>
        }
        onExport={() =>
          exportRows(
            "google-ads-creatives.csv",
            filters.filtered as unknown as Array<Record<string, unknown>>,
          )
        }
      />
      {serverEnabled && server.loading && (
        <p
          role="status"
          className="flex min-h-11 items-center gap-2 rounded-xl border px-3 text-xs font-bold"
          style={{
            borderColor: "var(--border-subtle)",
            color: "var(--text-muted)",
          }}
        >
          <Loader2 size={14} className="animate-spin" />
          Updating this page of ads…
        </p>
      )}
      <div className="grid md:hidden">
        {table.rows.map((item) => (
          <MobileEntityCard
            key={item.id}
            href={detailHref("ads", item.adId)}
            title={item.adName || `Ad ${item.adId}`}
            eyebrow={labelize(item.adType)}
            status={item.status || item.primaryStatus}
            relationship={[item.campaignName, item.adGroupName]
              .filter(Boolean)
              .join(" · ")}
            description={`Approval: ${labelize(item.approvalStatus)}${item.finalUrl ? ` · ${item.finalUrl}` : ""}`}
            metrics={[
              { label: "Spend", value: money(item.cost) },
              { label: "Clicks", value: number(item.clicks) },
              { label: "Conversions", value: number(item.conversions) },
              {
                label: "CTR",
                value: item.impressions
                  ? pct((item.clicks / item.impressions) * 100)
                  : "—",
              },
              {
                label: "CPA",
                value: item.conversions
                  ? money(item.cost / item.conversions)
                  : "—",
              },
              {
                label: "ROAS",
                value: roas(item.roas, item.conversionValueAvailable !== false),
              },
            ]}
            synchronized={
              item.lastSynced || item.date
                ? new Date(item.lastSynced || item.date).toLocaleDateString()
                : undefined
            }
            actionLabel="Open ad"
          />
        ))}
      </div>
      <DataTable columns={["Ad", "Approval", "Strength", "Clicks", "Spend", "Conversions"]}>
        {table.rows.map((item) => (
          <tr key={item.id} onClick={() => onOpen({ kind: "ad", value: item })} className="cursor-pointer">
            <NameCell
              title={item.adName || `Ad ${item.adId}`}
              id={item.adId}
              resource={item.resourceName || item.adGroupAdResourceName}
              href={detailHref("ads", item.adId)}
              status={item.status || item.primaryStatus}
              note={`${shortName(item.campaignName)}${item.adGroupName ? ` · ${item.adGroupName}` : ""}`}
            />
            <td>
              {item.approvalStatus ? <StatusBadge value={item.approvalStatus} /> : <small>Not recorded</small>}
              {item.reviewStatus ? <small>{labelize(item.reviewStatus)}</small> : null}
            </td>
            <td>{item.strength ? <StatusBadge value={item.strength} /> : <small>—</small>}</td>
            <MetricCell value={number(item.clicks)} note={item.impressions ? `${pct((item.clicks / item.impressions) * 100)} CTR` : undefined} />
            <SpendCell value={item.cost} max={maxCost} />
            <MetricCell value={number(item.conversions)} note={item.conversions ? `${money(item.cost / item.conversions)} each` : undefined} />
          </tr>
        ))}
      </DataTable>
      <PageControls
        page={table.page}
        pageCount={table.pageCount}
        pageSize={table.pageSize}
        total={table.total}
        onChange={table.setPage}
        onPageSizeChange={table.setPageSize}
      />
      {!filters.filtered.length && (
        <EmptyState
          title="No ads match these filters"
          body="Try another approval state or refresh live inventory. Paused and zero-impression ads are included by ID."
        />
      )}
    </EntitySection>
  );
}

const keywordSearch = (row: Keyword) =>
  `${row.keywordText} ${row.criterionId} ${row.resourceName} ${row.campaignName} ${row.adGroupName}`;
const keywordStatus = (row: Keyword) =>
  `${row.status} ${row.negative ? "NEGATIVE" : "ACTIVE"}`;
function KeywordsTable({
  rows,
  campaigns,
  onOpen,
}: {
  rows: Keyword[];
  campaigns: Campaign[];
  onOpen: (entity: SelectedEntity) => void;
}) {
  const filters = useEntityFilters(
    "keywords",
    rows,
    keywordSearch,
    keywordStatus,
  );
  const [match, setMatch] = useState("");
  const displayed = useMemo(
    () =>
      filters.filtered.filter(
        (row) =>
          !match || (row.negative ? "NEGATIVE" : row.matchType) === match,
      ),
    [filters.filtered, match],
  );
  const table = usePagedEntities(displayed, (item) => item.keywordText);
  const maxCost = Math.max(0, ...table.rows.map((row) => row.cost));
  const campaignNames = [
    ...new Set(campaigns.map((item) => item.campaignName)),
  ];
  const keywordInsights = useMemo(
    () => ({
      wasted: rows.filter((item) => item.cost >= 50 && !item.conversions)
        .length,
      converting: rows.filter((item) => item.conversions > 0).length,
      negative: rows.filter((item) => item.negative).length,
    }),
    [rows],
  );
  return (
    <EntitySection
      eyebrow="Intent structure"
      title="Keywords"
      description="Group and filter by campaign, ad group, match type, status and negative targeting while keeping criterion IDs visible."
    >
      <FilterBar
        {...filters}
        campaigns={campaignNames}
        extra={
          <>
            <select
              aria-label="Filter match type"
              value={match}
              onChange={(event) => setMatch(event.target.value)}
              className="h-11 rounded-xl border px-3 text-sm"
            >
              <option value="">All match types</option>
              <option value="EXACT">Exact</option>
              <option value="PHRASE">Phrase</option>
              <option value="BROAD">Broad</option>
              <option value="NEGATIVE">Negative</option>
            </select>
            {match && (
              <button
                type="button"
                onClick={() => setMatch("")}
                className="h-11 rounded-xl border px-3 text-sm font-bold"
                style={{ color: "var(--brand-primary-strong)" }}
              >
                Clear match filter
              </button>
            )}
            <SortSelect value={table.sort} onChange={table.setSort} />
          </>
        }
        onExport={() =>
          exportRows(
            "google-ads-keywords.csv",
            displayed as unknown as Array<Record<string, unknown>>,
          )
        }
      />
      <div className={gt.insights}>
        <InsightStrip
          label="High spend, no conversion"
          value={keywordInsights.wasted}
          tone="danger"
        />
        <InsightStrip
          label="Top converting"
          value={keywordInsights.converting}
          tone="teal"
        />
        <InsightStrip
          label="Negative keywords"
          value={keywordInsights.negative}
          tone="blue"
        />
      </div>
      <div className="grid md:hidden">
        {table.rows.map((item) => (
          <MobileEntityCard
            key={item.id}
            href={detailHref("keywords", item.criterionId || item.id)}
            title={item.keywordText}
            eyebrow={
              item.negative ? "Negative keyword" : labelize(item.matchType)
            }
            status={item.status}
            relationship={[item.campaignName, item.adGroupName]
              .filter(Boolean)
              .join(" · ")}
            metrics={[
              { label: "Spend", value: money(item.cost) },
              { label: "Clicks", value: number(item.clicks) },
              { label: "Conversions", value: number(item.conversions) },
              {
                label: "CTR",
                value: item.impressions
                  ? pct((item.clicks / item.impressions) * 100)
                  : "—",
              },
              {
                label: "CPA",
                value: item.conversions
                  ? money(item.cost / item.conversions)
                  : "—",
              },
              {
                label: "Quality",
                value: item.qualityScore ? `${item.qualityScore}/10` : "—",
              },
            ]}
            synchronized={
              item.pulledAt
                ? new Date(item.pulledAt).toLocaleDateString()
                : undefined
            }
            actionLabel="Open keyword"
          />
        ))}
      </div>
      <DataTable columns={["Keyword", "Quality", "Clicks", "Spend", "Conversions", "Search IS"]}>
        {table.rows.map((item) => (
          <tr key={item.id} onClick={() => onOpen({ kind: "keyword", value: item })} className="cursor-pointer">
            <NameCell
              title={item.keywordText}
              id={item.criterionId || item.id}
              resource={item.resourceName}
              href={detailHref("keywords", item.criterionId || item.id)}
              status={item.status}
              note={`${item.negative ? "Negative" : labelize(item.matchType)} · ${item.adGroupName || shortName(item.campaignName)}`}
            />
            <MetricCell value={item.qualityScore ? `${item.qualityScore}/10` : "—"} note={item.creativeQuality ? labelize(item.creativeQuality) : undefined} />
            <MetricCell value={number(item.clicks)} note={item.impressions ? `${pct((item.clicks / item.impressions) * 100)} CTR` : undefined} />
            <SpendCell value={item.cost} max={maxCost} note={item.clicks ? `${money(item.cost / item.clicks)} a click` : undefined} />
            <MetricCell value={number(item.conversions)} note={item.conversions ? `${money(item.cost / item.conversions)} each` : undefined} />
            <MetricCell value={item.searchImpressionShare == null ? "—" : pct(item.searchImpressionShare)} />
          </tr>
        ))}
      </DataTable>
      <PageControls
        page={table.page}
        pageCount={table.pageCount}
        pageSize={table.pageSize}
        total={table.total}
        onChange={table.setPage}
        onPageSizeChange={table.setPageSize}
      />
      {!displayed.length && (
        <EmptyState
          title="No keywords match these filters"
          body="Clear match type, campaign or status filters to widen the inventory."
        />
      )}
    </EntitySection>
  );
}

/** A quiet count with a coloured dot (was a filled tile). */
function InsightStrip({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "danger" | "teal" | "blue";
}) {
  return (
    <div className={gt.insight} data-tone={tone}>
      <b>{value}</b>
      <span><i aria-hidden="true" />{label}</span>
    </div>
  );
}

function PublishingWorkflow() {
  const stages = [
    ["Draft / review", "Airtable", "Copy and approvals checked"],
    ["Publishing", "Make / API", "Idempotent request in flight"],
    ["Published paused", "Google Ads", "Resource ID confirmed"],
    ["Approved paused", "Policy", "Ready for activation"],
    ["Enabled / running", "Delivery", "Serving eligible traffic"],
  ];
  return (
    <div className="space-y-5">
      <EntitySection
        eyebrow="Operational control"
        title="Publishing workflow"
        description="Follow each proposed ad from review through a verified paused Google resource, policy approval and activation."
      >
        <ol className={gt.stages}>
          {stages.map(([title, system, body], index) => (
            <li key={title}>
              <span className={gt.stageNode} aria-hidden="true">{index + 1}</span>
              <b>{title}</b>
              <small>{system}</small>
              <p>{body}</p>
            </li>
          ))}
        </ol>
        <div className={gt.insights}>
          <InsightStrip
            label="Failure path: retry with same key"
            value={1}
            tone="danger"
          />
          <InsightStrip
            label="Duplicate path: compare resources"
            value={1}
            tone="blue"
          />
          <InsightStrip
            label="Success path: verify paused"
            value={1}
            tone="teal"
          />
        </div>
      </EntitySection>
      <PendingAdsPanel />
    </div>
  );
}

function EntitySection({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className={gt.section} aria-label={title}>
      <div className={gt.sectionHead}>
        <h2>{title}</h2>
        <p title={eyebrow}>{description}</p>
      </div>
      {children}
    </section>
  );
}
type ResponsiveColumn = {
  key: string;
  label: string;
  minWidth: number;
  align: "left" | "center" | "right";
  priority: "primary" | "secondary" | "tertiary";
};

function columnMetadata(label: string): ResponsiveColumn {
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const numericColumn =
    /spend|budget|impressions|clicks|ctr|cpc|conversions|value|cpa|roas|quality|inventory|search is|ads \/ keywords|policy/i.test(
      label,
    );
  const primary = /^(campaign|ad group|ad|keyword)$/i.test(label);
  const relationship = /parent|campaign \/ ad group|final url|bidding/i.test(
    label,
  );
  return {
    key,
    label,
    minWidth: primary ? 240 : relationship ? 190 : numericColumn ? 112 : 132,
    align: numericColumn ? "right" : "left",
    priority: primary
      ? "primary"
      : numericColumn || /status|delivery|parent/i.test(label)
        ? "secondary"
        : "tertiary",
  };
}

function DataTable({
  columns,
  children,
  alwaysVisible = false,
}: {
  columns: Array<string | ResponsiveColumn>;
  children: React.ReactNode;
  /** For tables with no separate phone card list. */
  alwaysVisible?: boolean;
}) {
  const resolvedColumns = columns.map((column, index) => {
    const meta = typeof column === "string" ? columnMetadata(column) : column;
    return index === 0 ? { ...meta, align: "left" as const, minWidth: Math.max(meta.minWidth, 240) } : meta;
  });
  return (
    <StackedTable
      stackBelow={resolvedColumns.length * 90}
      className={`google-ads-table-shell ${gt.shell} w-full ${alwaysVisible ? "" : "hidden md:block"}`}
    >
      <table className={`google-ads-table ${gt.table} w-full table-auto border-separate border-spacing-0 text-left text-[13px] tabular-nums`}>
        <thead>
          <tr>
            {resolvedColumns.map((column) => (
              <th
                key={column.key}
                scope="col"
                data-priority={column.priority}
                style={{
                  minWidth: column.minWidth,
                  textAlign: column.align,
                }}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </StackedTable>
  );
}
function NameCell({
  title,
  id,
  resource,
  note,
  href,
  status,
}: {
  title: string;
  id: string;
  resource?: string;
  note?: string;
  href?: string;
  status?: string;
}) {
  const tip = [title, id ? `ID ${id}` : "", resource || ""].filter(Boolean).join("\n");
  return (
    <td className={gt.nameCell}>
      {href ? (
        <RangeLink href={href} onClick={(event) => event.stopPropagation()} className={gt.name} title={tip}>
          {title || "Unnamed entity"}
        </RangeLink>
      ) : (
        <strong className={gt.name} title={tip}>{title || "Unnamed entity"}</strong>
      )}
      <span className={gt.nameMeta}>
        {status ? <StatusBadge value={status} /> : null}
        {note ? <small>{note}</small> : null}
      </span>
    </td>
  );
}
/** Spend with a thin bar against the largest spend on the page. */
function SpendCell({ value, max, note }: { value: number; max: number; note?: string }) {
  return (
    <td className={`${gt.spendCell} text-right`}>
      <strong>{money(value)}</strong>
      <i aria-hidden="true"><em style={{ width: `${max ? Math.max(value ? 2 : 0, (value / max) * 100) : 0}%` }} /></i>
      {note ? <small>{note}</small> : null}
    </td>
  );
}
function MetricCell({ value, note }: { value: string; note?: string }) {
  return (
    <td className="text-right">
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </td>
  );
}

/** Loads the (large) search-term report only when this tab is opened. */
function useSearchTerms(campaignScope: string) {
  const searchParams = useSearchParams();
  const rangeKey = searchParams.toString();
  const range = useMemo(() => resolveAdsRange(new URLSearchParams(rangeKey)), [rangeKey]);
  const [state, setState] = useState<{ rows: SearchTerm[]; loading: boolean; error: string | null }>({ rows: [], loading: true, error: null });
  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: null }));
    void fetch(`/api/google-ads/airtable-workspace?days=${range.days}&from=${range.from}&to=${range.to}&view=search-terms`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = (await response.json()) as { searchTerms?: SearchTerm[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Search terms could not load");
        setState({ rows: data.searchTerms ?? [], loading: false, error: null });
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ rows: [], loading: false, error: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
  }, [range]);
  const rows = useMemo(
    () => (campaignScope ? state.rows.filter((row) => row.campaignId === campaignScope) : state.rows),
    [campaignScope, state.rows],
  );
  return { ...state, rows };
}

function SearchTermsTable({ campaignScope }: { campaignScope: string }) {
  const { rows, loading, error } = useSearchTerms(campaignScope);
  const sorted = useMemo(() => [...rows].sort((a, b) => b.cost - a.cost), [rows]);
  const maxTermCost = sorted[0]?.cost ?? 0;
  if (loading) return <LoadingBlock label="Loading search terms" />;
  if (error) return <EmptyState title="Search terms could not load" body={error} />;
  return (
    <EntitySection
      eyebrow="Query intelligence"
      title="Search terms"
      description="The real searches that triggered your ads. Rows with spend and no conversions are highlighted as possible negative keywords."
    >
      <DataTable alwaysVisible columns={["Search term", "Matched keyword", "Spend", "Clicks", "Conversions"]}>
        {sorted.map((item) => {
          const wasted = item.cost > 0 && !item.conversions;
          return (
            <tr key={item.id}>
              <td className={gt.nameCell}>
                <strong className={gt.name}>{item.term}</strong>
                <span className={gt.nameMeta}>
                  {wasted ? <StatusBadge value="Spent, no conversions" /> : null}
                  <small>{shortName(item.campaignName)} · {item.adGroupName}{item.status && item.status !== "NONE" ? ` · ${labelize(item.status)}` : ""}</small>
                </span>
              </td>
              <td><strong>{item.matchedKeyword || "—"}</strong><small>{labelize(item.matchType)}</small></td>
              <SpendCell value={item.cost} max={maxTermCost} />
              <MetricCell value={number(item.clicks)} note={item.impressions ? `${pct((item.clicks / item.impressions) * 100)} CTR · ${number(item.impressions)} seen` : undefined} />
              <MetricCell value={number(item.conversions)} />
            </tr>
          );
        })}
      </DataTable>
      {!rows.length && <EmptyState title="No search terms in this range" body="Run the Make 'Google Ads Search Terms' scenario for these dates to fill this view." />}
    </EntitySection>
  );
}

function ConversionsTab({ rows }: { rows: ConversionActionRow[] }) {
  const byAction = useMemo(() => {
    const map = new Map<string, ConversionActionRow>();
    for (const row of rows) {
      const current = map.get(row.actionId);
      map.set(row.actionId, current ? { ...current, conversions: current.conversions + row.conversions, conversionValue: current.conversionValue + row.conversionValue, allConversions: current.allConversions + row.allConversions, allConversionValue: current.allConversionValue + row.allConversionValue } : { ...row });
    }
    return [...map.values()].sort((a, b) => b.allConversions - a.allConversions);
  }, [rows]);
  return (
    <EntitySection
      eyebrow="Measurement"
      title="Conversions by action"
      description="Which conversion actions Google Ads counted in this range. 'Conversions' are the ones used for bidding; 'All conversions' include secondary actions."
    >
      <DataTable alwaysVisible columns={["Conversion action", "Conversions", "Conv. value", "All conversions", "All conv. value"]}>
        {byAction.map((item) => (
          <tr key={item.actionId}>
            <td className={gt.nameCell}><strong className={gt.name} title={`ID ${item.actionId}`}>{item.actionName}</strong><span className={gt.nameMeta}><small>{labelize(item.category)}</small></span></td>
            <MetricCell value={number(item.conversions)} />
            <MetricCell value={money(item.conversionValue)} />
            <MetricCell value={number(item.allConversions)} />
            <MetricCell value={money(item.allConversionValue)} />
          </tr>
        ))}
      </DataTable>
      {!rows.length && <EmptyState title="No conversions in this range" body="Run the Make 'Google Ads Conversion Actions' scenario for these dates to fill this view." />}
    </EntitySection>
  );
}

export default function GoogleAdsWorkspace({
  snapshot,
  activeTab,
  setTab,
  statusFilter,
  campaignScope = "",
  days,
}: {
  snapshot: WorkspaceSnapshot;
  activeTab: WorkspaceTab;
  setTab: (tab: WorkspaceTab, status?: string, campaign?: string | null) => void;
  statusFilter?: string;
  campaignScope?: string;
  days: number;
}) {
  const scopedCampaign = snapshot.campaigns.find((item) => item.campaignId === campaignScope);
  // Child levels are limited to the scoped campaign, like the Google Ads left-hand tree.
  const scoped = useMemo(() => {
    if (!campaignScope) return snapshot;
    const inScope = (item: { campaignId: string }) => item.campaignId === campaignScope;
    return {
      ...snapshot,
      adGroups: snapshot.adGroups.filter(inScope),
      ads: snapshot.ads.filter(inScope),
      keywords: snapshot.keywords.filter(inScope),
      searchTerms: snapshot.searchTerms.filter(inScope),
      conversionActions: snapshot.conversionActions?.filter(inScope),
    };
  }, [campaignScope, snapshot]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const open = (entity: SelectedEntity) => {
    const id =
      entity.kind === "campaign"
        ? entity.value.campaignId
        : entity.kind === "ad-group"
          ? entity.value.adGroupId
          : entity.kind === "ad"
            ? entity.value.adId
            : entity.value.criterionId || entity.value.id;
    const segment =
      entity.kind === "campaign"
        ? "campaigns"
        : entity.kind === "ad-group"
          ? "ad-groups"
          : entity.kind === "ad"
            ? "ads"
            : "keywords";
    router.push(withRange(`/google-ads-analytics/${segment}/${encodeURIComponent(id)}`, new URLSearchParams(searchParams.toString())));
  };
  return (
    <div className={`google-ads-workspace ${h.body} w-full min-w-0 max-w-full`}>
      <nav className={h.tabs} aria-label="Google Ads sections">
        {TABS.map(({ id, label }) => {
          const count = id === "campaigns" ? snapshot.campaigns.length
            : id === "ad-groups" ? snapshot.adGroups.length
              : id === "ads" ? snapshot.pagination?.total ?? snapshot.ads.length
                : id === "keywords" ? snapshot.keywords.length : null;
          return (
            <button key={id} type="button" className={h.tab} aria-pressed={activeTab === id} aria-current={activeTab === id ? "page" : undefined} onClick={() => setTab(id)}>
              {label}{count !== null ? <small>{count}</small> : null}{id === "workflow" ? <i className={ao.tabDot} aria-label="Ads waiting for review" /> : null}
            </button>
          );
        })}
      </nav>
      {campaignScope && activeTab !== "campaigns" && (
        <div className={ao.scope}>
          <span style={{ color: "var(--text-muted)" }}>Showing only</span>
          <strong style={{ color: "var(--brand-primary-strong)" }}>
            Campaign: {scopedCampaign?.campaignName ?? campaignScope}
          </strong>
          <button type="button" className={h.ghost} style={{ height: 34, marginLeft: "auto" }} onClick={() => setTab(activeTab, undefined, null)}>
            Show all campaigns
          </button>
        </div>
      )}
      {activeTab === "overview" && (
        <AdsOverview snapshot={snapshot} setTab={setTab} onOpen={open} />
      )}
      {activeTab === "campaigns" && (
        <CampaignsTable
          rows={snapshot.campaigns}
          adGroups={snapshot.adGroups}
          ads={snapshot.ads}
          keywords={snapshot.keywords}
          onOpen={open}
          onScope={(campaignId) => setTab("ad-groups", undefined, campaignId)}
        />
      )}
      {activeTab === "ad-groups" && (
        <AdGroupsTable
          rows={scoped.adGroups}
          campaigns={snapshot.campaigns}
          ads={scoped.ads}
          keywords={scoped.keywords}
          onOpen={open}
        />
      )}
      {activeTab === "ads" && (
        <AdsTable
          rows={scoped.ads}
          campaigns={snapshot.campaigns}
          onOpen={open}
          initialStatus={statusFilter}
          days={days}
          source={snapshot.source}
          pagination={snapshot.pagination}
        />
      )}
      {activeTab === "keywords" && (
        <KeywordsTable
          rows={scoped.keywords}
          campaigns={snapshot.campaigns}
          onOpen={open}
        />
      )}
      {activeTab === "search-terms" && <SearchTermsTable campaignScope={campaignScope} />}
      {activeTab === "conversions" && <ConversionsTab rows={scoped.conversionActions ?? []} />}
      {activeTab === "workflow" && <PublishingWorkflow />}
      {activeTab === "ai-suggestions" && (
        <AISuggestionsTab
          campaigns={snapshot.campaigns}
          creatives={snapshot.ads}
          keywords={snapshot.keywords}
          days={days}
        />
      )}
    </div>
  );
}
