"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AlertCircle, ArrowRight, ChevronDown, Download, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import type { AuditLogRecord } from "@/lib/audit/types";
import { clinicDateValue, formatClinicDate, formatClinicDateTime, formatClinicTime } from "@/lib/date-time";
import { LoadingRegion, Skeleton } from "@/components/ui/Skeleton";
import PersonAvatar from "@/components/ui/PersonAvatar";
import { useTeam } from "@/lib/team/use-team";
import a from "./audit.module.css";

type Change = { field: string; from: string | null; to: string | null };
type Entry = AuditLogRecord & { change?: Change | null };
type Filters = { search: string; dateFrom: string; dateTo: string; user: string; role: string; category: string; action: string; result: string; resourceType: string };
type ResponseData = {
  items: Entry[];
  page: number;
  pageSize: number;
  total: number;
  visibleFrom: number;
  visibleTo: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  summary: { today: number; week?: number; access: number; leadChanges: number; failed: number };
  users: Array<{ id: string; name: string; role: string }>;
};

const emptyFilters: Filters = { search: "", dateFrom: "", dateTo: "", user: "", role: "", category: "", action: "", result: "", resourceType: "" };
const initialResponse: ResponseData = { items: [], page: 1, pageSize: 25, total: 0, visibleFrom: 0, visibleTo: 0, hasPreviousPage: false, hasNextPage: false, summary: { today: 0, access: 0, leadChanges: 0, failed: 0 }, users: [] };

/** Area tabs map to the API's category / result filters. */
const AREAS = [
  { key: "all", label: "All", category: "", result: "" },
  { key: "leads", label: "Leads", category: "leads", result: "" },
  { key: "campaigns", label: "Campaigns", category: "campaigns", result: "" },
  { key: "messages", label: "Messages", category: "communications", result: "" },
  { key: "blogs", label: "Blogs", category: "blogs", result: "" },
  { key: "staff", label: "Staff & sign-ins", category: "users,authentication", result: "" },
  { key: "failed", label: "Failed", category: "", result: "failed" },
] as const;
type AreaKey = (typeof AREAS)[number]["key"];

const AREA_LABEL: Record<string, string> = {
  authentication: "Sign-in", users: "Staff", leads: "Leads", campaigns: "Campaigns", communications: "Messages",
  clinic_metrics: "Clinic numbers", settings: "Settings", google_ads: "Google Ads", exports: "Exports",
  integrations: "Integrations", blogs: "Blogs", system: "System",
};

const ACTION_LABEL: Record<string, string> = {
  user_logged_in: "Signed in", user_logged_out: "Signed out", user_invited: "Invited a staff member", user_removed: "Removed a staff member",
  user_role_changed: "Changed a role", user_access_changed: "Changed access", user_updated: "Updated a staff member",
  profile_photo_added: "Added a profile photo", profile_photo_changed: "Changed their profile photo", profile_photo_removed: "Removed their profile photo", profile_name_changed: "Changed their name",
  lead_created: "Added a lead", lead_updated: "Edited a lead", lead_status_changed: "Changed a lead status", lead_gift_card_status_changed: "Changed a gift card status",
  lead_replied_changed: "Changed replied", lead_classification_overridden: "Changed a lead type", lead_deleted: "Deleted a lead", leads_imported: "Imported leads", leads_exported: "Exported leads",
  campaign_enrollment_started: "Started a campaign", campaign_enrollment_stopped: "Stopped a campaign", campaign_enrollment_removed: "Removed from a campaign", campaign_step_changed: "Changed a campaign step",
  blog_created: "Created a blog draft", blog_updated: "Edited a blog", blog_published: "Published a blog", blog_deleted: "Deleted a blog",
  blog_archived: "Archived a blog", blog_restored: "Restored a blog", blog_submitted_for_review: "Sent a blog for review", blog_returned_to_draft: "Returned a blog to draft",
  blog_launch_drafts_imported: "Imported blog drafts",
  clinic_metrics_updated: "Updated clinic numbers", audit_logs_exported: "Exported the audit log", action_failed: "Action failed",
};
const ACTIONS = Object.keys(ACTION_LABEL);
const actionLabel = (value: string) => ACTION_LABEL[value] || value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
const fieldLabel = (value: string) => value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());

