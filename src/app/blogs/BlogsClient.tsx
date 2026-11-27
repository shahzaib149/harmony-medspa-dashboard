"use client";

import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ExternalLink,
  MoreHorizontal,
  PenLine,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Toast } from "@/components/ui/Toast";
import { blogSiteUrl } from "@/lib/blogs/seo";
import { imageSourceForSite, type BlogStatus, type BlogSummary } from "@/lib/blogs/types";
import { useBlogLifecycle, type BlogLifecycleTarget } from "./useBlogLifecycle";
import s from "./library.module.css";

type Tab = "All" | "Draft" | "In Review" | "Published" | "Archived";
type Sort = "newest" | "oldest" | "title";

const TAB_LABELS: Record<Tab, string> = {
  All: "All",
  Draft: "Drafts",
  "In Review": "In review",
  Published: "Live",
  Archived: "Archived",
};

const STATE_COPY: Record<BlogStatus, { label: string; className: string }> = {
  Published: { label: "Live on website", className: s.live },
  Draft: { label: "Draft, not on website yet", className: s.draft },
  "In Review": { label: "In clinic review", className: s.review },
  Archived: { label: "Archived, hidden from website", className: s.archived },
};

function matchesTab(tab: Tab, status: BlogStatus) {
  if (tab === "All") return status !== "Archived";
  return status === tab;
}

function toDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function shortDate(value: string | null) {
  const date = toDate(value);
  if (!date) return "";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("en-US", sameYear
    ? { month: "short", day: "numeric" }
    : { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function groupLabel(value: string | null, now: Date) {
  const date = toDate(value);
  if (!date) return "Undated";
  const days = (now.getTime() - date.getTime()) / 86_400_000;
  if (days < 7) return "This week";
  if (date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear()) return "Earlier this month";
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
}

function readMinutes(words: number) {
  return Math.max(1, Math.round(words / 230));
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "H";
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2 || !values.some((value) => value > 0)) return <span className={s.sparkEmpty} aria-hidden="true" />;
  const max = Math.max(...values) * 1.15;
  const points = values.map((value, index) => `${(2 + (index * 156) / (values.length - 1)).toFixed(1)},${(34 - (value / max) * 30).toFixed(1)}`);
  return (
    <svg className={s.spark} viewBox="0 0 160 36" preserveAspectRatio="none" aria-hidden="true">
      <path className={s.sparkFill} d={`M2,36 L${points.join(" L")} L158,36 Z`} />
      <path className={s.sparkLine} d={`M${points.join(" L")}`} pathLength={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Archive / restore / delete live behind the ⋯ button; edit, preview and view live sit on the row. */
function MoreMenu({ blog, canDelete, onRequest }: {
  blog: BlogSummary;
  canDelete: boolean;
  onRequest: (action: "archive" | "restore" | "delete", target: BlogLifecycleTarget) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const canArchive = blog.status === "Published";
  const canRestore = blog.status === "Archived";

  const placeMenu = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = 228;
    const openAbove = window.innerHeight - rect.bottom < 220 && rect.top > 220;
    setPosition({
      position: "fixed",
      zIndex: 100,
      width,
      left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)),
      top: openAbove ? "auto" : rect.bottom + 6,
      bottom: openAbove ? window.innerHeight - rect.top + 6 : "auto",
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const closeOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeOnKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeOnKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  if (!canArchive && !canRestore && !canDelete) return null;

  const choose = (action: "archive" | "restore" | "delete") => {
    setOpen(false);
    onRequest(action, { id: blog.id, title: blog.title, slug: blog.slug, status: blog.status });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={s.more}
        aria-label={`More actions for ${blog.title || "untitled article"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => { if (!open) placeMenu(); setOpen((current) => !current); }}
      >
        <MoreHorizontal size={17} />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="blog-row-menu" style={position} role="menu" aria-label="Article actions">
          {canArchive && (
            <button role="menuitem" type="button" className="blog-row-menu-item" onClick={() => choose("archive")}>
              <Archive size={15} /><span>Archive<small>Hide from website, keep here</small></span>
            </button>
          )}
          {canRestore && (
            <button role="menuitem" type="button" className="blog-row-menu-item" onClick={() => choose("restore")}>
              <ArchiveRestore size={15} /><span>Restore and publish<small>Live again at the same URL</small></span>
            </button>
          )}
          {canDelete && (
            <>
              {(canArchive || canRestore) && <span className="blog-row-menu-divider" role="separator" />}
              <button role="menuitem" type="button" className="blog-row-menu-item" data-tone="danger" onClick={() => choose("delete")}>
                <Trash2 size={15} /><span>Delete permanently<small>Cannot be undone</small></span>
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

function TopicMenu({ value, options, counts, onChange }: {
  value: string;
  options: string[];
  counts: Record<string, number>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const items = ["All", ...options];

  const placeMenu = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.max(rect.width, 264);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openAbove = spaceBelow < 320 && spaceAbove > spaceBelow;
    setPosition({
      position: "fixed",
      zIndex: 100,
      width,
      left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)),
      maxHeight: Math.min(440, Math.max(180, (openAbove ? spaceAbove : spaceBelow) - 8)),
      top: openAbove ? "auto" : rect.bottom + 8,
      bottom: openAbove ? window.innerHeight - rect.top + 8 : "auto",
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
    const closeOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeOnKey);
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeOnKey);
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", close, true);
    };
  }, [open, placeMenu]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={s.select}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Topic: ${value === "All" ? "all topics" : value}`}
        onClick={() => { if (!open) placeMenu(); setOpen((current) => !current); }}
      >
        {value === "All" ? "All topics" : value}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={menuRef} className={s.menu} style={position} role="listbox" aria-label="Filter by topic">
          <p className={s.menuHead}>Filter by topic</p>
          {items.map((item) => {
            const selected = item === value;
            return (
              <button
                key={item}
                type="button"
                role="option"
                aria-selected={selected}
                className={s.menuItem}
                onClick={() => { onChange(item); setOpen(false); triggerRef.current?.focus(); }}
              >
                <span><i aria-hidden="true">{selected ? <Check size={14} /> : null}</i>{item === "All" ? "All topics" : item}</span>
                <small>{counts[item] ?? 0}</small>
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}

function ArticleRow({ blog, canManage, canDelete, publicBase, onRequest }: {
  blog: BlogSummary;
  canManage: boolean;
  canDelete: boolean;
  publicBase: string;
  onRequest: (action: "archive" | "restore" | "delete", target: BlogLifecycleTarget) => void;
}) {
  const state = STATE_COPY[blog.status] ?? STATE_COPY.Draft;
  const isLive = blog.status === "Published";
  const isDraft = blog.status === "Draft" || blog.status === "In Review";
  const who = blog.updatedBy ? blog.updatedBy.split(/\s+/)[0] : "";
  const when = shortDate(isLive ? blog.publishedAt || blog.updatedAt : blog.updatedAt);
  return (
    <article className={s.row}>
      <div className={s.photo}>
        {blog.coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSourceForSite(blog.coverImage)} alt="" loading="lazy" />
        ) : (
          <span className={s.photoEmpty}><PenLine size={22} aria-hidden="true" /></span>
        )}
      </div>
      <div className={s.body}>
        <p className={s.kicker}>{blog.category || "Uncategorized"}</p>
        <h3 className={s.rowTitle}>
          <Link href={`/blogs/${blog.id}`}>{blog.title || "Untitled article"}</Link>
        </h3>
        <p className={s.summary}>
          {blog.excerpt || (blog.primaryKeyword ? `Written for “${blog.primaryKeyword}”.` : "No summary yet.")}
        </p>
        <div className={s.meta}>
          {when && (
            <span className={s.who}>
              {who && <span className={s.avatar} aria-hidden="true">{initials(blog.updatedBy)}</span>}
              {isLive ? "Published" : "Edited"} {when}{who ? ` by ${who}` : ""}
            </span>
          )}
          {when && <span className={s.sep} aria-hidden="true" />}
          <span>{readMinutes(blog.wordCount)} min read</span>
          <span className={s.sep} aria-hidden="true" />
          <span className={`${s.state} ${state.className}`}><i aria-hidden="true" />{state.label}</span>
        </div>
      </div>
      <div className={s.acts}>
        {canManage && (
          <Link href={`/blogs/${blog.id}/edit`} className={`${s.act} ${s.actPrimary}`}>
            {isDraft ? "Continue writing" : "Edit"}
          </Link>
        )}
        <Link href={`/blogs/${blog.id}`} className={s.act}>Preview</Link>
        {isLive && blog.slug && (
          <a href={`${publicBase}/blog/${blog.slug}`} target="_blank" rel="noreferrer" className={s.act}>
            View live <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
        {canManage && <MoreMenu blog={blog} canDelete={canDelete} onRequest={onRequest} />}
      </div>
    </article>
  );
}

export default function BlogsClient({ canManage, canDelete, siteUrl }: { canManage: boolean; canDelete: boolean; siteUrl?: string }) {
  const [blogs, setBlogs] = useState<BlogSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("All");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<Sort>("newest");
  const [toast, setToast] = useState<{ variant: "success" | "warning" | "danger"; message: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const lifecycle = useBlogLifecycle({
    onToast: setToast,
    onChanged: (blog) => setBlogs((current) => current.map((item) => item.id === blog.id
      ? { ...item, status: blog.status, updatedAt: blog.updatedAt, updatedBy: blog.updatedBy, publishedAt: blog.publishedAt }
      : item)),
    onDeleted: (id) => setBlogs((current) => current.filter((item) => item.id !== id)),
  });
  const publicBase = blogSiteUrl(siteUrl);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/airtable/blogs", { cache: "no-store" });
      const body = await response.json() as { blogs?: BlogSummary[]; error?: string };
      if (!response.ok) throw new Error(body.error || "Blog articles could not be loaded.");
      setBlogs(body.blogs ?? []);
    } catch (event) {
      setBlogs([]);
      setError(event instanceof Error ? event.message : "Blog articles could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // "/" jumps to search, like most editorial tools.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const counts = useMemo(() => ({
    all: blogs.filter((blog) => blog.status !== "Archived").length,
    Draft: blogs.filter((blog) => blog.status === "Draft").length,
    "In Review": blogs.filter((blog) => blog.status === "In Review").length,
    Published: blogs.filter((blog) => blog.status === "Published").length,
    Archived: blogs.filter((blog) => blog.status === "Archived").length,
  }), [blogs]);

  const needle = query.trim().toLowerCase();
  const matchesSearch = useCallback(
    (blog: BlogSummary) => !needle || `${blog.title} ${blog.primaryKeyword} ${blog.category} ${blog.slug}`.toLowerCase().includes(needle),
    [needle],
  );

  const categories = useMemo(
    () => [...new Set(blogs.map((blog) => blog.category).filter(Boolean))].sort(),
    [blogs],
  );
  const categoryCounts = useMemo(() => {
    return blogs
      .filter((blog) => matchesTab(tab, blog.status) && matchesSearch(blog))
      .reduce<Record<string, number>>((totals, blog) => {
        totals.All = (totals.All || 0) + 1;
        const item = blog.category || "Uncategorized";
        totals[item] = (totals[item] || 0) + 1;
        return totals;
      }, { All: 0 });
  }, [blogs, tab, matchesSearch]);

  const visible = useMemo(() => {
    const items = blogs.filter((blog) =>
      matchesTab(tab, blog.status)
      && (category === "All" || blog.category === category)
      && matchesSearch(blog));
    const time = (blog: BlogSummary) => toDate(blog.updatedAt)?.getTime() ?? 0;
    if (sort === "title") return [...items].sort((a, b) => a.title.localeCompare(b.title));
    return [...items].sort((a, b) => sort === "newest" ? time(b) - time(a) : time(a) - time(b));
  }, [blogs, tab, category, matchesSearch, sort]);

  const groups = useMemo(() => {
    if (sort === "title") return [{ label: "A to Z", items: visible }];
    const now = new Date();
    const result: { label: string; items: BlogSummary[] }[] = [];
    for (const blog of visible) {
      const label = groupLabel(blog.updatedAt, now);
      const last = result[result.length - 1];
      if (last?.label === label) last.items.push(blog);
      else result.push({ label, items: [blog] });
    }
    return result;
  }, [visible, sort]);

  const tabs: Tab[] = ["All", "Draft", "In Review", "Published", ...(counts.Archived ? ["Archived" as const] : [])];
  const tabCount = (item: Tab) => item === "All" ? counts.all : counts[item];
  const inProgress = counts.Draft + counts["In Review"];
  const meterTotal = Math.max(1, counts.Published + inProgress);
  const filtered = Boolean(needle) || category !== "All";

  // Real numbers for the strip under the header.
  const glance = useMemo(() => {
    const now = new Date();
    const dayMs = 86_400_000;
    const weekly = Array.from({ length: 12 }, () => 0);
    let publishedThisMonth = 0;
    for (const blog of blogs) {
      if (blog.status !== "Published") continue;
      const date = toDate(blog.publishedAt);
      if (!date) continue;
      if (date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear()) publishedThisMonth += 1;
      const weeksAgo = Math.floor((now.getTime() - date.getTime()) / (7 * dayMs));
      if (weeksAgo >= 0 && weeksAgo < 12) weekly[11 - weeksAgo] += 1;
    }
    const drafts = blogs
      .filter((blog) => blog.status === "Draft")
      .map((blog) => toDate(blog.updatedAt)?.getTime() ?? 0)
      .sort((x, y) => y - x);
    const draftsThisWeek = drafts.filter((time) => now.getTime() - time < 7 * dayMs).length;
    const oldest = drafts.length ? shortDate(new Date(drafts[drafts.length - 1]).toISOString()) : "";
    // Newer drafts get taller ticks (100% today, fading to 25% at 30+ days).
    const draftAges = drafts.slice(0, 24).map((time) => Math.max(25, 100 - ((now.getTime() - time) / dayMs) * 2.5));
    const topicCounts = new Map<string, number>();
    for (const blog of blogs) {
      if (blog.status === "Archived") continue;
      const name = blog.category || "Uncategorized";
      topicCounts.set(name, (topicCounts.get(name) ?? 0) + 1);
    }
    const topics = [...topicCounts.entries()].sort((x, y) => y[1] - x[1]);
    return { weekly, publishedThisMonth, draftsThisWeek, oldestDraft: oldest, draftAges, topics };
  }, [blogs]);

  function emptyState() {
    if (blogs.length === 0) {
      return {
        title: "Begin with the question patients are already asking.",
        body: "Enter a primary keyword, write the answer by hand, then publish when it is ready.",
        ok: false,
      };
    }
    if (filtered) return { title: "No articles match.", body: "Try a different search or topic.", ok: false };
    if (tab === "In Review") return { title: "Nothing waiting for clinic review", body: "When a draft is ready for Jessica to check, it will show up here.", ok: true };
    if (tab === "Draft") return { title: "No drafts in progress", body: "Every article is either live or in review.", ok: true };
    if (tab === "Archived") return { title: "No archived articles", body: "Archived articles are hidden from the website and kept here so they can be restored.", ok: false };
    return { title: "No articles here yet.", body: "Change the tab or topic to see more.", ok: false };
  }

  return (
    <div className={s.page}>
      {toast && <Toast variant={toast.variant} message={toast.message} onClose={() => setToast(null)} />}

      <header className={s.hero}>
        <div>
          <p className={s.eyebrow}>Content</p>
          <h1 className={s.title}>Blog <em>library</em></h1>
          <p className={s.lead}>Answers to the questions patients ask, written by the Harmony team.</p>
        </div>
        {canManage && (
          <Link href="/blogs/new" className={s.newBtn}><Plus size={16} aria-hidden="true" /> New article</Link>
        )}
      </header>

      <div className={s.strip} aria-label="Library at a glance">
        <button type="button" className={s.cell} onClick={() => setTab("Published")} aria-label={`Show the ${counts.Published} live articles`}>
          <span className={s.kicker}>Live on website</span>
          <b className={s.big}>{loading ? "–" : counts.Published}</b>
          <span className={s.sub}>{loading ? "Loading…" : `${glance.publishedThisMonth} published this month`}</span>
          {!loading && <Spark values={glance.weekly} />}
        </button>
        <button type="button" className={s.cell} onClick={() => setTab("Draft")} aria-label={`Show the ${counts.Draft} drafts`}>
          <span className={s.kicker}>Drafts in progress</span>
          <b className={s.big}>{loading ? "–" : counts.Draft}</b>
          <span className={s.sub}>
            {loading
              ? "Loading…"
              : glance.draftsThisWeek
                ? `${glance.draftsThisWeek} edited this week`
                : counts.Draft ? `Oldest edited ${glance.oldestDraft}` : "Nothing in progress"}
          </span>
          {!loading && glance.draftAges.length > 0 && (
            <span className={s.ticks} aria-hidden="true">
              {glance.draftAges.map((height, index) => <i key={index} style={{ height: `${height}%`, animationDelay: `${index * 25}ms` }} />)}
            </span>
          )}
        </button>
        <button type="button" className={s.cell} onClick={() => setTab("In Review")} aria-label={`Show the ${counts["In Review"]} articles in clinic review`}>
          <span className={s.kicker}>Clinic review</span>
          <b className={s.big}>{loading ? "–" : counts["In Review"]}</b>
          <span className={s.sub}>{loading ? "Loading…" : counts["In Review"] ? "Waiting for Jessica to check" : "Nothing waiting for Jessica"}</span>
          {!loading && (
            <span className={s.pipe} aria-hidden="true">
              <i className={s.pipeDraft} style={{ flexGrow: counts.Draft }} />
              {counts["In Review"] > 0 && <i className={s.pipeReview} style={{ flexGrow: counts["In Review"] }} />}
              <i className={s.pipeLive} style={{ flexGrow: counts.Published }} />
            </span>
          )}
        </button>
        <div className={s.cell}>
          <span className={s.kicker}>Topics covered</span>
          <b className={s.big}>{loading ? "–" : glance.topics.length}</b>
          <span className={s.sub}>
            {loading ? "Loading…" : glance.topics[0] ? `Most written: ${glance.topics[0][0]} (${glance.topics[0][1]})` : "No topics yet"}
          </span>
          {!loading && glance.topics.length > 0 && (
            <span className={s.bars} aria-hidden="true">
              {glance.topics.map(([name, n], index) => (
                <i key={name} title={`${name}: ${n}`} style={{ height: `${(n / glance.topics[0][1]) * 100}%`, animationDelay: `${index * 30}ms` }} />
              ))}
            </span>
          )}
        </div>
      </div>

      <section className={s.bar} aria-label="Filter articles">
        <nav className={s.tabs} aria-label="Article status">
          {tabs.map((item) => (
            <button
              key={item}
              type="button"
              className={s.tab}
              aria-pressed={tab === item}
              onClick={() => setTab(item)}
            >
              {TAB_LABELS[item]} <small>{loading ? "" : tabCount(item)}</small>
            </button>
          ))}
        </nav>
        <div className={s.tools}>
          <label className={s.search}>
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              aria-label="Search articles"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title or keyword"
            />
            <kbd className={s.kbd} aria-hidden="true">/</kbd>
          </label>
          <TopicMenu value={category} options={categories} counts={categoryCounts} onChange={setCategory} />
          <select
            aria-label="Sort articles"
            className={s.sort}
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title A to Z</option>
          </select>
        </div>
      </section>

      {loading ? (
        <div className="mt-7 grid gap-3" aria-label="Loading articles" aria-busy="true">
          {[1, 2, 3, 4].map((item) => <div key={item} className={s.skeleton} />)}
        </div>
      ) : error ? (
        <div className={s.empty} role="alert">
          <span className={s.emptyMark}><PenLine size={20} aria-hidden="true" /></span>
          <h3>The blog library could not load.</h3>
          <p>{error}</p>
          <button type="button" className={s.retry} onClick={() => void load()}>Try again</button>
        </div>
      ) : visible.length === 0 ? (
        (() => {
          const empty = emptyState();
          return (
            <div className={s.empty}>
              <span className={`${s.emptyMark} ${empty.ok ? s.ok : ""}`}>
                {empty.ok ? <Check size={20} aria-hidden="true" /> : <PenLine size={20} aria-hidden="true" />}
              </span>
              <h3>{empty.title}</h3>
              <p>{empty.body}</p>
              {canManage && blogs.length === 0 && (
                <Link href="/blogs/new" className={s.newBtn}><Plus size={16} aria-hidden="true" /> Create first article</Link>
              )}
            </div>
          );
        })()
      ) : (
        groups.map((group, index) => (
          <section key={group.label} aria-label={group.label} className={`${s.groupBlock} ${index === 0 ? s.firstGroup : ""}`}>
            <h2 className={s.group}>
              {group.label} <span>{group.items.length} {group.items.length === 1 ? "article" : "articles"}</span>
            </h2>
            <div className={s.list}>
              {group.items.map((blog) => (
                <ArticleRow
                  key={blog.id}
                  blog={blog}
                  canManage={canManage}
                  canDelete={canDelete}
                  publicBase={publicBase}
                  onRequest={lifecycle.request}
                />
              ))}
            </div>
          </section>
        ))
      )}
      {lifecycle.dialog}
    </div>
  );
}