/** Words for a group of the same action ("changed the status of 4 leads"). */
const GROUP_PHRASE: Record<string, (n: number) => string> = {
  lead_status_changed: (n) => `changed the status of ${n} leads`,
  lead_updated: (n) => `edited ${n} leads`,
  lead_created: (n) => `added ${n} leads`,
  lead_deleted: (n) => `deleted ${n} leads`,
  lead_classification_overridden: (n) => `changed the lead type of ${n} leads`,
  sms_failure_reviewed: (n) => `reviewed ${n} failed messages`,
  user_logged_in: (n) => `signed in ${n} times`,
};

function firstName(entry: Entry) {
  return (entry.actor_name || entry.actor_email_masked || "System").split(/\s+/)[0];
}

function lowerFirst(text: string) {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

function Status({ value }: { value: string | null }) {
  return <span className={a.value}>{value ?? "nothing"}</span>;
}

/** One plain sentence for an entry, after the person's first name. */
function Sentence({ entry }: { entry: Entry }) {
  const target = entry.resource_label ? <b>{entry.resource_label}</b> : null;
  const change = entry.change;
  switch (entry.action) {
    case "user_logged_in": return <>signed in</>;
    case "user_logged_out": return <>signed out</>;
    case "lead_created": return <>added {target ?? "a lead"}</>;
    case "lead_updated": return <>edited the details of {target ?? "a lead"}</>;
    case "lead_deleted": return <>deleted {target ?? "a lead"}</>;
    case "lead_status_changed":
    case "lead_gift_card_status_changed":
    case "lead_classification_overridden":
    case "sms_failure_reviewed":
    case "user_role_changed":
    case "user_access_changed":
      if (change) return <>{change.field === "status" ? "moved" : `changed the ${fieldLabel(change.field).toLowerCase()} of`} {target ?? "it"} from <Status value={change.from} /> to <Status value={change.to} /></>;
      break;
    default:
      break;
  }
  // Failure summaries describe the system, not the person ("Google Ads call import failed"), so keep them as written.
  if (entry.result === "failed") return <>· {entry.summary}</>;
  return <>{lowerFirst(entry.summary.replace(new RegExp(`^${(entry.actor_name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`), ""))}</>;
}

type FeedItem = { key: string; entries: Entry[] };

/** Puts repeats together: same person, same action, within 30 minutes of each other. */
function groupEntries(items: Entry[]): FeedItem[] {
  const groups: FeedItem[] = [];
  for (const entry of items) {
    const last = groups[groups.length - 1]?.entries;
    const previous = last?.[last.length - 1];
    if (
      previous
      && previous.actor_user_id === entry.actor_user_id
      && previous.action === entry.action
      && previous.result === entry.result
      && Math.abs(new Date(previous.created_at).getTime() - new Date(entry.created_at).getTime()) < 30 * 60_000
      && formatClinicDate(previous.created_at) === formatClinicDate(entry.created_at)
    ) {
      last.push(entry);
    } else {
      groups.push({ key: entry.id, entries: [entry] });
    }
  }
  return groups;
}

function dayLabel(value: string, now: number) {
  const day = clinicDateValue(value);
  if (day === clinicDateValue(now)) return "Today";
  if (day === clinicDateValue(now - 86_400_000)) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" }).format(new Date(value));
}

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

function trapTab(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return;
  const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), details summary, [href], [tabindex]:not([tabindex="-1"])'));
  if (!focusable.length) return;
  const first = focusable[0], last = focusable.at(-1)!;
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

function Details({ entry, loading, error, photo, onRetry, onClose, inline }: {
  entry: Entry;
  loading: boolean;
  error: string;
  photo: string | null;
  onRetry: () => void;
  onClose?: () => void;
  inline: boolean;
}) {
  const changes = Array.from(new Set([...Object.keys(entry.before_data || {}), ...Object.keys(entry.after_data || {})]))
    .filter((key) => JSON.stringify(entry.before_data?.[key] ?? null) !== JSON.stringify(entry.after_data?.[key] ?? null));
  const isLead = entry.resource_type === "lead" && entry.resource_id;
  return (
    <div className={a.details}>
      <div className={a.detailsHead}>
        <p className={a.kicker}>Activity</p>
        {!inline && onClose && <button type="button" className={a.close} onClick={onClose} aria-label="Close activity details"><X size={17} /></button>}
      </div>
      <h2 className={a.detailsTitle}>
        <PersonAvatar name={entry.actor_name || entry.actor_email_masked} src={photo} size={32} />
        <span>{firstName(entry)} · {actionLabel(entry.action).toLowerCase()}</span>
      </h2>
      <p className={a.detailsSub}>{formatClinicDateTime(entry.created_at)} · {AREA_LABEL[entry.category] ?? fieldLabel(entry.category)}</p>
      <p className={a.detailsSummary}>{entry.summary}</p>

      {loading && <LoadingRegion label="Loading activity details" className="mt-4 grid gap-3"><Skeleton className="h-20 w-full rounded-2xl" /><Skeleton className="h-3 w-2/3 rounded-full" /><Skeleton className="h-3 w-1/2 rounded-full" /></LoadingRegion>}
      {error && <div role="alert" className={a.inlineError}><span>{error}</span><button type="button" onClick={onRetry}>Try again</button></div>}

      {!loading && !error && changes.length > 0 && (
        <div className={a.diffs}>
          {changes.map((key) => (
            <div key={key} className={a.diff}>
              <p className={a.diffField}>{fieldLabel(key)}</p>
              <div className={a.diffRow}>
                <div><span>Before</span><pre>{displayValue(entry.before_data?.[key])}</pre></div>
                <ArrowRight size={16} aria-hidden="true" />
                <div><span>After</span><pre>{displayValue(entry.after_data?.[key])}</pre></div>
              </div>
            </div>
          ))}
        </div>
      )}

      <dl className={a.facts}>
        <div><dt>Who</dt><dd>{entry.actor_name || entry.actor_email_masked || "System"}{entry.actor_role ? ` · ${fieldLabel(entry.actor_role)}` : ""}</dd></div>
        <div><dt>{entry.resource_type ? fieldLabel(entry.resource_type) : "Target"}</dt><dd>{isLead ? <Link href={`/leads?lead=${encodeURIComponent(entry.resource_id!)}`}>{entry.resource_label || "Open lead"} →</Link> : entry.resource_label || entry.resource_id || "Not applicable"}</dd></div>
        <div><dt>Result</dt><dd className={entry.result === "success" ? a.ok : a.bad}>{entry.result === "success" ? "Saved" : "Failed"}</dd></div>
        <div><dt>Where</dt><dd>{entry.source || "Dashboard"}</dd></div>
      </dl>

      {!loading && !error && entry.metadata && Object.keys(entry.metadata).length > 0 && (
        <dl className={a.meta}>
          {Object.entries(entry.metadata).map(([key, value]) => <div key={key}><dt>{fieldLabel(key)}</dt><dd>{displayValue(value)}</dd></div>)}
        </dl>
      )}

      <details className={a.tech}>
        <summary>Technical details</summary>
        <p>Event {entry.id}{entry.request_id ? ` · request ${entry.request_id}` : ""}</p>
        {!loading && <pre>{JSON.stringify(entry, null, 2)}</pre>}
      </details>
    </div>
  );
}

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1180px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return desktop;
}

const TIME_RANGES = [
  { key: "", label: "Any time", days: null },
  { key: "today", label: "Today", days: 0 },
  { key: "7", label: "Last 7 days", days: 6 },
  { key: "30", label: "Last 30 days", days: 29 },
] as const;

export default function AuditLogClient() {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [area, setArea] = useState<AreaKey>("all");
  const [range, setRange] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<ResponseData>(initialResponse);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [now] = useState(() => Date.now());
  const controller = useRef<AbortController | null>(null);
  const detailsController = useRef<AbortController | null>(null);
  const hasLoaded = useRef(false);
  const isDesktop = useIsDesktop();
  const { team, photoById, photoFor } = useTeam();
  const [blogRows, setBlogRows] = useState<BlogRow[] | null>(null);
  const [blogError, setBlogError] = useState("");
  const [blogShown, setBlogShown] = useState(40);
  const wantsBlogs = area === "all" || area === "blogs";

  // The blog library is read once, the first time a tab that shows blog history opens.
  useEffect(() => {
    if (!wantsBlogs || blogRows !== null) return;
    const abort = new AbortController();
    fetch("/api/airtable/blogs", { signal: abort.signal })
      .then(async (response) => {
        const body = await response.json() as { blogs?: BlogRow[]; error?: string };
        if (!response.ok) throw new Error(body.error || "Blog history could not be loaded.");
        setBlogRows(body.blogs ?? []);
      })
      .catch((caught) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setBlogRows([]);
        setBlogError(caught instanceof Error ? caught.message : "Blog history could not be loaded.");
      });
    return () => abort.abort();
  }, [wantsBlogs, blogRows]);

  const areaFilter = AREAS.find((item) => item.key === area)!;
  const queryFilters = useMemo(() => ({
    ...filters,
    search: debouncedSearch,
    category: filters.category || areaFilter.category,
    result: filters.result || areaFilter.result,
  }), [filters, debouncedSearch, areaFilter]);
  const extraCount = [filters.role, filters.result, filters.action, filters.resourceType, filters.category, range === "custom" ? "custom" : ""].filter(Boolean).length;

  useEffect(() => { const timeout = window.setTimeout(() => setDebouncedSearch(filters.search.trim()), 300); return () => window.clearTimeout(timeout); }, [filters.search]);

  const load = useCallback(async () => {
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    if (hasLoaded.current) setRefreshing(true); else setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    Object.entries(queryFilters).forEach(([key, value]) => { if (value) params.set(key, value); });
    try {
      const response = await fetch(`/api/audit-logs?${params}`, { cache: "no-store", signal: abort.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Audit activity could not be loaded.");
      setData(body);
      hasLoaded.current = true;
    } catch (caught) {
      if (!(caught instanceof DOMException && caught.name === "AbortError")) setError(caught instanceof Error ? caught.message : "Audit activity could not be loaded.");
    } finally {
      if (controller.current === abort) { setLoading(false); setRefreshing(false); }
    }
  }, [page, pageSize, queryFilters]);
  useEffect(() => { void load(); return () => controller.current?.abort(); }, [load]);

  const change = (key: keyof Filters, value: string) => { setFilters((current) => ({ ...current, [key]: value })); setBlogShown(40); if (key !== "search") setPage(1); };

  function chooseRange(key: string) {
    setRange(key);
    setPage(1);
    const preset = TIME_RANGES.find((item) => item.key === key);
    if (key === "custom") { setMoreOpen(true); return; }
    setFilters((current) => ({
      ...current,
      dateFrom: preset?.days != null ? clinicDateValue(Date.now() - preset.days * 86_400_000) : "",
      dateTo: "",
    }));
  }

  const openDetails = useCallback(async (entry: Entry) => {
    setSelected(entry);
    setDetailsLoading(true);
    setDetailsError("");
    detailsController.current?.abort();
    const abort = new AbortController();
    detailsController.current = abort;
    try {
      const response = await fetch(`/api/audit-logs/${entry.id}`, { cache: "no-store", signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]) });
      const body = await response.json() as { item?: AuditLogRecord; error?: string };
      if (!response.ok || !body.item) throw new Error(body.error || "Activity details could not be loaded.");
      if (!abort.signal.aborted) setSelected({ ...body.item, change: entry.change });
    } catch (caught) {
      if (!(caught instanceof DOMException && caught.name === "AbortError")) setDetailsError(caught instanceof Error ? caught.message : "Activity details could not be loaded.");
    } finally {
      if (detailsController.current === abort) setDetailsLoading(false);
    }
  }, []);

  // Desktop keeps one entry open on the right: the newest by default.
  useEffect(() => {
    if (!isDesktop || loading || !data.items.length) return;
    if (selected && data.items.some((item) => item.id === selected.id)) return;
    void openDetails(data.items[0]);
  }, [isDesktop, loading, data.items, selected, openDetails]);

  // Clicks only record the choice; loading the details happens here, outside render.
  const [requested, setRequested] = useState<Entry | null>(null);
  useEffect(() => { if (requested) void openDetails(requested); }, [requested, openDetails]);

  const closeDetails = useCallback(() => { detailsController.current?.abort(); setSelected(null); setRequested(null); setDetailsError(""); }, []);
  useEffect(() => {
    if (isDesktop || !selected) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") closeDetails(); };
    document.addEventListener("keydown", escape);
    const previous = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", escape); document.body.style.overflow = previous; };
  }, [isDesktop, selected, closeDetails]);

  const exportCsv = () => {
    const params = new URLSearchParams({ format: "csv" });
    Object.entries(queryFilters).forEach(([key, value]) => { if (value) params.set(key, value); });
    window.location.assign(`/api/audit-logs?${params}`);
  };

  // Blog history that fits this page: same filters, and only the stretch of time this page of audit entries covers.
  const blogFeed = useMemo(() => {
    if (!wantsBlogs || !blogRows?.length) return { shown: [] as BlogEvent[], total: 0 };
    if (filters.role || filters.action || filters.resourceType || (filters.result && filters.result !== "success") || (filters.category && filters.category !== "blogs")) return { shown: [], total: 0 };
    const person = filters.user ? team.find((member) => member.id === filters.user)?.full_name?.toLowerCase() ?? "\u0000" : "";
    const term = debouncedSearch.toLowerCase();
    const times = data.items.map((item) => Date.parse(item.created_at));
    const upper = page > 1 && times.length ? Math.max(...times) : Infinity;
    const lower = data.hasNextPage && times.length ? Math.min(...times) : -Infinity;
    const recorded = data.items.filter((item) => item.category === "blogs");
    const matches = blogEvents(blogRows).filter((event) => {
      if (event.time > upper || event.time < lower) return false;
      const day = clinicDateValue(event.at);
      if (filters.dateFrom && day < filters.dateFrom) return false;
      if (filters.dateTo && day > filters.dateTo) return false;
      if (person && event.who.toLowerCase() !== person) return false;
      if (term && !`${event.title} ${event.who} ${event.verb}`.toLowerCase().includes(term)) return false;
      // Once a change is recorded for real, the copy read from the article's dates steps aside.
      return !recorded.some((item) => item.resource_id === event.id && Math.abs(Date.parse(item.created_at) - event.time) < SAME_MOMENT);
    });
    return { shown: matches.slice(0, blogShown), total: matches.length };
  }, [wantsBlogs, blogRows, filters, team, debouncedSearch, data.items, data.hasNextPage, page, blogShown]);

  const days = useMemo(() => {
    const rows: DayRow[] = [
      ...groupEntries(data.items).map((group) => ({ kind: "audit" as const, time: Date.parse(group.entries[0].created_at), group })),
      ...blogFeed.shown.map((event) => ({ kind: "blog" as const, time: event.time, event })),
    ].sort((x, y) => y.time - x.time);
    const result: { label: string; rows: DayRow[] }[] = [];
    for (const row of rows) {
      const label = dayLabel(new Date(row.time).toISOString(), now);
      const last = result[result.length - 1];
      if (last?.label === label) last.rows.push(row); else result.push({ label, rows: [row] });
    }
    return result;
  }, [data.items, blogFeed.shown, now]);

  const isStaff = (name: string) => team.some((member) => member.full_name?.toLowerCase() === name.toLowerCase());
  const renderBlog = (event: BlogEvent) => {
    const who = event.who || "";
    const staff = who && isStaff(who);
    return (
      <Link key={event.key} href={`/blogs/${event.id}`} className={a.row}>
        <PersonAvatar name={who || event.title} src={staff ? photoFor(who) : null} size={34} />
        <span className={a.rowText}>
          <span className={a.sentence}>
            {who ? <><b>{staff ? who.split(" ")[0] : who} </b>{event.verb} </> : null}
            <span className={a.blogTitle}>{event.title}</span>
            {who ? null : <> was {event.verb}</>}
          </span>
          <span className={a.rowMeta}><span className={a.chip}>Blogs</span><span className={a.chip}>{event.status}</span><span className={`${a.chip} ${a.fromLibrary}`} title="Read from the article's saved dates">From blog history</span></span>
        </span>
        <span className={a.time}>{formatClinicTime(event.at)}</span>
      </Link>
    );
  };

  const renderRow = (entry: Entry, nested = false) => (
    <button key={entry.id} type="button" className={`${a.row} ${nested ? a.nested : ""}`} aria-pressed={selected?.id === entry.id} onClick={() => setRequested(entry)}>
      {!nested && <PersonAvatar name={entry.actor_name || entry.actor_email_masked} src={photoById(entry.actor_user_id)} size={34} />}
      <span className={a.rowText}>
        <span className={a.sentence}>{!nested && <b>{firstName(entry)} </b>}<Sentence entry={entry} /></span>
        {!nested && (
          <span className={a.rowMeta}>
            <span className={a.chip}>{AREA_LABEL[entry.category] ?? fieldLabel(entry.category)}</span>
            {entry.result === "failed" && <span className={`${a.chip} ${a.failed}`}>Failed</span>}
          </span>
        )}
      </span>
      <span className={a.time}>{formatClinicTime(entry.created_at)}</span>
    </button>
  );

  const summary = data.summary;
  const showDrawer = !isDesktop && selected;

  return (
    <div className={a.page}>
      <header>
        <p className={a.eyebrow}>Admin</p>
        <h1 className={a.title}>Audit <em>log</em></h1>
        <p className={a.lead}>Every change made in the dashboard, newest first. Times are clinic time (Eastern).</p>
      </header>

      <div className={a.strip}>
        <div className={a.cell}><span className={a.kicker}>Today</span><b className={a.big}>{loading ? "–" : summary.today.toLocaleString()}</b><span className={a.sub}>actions so far</span></div>
        <div className={a.cell}><span className={a.kicker}>This week</span><b className={a.big}>{loading ? "–" : (summary.week ?? 0).toLocaleString()}</b><span className={a.sub}>in the last 7 days</span></div>
        <div className={a.cell}><span className={a.kicker}>Lead changes</span><b className={a.big}>{loading ? "–" : summary.leadChanges.toLocaleString()}</b><span className={a.sub}>all time</span></div>
        <div className={a.cell}><span className={a.kicker}>Failed actions</span><b className={`${a.big} ${!loading && summary.failed === 0 ? a.okBig : ""}`}>{loading ? "–" : summary.failed.toLocaleString()}</b><span className={a.sub}>{summary.failed ? "worth a look" : "nothing needs attention"}</span></div>
      </div>

      <div className={a.bar}>
        <nav className={a.tabs} aria-label="Activity area">
          {AREAS.map((item) => (
            <button key={item.key} type="button" className={a.tab} aria-pressed={area === item.key} onClick={() => { setArea(item.key); setPage(1); setBlogShown(40); }}>
              {item.label}{item.key === "failed" && !loading ? <small>{summary.failed}</small> : null}
            </button>
          ))}
        </nav>
        <div className={a.tools}>
          <label className={a.search}>
            <Search size={15} aria-hidden="true" />
            <input aria-label="Search activity" value={filters.search} onChange={(event) => change("search", event.target.value)} placeholder="Search people, patients or actions" />
          </label>
          <select aria-label="Time range" className={a.select} value={range} onChange={(event) => chooseRange(event.target.value)}>
            {TIME_RANGES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            <option value="custom">Choose dates…</option>
          </select>
          <select aria-label="Person" className={a.select} value={filters.user} onChange={(event) => change("user", event.target.value)}>
            <option value="">Everyone</option>
            {data.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select>
          <button type="button" className={a.ghost} aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
            <SlidersHorizontal size={14} /> More{extraCount ? <span className={a.count}>{extraCount}</span> : null}
          </button>
          <button type="button" className={a.ghost} onClick={exportCsv}><Download size={14} /> Export CSV</button>
        </div>
      </div>

      {moreOpen && (
        <div className={a.more}>
          <label>From<input type="date" value={filters.dateFrom} onChange={(event) => { setRange("custom"); change("dateFrom", event.target.value); }} /></label>
          <label>To<input type="date" value={filters.dateTo} onChange={(event) => { setRange("custom"); change("dateTo", event.target.value); }} /></label>
          <label>Role<select value={filters.role} onChange={(event) => change("role", event.target.value)}><option value="">All roles</option><option value="admin">Admin</option><option value="editor">Editor</option><option value="viewer">Viewer</option></select></label>
          <label>Action<select value={filters.action} onChange={(event) => change("action", event.target.value)}><option value="">All actions</option>{ACTIONS.map((item) => <option key={item} value={item}>{actionLabel(item)}</option>)}</select></label>
          <label>Result<select value={filters.result} onChange={(event) => change("result", event.target.value)}><option value="">Any result</option><option value="success">Saved</option><option value="failed">Failed</option></select></label>
          <label>Record type<input value={filters.resourceType} onChange={(event) => change("resourceType", event.target.value)} placeholder="lead, user, campaign…" /></label>
          <button type="button" className={a.linkButton} onClick={() => { setFilters((current) => ({ ...emptyFilters, search: current.search })); setRange(""); setPage(1); }}>Clear filters</button>
        </div>
      )}

      {error && <div role="alert" className={a.error}><span><AlertCircle size={16} /> {error}</span><button type="button" onClick={() => void load()}>Try again</button></div>}

      <div className={a.split}>
        <section className={a.feed} aria-label="Activity" aria-busy={loading || refreshing}>
          {refreshing && <span className={a.updating}><Loader2 size={13} className="animate-spin" /> Updating</span>}
          {loading ? (
            <LoadingRegion label="Loading activity" className="mt-6 grid gap-3">{[0, 1, 2, 3, 4, 5].map((item) => <Skeleton key={item} className="h-14 w-full rounded-2xl" />)}</LoadingRegion>
          ) : !error && data.items.length === 0 && !blogFeed.shown.length ? (
            wantsBlogs && blogRows === null ? <LoadingRegion label="Loading blog history" className="mt-6 grid gap-3">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-14 w-full rounded-2xl" />)}</LoadingRegion>
              : <div className={a.empty}><h2>No activity matches</h2><p>Try another area, clear a filter, or widen the time range.</p></div>
          ) : (
            days.map((day) => (
              <div key={day.label} className={a.day}>
                <h2 className={a.dayLabel}>{day.label}</h2>
                <div className={a.list}>
                  {day.rows.map((row) => {
                    if (row.kind === "blog") return renderBlog(row.event);
                    const group = row.group;
                    const lead = group.entries[0];
                    if (group.entries.length === 1) return renderRow(lead);
                    const open = expanded.has(group.key);
                    const phrase = GROUP_PHRASE[lead.action]?.(group.entries.length) ?? `${lowerFirst(actionLabel(lead.action))} ×${group.entries.length}`;
                    return (
                      <div key={group.key} className={a.group}>
                        <button type="button" className={a.row} aria-pressed={group.entries.some((entry) => entry.id === selected?.id)} onClick={() => setRequested(lead)}>
                          <PersonAvatar name={lead.actor_name || lead.actor_email_masked} src={photoById(lead.actor_user_id)} size={34} />
                          <span className={a.rowText}>
                            <span className={a.sentence}><b>{firstName(lead)} </b>{phrase}</span>
                            <span className={a.rowMeta}><span className={a.chip}>{AREA_LABEL[lead.category] ?? fieldLabel(lead.category)}</span></span>
                          </span>
                          <span className={a.time}>{formatClinicTime(group.entries.at(-1)!.created_at)}–{formatClinicTime(lead.created_at)}</span>
                        </button>
                        <button
                          type="button"
                          className={a.showAll}
                          aria-expanded={open}
                          onClick={() => setExpanded((current) => { const next = new Set(current); if (next.has(group.key)) next.delete(group.key); else next.add(group.key); return next; })}
                        >
                          {open ? "Hide" : `Show all ${group.entries.length}`} <ChevronDown size={13} className={open ? a.flip : ""} />
                        </button>
                        {open && <div className={a.nestedList}>{group.entries.map((entry) => renderRow(entry, true))}</div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}

          {blogError && wantsBlogs ? <div role="alert" className={a.error}><span><AlertCircle size={16} /> {blogError}</span></div> : null}
          {blogFeed.total > blogFeed.shown.length ? (
            <button type="button" className={a.moreBlogs} onClick={() => setBlogShown((count) => count + 40)}>
              Show {Math.min(40, blogFeed.total - blogFeed.shown.length)} more blog steps <ChevronDown size={13} />
            </button>
          ) : null}

          {!loading && !error && data.total > 0 && (
            <nav className={a.pager} aria-label="Audit log pages">
              <span>Showing {data.visibleFrom}–{data.visibleTo} of {data.total.toLocaleString()}</span>
              <label>Rows <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}><option>25</option><option>50</option><option>100</option></select></label>
              <button type="button" disabled={!data.hasPreviousPage || refreshing} onClick={() => setPage((current) => current - 1)}>Previous</button>
              <span>Page {page}</span>
              <button type="button" disabled={!data.hasNextPage || refreshing} onClick={() => setPage((current) => current + 1)}>Next</button>
            </nav>
          )}
        </section>

        {isDesktop && (
          <aside className={a.panel} aria-label="Activity details">
            {selected
              ? <Details entry={selected} loading={detailsLoading} error={detailsError} photo={photoById(selected.actor_user_id)} onRetry={() => setRequested({ ...selected })} inline />
              : <p className={a.panelEmpty}>Choose an entry to see exactly what changed.</p>}
          </aside>
        )}
      </div>

      {showDrawer && (
        <div className={a.drawerWrap} role="dialog" aria-modal="true" aria-label="Activity details" onKeyDown={trapTab}>
          <button type="button" className={a.scrim} aria-label="Close activity details" onClick={closeDetails} />
          <div className={a.drawer}>
            <Details entry={selected!} loading={detailsLoading} error={detailsError} photo={photoById(selected!.actor_user_id)} onRetry={() => setRequested({ ...selected! })} onClose={closeDetails} inline={false} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Blog library history ─────────────────────────────────────────────────────
   Until Dec 2026 the audit table refused the "blogs" category, so dashboard blog changes were never
   recorded, and drafts added straight to Airtable never write audit entries at all. These events are
   read from each article's saved dates and merged into the feed. */

type BlogRow = { id: string; title: string; status: string; createdAt: string; createdBy: string; updatedAt: string; updatedBy: string; publishedAt: string | null };
type BlogEvent = { key: string; at: string; time: number; who: string; verb: string; title: string; id: string; status: string };

const BLOG_STATUS_VERB: Record<string, string> = { Draft: "edited the draft", "In Review": "sent for review", Published: "updated", Archived: "archived" };
const SAME_MOMENT = 2 * 60_000;

function blogEvents(blogs: BlogRow[]): BlogEvent[] {
  const events: BlogEvent[] = [];
  for (const blog of blogs) {
    const created = Date.parse(blog.createdAt);
    const published = blog.publishedAt ? Date.parse(blog.publishedAt) : NaN;
    const updated = Date.parse(blog.updatedAt);
    const base = { title: blog.title, id: blog.id, status: blog.status };
    if (Number.isFinite(created)) events.push({ ...base, key: `${blog.id}-c`, at: blog.createdAt, time: created, who: blog.createdBy, verb: "added a draft" });
    if (Number.isFinite(published)) {
      // Airtable keeps only the last editor, so credit them only when that save was the publish itself.
      const byLastEditor = Number.isFinite(updated) && Math.abs(updated - published) < SAME_MOMENT;
      events.push({ ...base, key: `${blog.id}-p`, at: blog.publishedAt!, time: published, who: byLastEditor ? blog.updatedBy : "", verb: "published" });
    }
    if (Number.isFinite(updated) && updated - created > SAME_MOMENT && !(Number.isFinite(published) && Math.abs(updated - published) < SAME_MOMENT)) {
      events.push({ ...base, key: `${blog.id}-u`, at: blog.updatedAt, time: updated, who: blog.updatedBy, verb: BLOG_STATUS_VERB[blog.status] ?? "edited" });
    }
  }
  return events.sort((x, y) => y.time - x.time);
}

type DayRow = { kind: "audit"; time: number; group: FeedItem } | { kind: "blog"; time: number; event: BlogEvent };
